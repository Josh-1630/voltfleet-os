// Launch maps: MapTiler, with the key added only at deploy time (tools/set-map-key.cjs). Without a key the app uses CARTO;
// with one it asks MapTiler for tiles, credits MapTiler and OpenStreetMap, says so in Settings, and keeps the
// privacy zoom cap for real cars (QA R3-14). The key here is a made-up test value; no real key is used or stored.
const { ROOT } = require('../lib.cjs');
const { chromium } = require('playwright');
const fs = require('fs');
const { setKey } = require('../../tools/set-map-key.cjs');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const FAKE = 'TESTONLY_notarealkey_1234';
(async () => {
  const b = await chromium.launch(); const errs = [];
  const run = async (withKey) => {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    const hits = { carto: [], maptiler: [] };
    await p.route(/supabase\.co|osrm|wikipedia|wikimedia|open-meteo|fonts\.g/, (r) => r.abort());
    await p.route(/basemaps\.cartocdn\.com/, (r) => { hits.carto.push(r.request().url()); r.fulfill({ contentType: 'image/png', body: PNG }); });
    await p.route(/api\.maptiler\.com/, (r) => { hits.maptiler.push(r.request().url()); r.fulfill({ contentType: 'image/png', body: PNG }); });
    if (withKey) { // what the deploy job publishes when the MAPTILER_KEY secret is set
      const src = setKey(fs.readFileSync(ROOT + '/js/config.js', 'utf8'), FAKE).src;
      await p.route(/\/js\/config\.js(\?|$)/, (r) => r.fulfill({ contentType: 'application/javascript', body: src }));
    }
    await p.goto('http://localhost:8080/?demo'); await p.waitForTimeout(500);
    await p.click('[data-role="manager"]'); await p.click('.demo-acct:not([disabled])'); await p.waitForTimeout(1800);
    await p.evaluate(() => { location.hash = 'm-dashboard'; }); await p.waitForTimeout(1500);
    return { ctx, p, hits };
  };

  // ---------------------------------------------------------------- no key: CARTO
  {
    const { ctx, p, hits } = await run(false);
    ok(await p.evaluate(() => VF.maps.enabled() && VF.maps.providerName() === 'CARTO'), 'no key: street maps from CARTO');
    ok(hits.carto.length > 0 && hits.maptiler.length === 0, `no key: tiles come from CARTO only (${hits.carto.length} CARTO, ${hits.maptiler.length} MapTiler)`);
    ok(hits.maptiler.every((u) => !/key=/.test(u)), 'no key: no keyless MapTiler requests');
    await ctx.close();
  }

  // ---------------------------------------------------------------- key added at deploy time: MapTiler
  {
    const { ctx, p, hits } = await run(true);
    ok(await p.evaluate(() => VF.maps.enabled() && VF.maps.providerName() === 'MapTiler'), 'with the deploy-time key: street maps from MapTiler');
    ok(hits.maptiler.length > 0 && hits.carto.length === 0, `with the key: tiles come from MapTiler only (${hits.maptiler.length} MapTiler, ${hits.carto.length} CARTO)`);
    ok(hits.maptiler.every((u) => /^https:\/\/api\.maptiler\.com\/maps\/streets-v2(-dark)?\/256\/\d+\/\d+\/\d+(@2x)?\.png\?key=TESTONLY_notarealkey_1234$/.test(u)), 'tile requests use the streets style and send only the key (' + (hits.maptiler[0] || 'none') + ')');
    const attr = await p.evaluate(() => (document.querySelector('#view .leaflet-control-attribution') || {}).textContent || '');
    ok(/MapTiler/.test(attr) && /OpenStreetMap/.test(attr), 'MapTiler and OpenStreetMap are credited on the map: ' + attr.trim());
    ok(/Street map by MapTiler/.test(await p.evaluate(() => document.querySelector('#view .map-note').textContent)), 'the note under the map names MapTiler');
    ok(await p.evaluate((k) => !Object.keys(localStorage).some((x) => (localStorage.getItem(x) || '').includes(k)), FAKE), 'the key is not copied into browser storage');
    // privacy zoom cap still applies with MapTiler
    hits.maptiler.length = 0;
    await p.evaluate(() => { const v = VF.state.fleet.vehicles[3]; v.real = true; v.loc = { lat: 5.6037, lon: -0.187, at: VF.now() }; location.hash = 'm-vehicles'; }); await p.waitForTimeout(500);
    await p.evaluate(() => { location.hash = 'm-dashboard'; }); await p.waitForTimeout(1500);
    await p.evaluate(() => { const i = VF.maps.instances['m-dash-map']; if (i) i.map.setZoom(17); }); await p.waitForTimeout(800);
    const zs = hits.maptiler.map((u) => +u.match(/\/256\/(\d+)\//)[1]);
    ok(zs.length > 0 && Math.max(...zs) <= 13, `a real car on the map: no MapTiler tile above zoom 13 (max ${zs.length ? Math.max(...zs) : 'none'})`);
    // Settings → Integrations
    await p.evaluate(() => { VF.mgr.ui.setTab = 'integrations'; location.hash = 'm-settings'; }); await p.waitForTimeout(900);
    const row = await p.evaluate(() => document.querySelector('#view').textContent);
    ok(/Connected · MapTiler/.test(row), 'Settings → Integrations: Map provider shows “Connected · MapTiler”');
    ok(!row.includes('TESTONLY'), 'Settings never shows the key');
    await ctx.close();
  }

  // ---------------------------------------------------------------- dark theme uses MapTiler's dark style
  {
    const { ctx, p, hits } = await run(true);
    hits.maptiler.length = 0;
    await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(1200);
    ok(hits.maptiler.some((u) => /streets-v2-dark/.test(u)), 'dark theme: MapTiler dark tiles');
    await ctx.close();
  }
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await b.close();
})();

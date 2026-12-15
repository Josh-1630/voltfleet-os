// Ease of use: full-screen maps, "My location" for the nearest chargers, folding filters on phones, map taps that
// bring station details into view, getting-started tips, less repeated noise (install banner, map fallback message).
const { ROOT, FIX, OUT } = require('../lib.cjs');
const { chromium, devices } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
const BLOCK = /supabase\.co|cartocdn|osrm|wikipedia|wikimedia|open-meteo|fonts\.g/;
(async () => {
  const b = await chromium.launch(); const errs = [];
  const open = async (ctxOpts, role) => {
    const ctx = await b.newContext({ serviceWorkers: 'block', ...ctxOpts }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message)); await p.route(BLOCK, (r) => r.abort());
    await p.goto('http://localhost:8080/?demo'); await p.waitForTimeout(500);
    await p.click(`[data-role="${role}"]`); await p.click('.demo-acct:not([disabled])'); await p.waitForTimeout(1500);
    return { ctx, p };
  };
  const go = async (p, h) => { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(900); };

  // ---------------------------------------------------------------- getting-started tips (desktop)
  for (const [role, home, other] of [['manager', 'm-dashboard', 'm-vehicles'], ['driver', 'driver-home', 'driver-charge'], ['operator', 'op-live', 'op-stations'], ['admin', 'ad-overview', 'ad-users'], ['developer', 'dev-overview', 'dev-apps']]) {
    const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } }, role);
    await go(p, home);
    const tips = await p.$$eval('#view .tips-card li', (xs) => xs.length);
    ok(tips === 3, `${role}: getting-started tips on the home page (${tips})`);
    await go(p, other); ok(!(await p.$('#view .tips-card')), `${role}: no tips on other pages`);
    await go(p, home); await p.click('[data-act="tips-done"]'); await p.waitForTimeout(200);
    ok(!(await p.$('#view .tips-card')), `${role}: “Got it” hides the tips`);
    await p.reload(); await p.waitForTimeout(1500); await go(p, home);
    ok(!(await p.$('#view .tips-card')), `${role}: and they stay hidden after a reload`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- full-screen maps (desktop)
  {
    const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } }, 'manager');
    for (const [hash, prep] of [['m-dashboard', null], ['m-stations', () => { VF.mgr.ui.stView = 'map'; }], ['m-tower', null]]) {
      if (prep) await p.evaluate(prep); await go(p, hash);
      const btn = p.locator('#view .map-wrap .map-full-btn').first();
      ok(await btn.count() > 0, `${hash}: the map has a full-screen button`);
      await btn.click(); await p.waitForTimeout(300);
      const r = await p.evaluate(() => { const w = document.querySelector('.map-wrap.map-full'); if (!w) return null; const b = w.getBoundingClientRect(); const m = (w.querySelector('.lmap, svg.map') || w).getBoundingClientRect(); return { w: b.width, h: b.height, vw: innerWidth, vh: innerHeight, mh: m.height, pressed: w.querySelector('.map-full-btn').getAttribute('aria-pressed') }; });
      ok(r && r.w >= r.vw - 1 && r.h >= r.vh - 1 && r.mh > r.vh * 0.6 && r.pressed === 'true', `${hash}: full screen fills the window (${r && Math.round(r.mh)}px map)`);
      const spread = await p.evaluate(() => { const w = document.querySelector('.map-wrap.map-full'); const pts = [...w.querySelectorAll('svg.map g[transform], .leaflet-marker-icon')].slice(0, 40).map((e) => e.getBoundingClientRect()).map((r) => Math.round(r.left / 10) + ',' + Math.round(r.top / 10)); return new Set(pts).size; });
      ok(spread >= 5, `${hash}: markers keep their places in full screen (${spread} distinct positions)`);
      await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      ok(await p.evaluate(() => !document.querySelector('.map-wrap.map-full') && !document.body.classList.contains('map-full-open') && document.activeElement && document.activeElement.classList.contains('map-full-btn')), `${hash}: Escape closes it and focus returns to the button`);
    }
    await p.locator('#view .map-full-btn').first().click(); await p.waitForTimeout(200); await go(p, 'm-vehicles');
    ok(await p.evaluate(() => !document.body.classList.contains('map-full-open')), 'leaving the page closes a full-screen map');
    // the "tiles could not load" message appears once per visit, not on every page
    await go(p, 'm-dashboard'); await go(p, 'm-stations'); await go(p, 'm-tower'); await go(p, 'm-dashboard');
    const toasts = await p.evaluate(() => [...document.querySelectorAll('.toast')].filter((t) => /tiles could not load/.test(t.textContent)).length);
    ok(toasts <= 1, `the map fallback message isn’t repeated on every page (${toasts} shown)`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- full screen with street-map tiles (Leaflet)
  {
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    await p.route(/supabase\.co|osrm|wikipedia|wikimedia|open-meteo|fonts\.g/, (r) => r.abort());
    await p.route(/basemaps\.cartocdn\.com/, (r) => r.fulfill({ contentType: 'image/png', body: PNG }));
    await p.goto('http://localhost:8080/?demo'); await p.waitForTimeout(500);
    await p.click('[data-role="manager"]'); await p.click('.demo-acct:not([disabled])'); await p.waitForTimeout(1800);
    await go(p, 'm-dashboard');
    ok(await p.evaluate(() => VF.maps.enabled() && !!document.querySelector('#view .map-wrap .lmap')), 'street map (Leaflet) is in use');
    await p.locator('#view .map-wrap .map-full-btn').first().click(); await p.waitForTimeout(500);
    const r = await p.evaluate(() => { const l = document.querySelector('.map-wrap.map-full .lmap'); const inst = l && VF.maps.instances[l.id]; return l && inst ? { h: l.getBoundingClientRect().height, leaflet: inst.map.getSize().y, vh: innerHeight } : null; });
    const lspread = await p.evaluate(() => new Set([...document.querySelectorAll('.map-wrap.map-full .leaflet-marker-icon')].map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.left / 10) + ',' + Math.round(r.top / 10); })).size);
    ok(lspread >= 5, `street map full screen: markers keep their places (${lspread} distinct positions)`);
    ok(r && r.h > r.vh * 0.9 && Math.abs(r.leaflet - r.h) < 4, `street map full screen: fills the window and the map redraws to the new size (${r && Math.round(r.h)} / ${r && r.leaflet})`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    ok(await p.evaluate(() => !document.querySelector('.map-wrap.map-full')), 'street map: Escape leaves full screen');
    await ctx.close();
  }

  // ---------------------------------------------------------------- My location (granted)
  {
    const { ctx, p } = await open({ viewport: { width: 1280, height: 900 }, geolocation: { latitude: 5.55317, longitude: -0.33561 }, permissions: ['geolocation'] }, 'manager'); // near Kasoa / Weija, far from the HQ
    await p.evaluate(() => { VF.mgr.ui.stView = 'list'; }); await go(p, 'm-stations');
    const before = await p.$$eval('#view .st-item h3', (xs) => xs[0] && xs[0].textContent);
    await p.selectOption('#f-stfrom', 'me'); await p.waitForTimeout(800);
    const after = await p.evaluate(() => ({ first: document.querySelector('#view .st-item h3') && document.querySelector('#view .st-item h3').textContent, note: /stays on this device/.test(document.getElementById('view').textContent), from: VF.mgr.ui.stFrom, saved: /5\.55317|-0\.33561/.test(JSON.stringify(localStorage)) }));
    ok(after.from === 'me' && after.note, 'My location: distances use your position, with a note that it stays on this device');
    ok(after.first && after.first !== before, `My location: the nearest station comes first (${before} → ${after.first})`);
    ok(!after.saved, 'My location: the position isn’t saved in the browser');
    await ctx.close();
  }
  // ---------------------------------------------------------------- My location (blocked)
  {
    const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } }, 'manager');
    await go(p, 'm-stations'); await p.evaluate(() => { navigator.geolocation.getCurrentPosition = (ok, bad) => setTimeout(() => bad({ code: 1 }), 50); });
    await p.selectOption('#f-stfrom', 'me'); await p.waitForTimeout(600);
    const st = await p.evaluate(() => ({ from: VF.mgr.ui.stFrom, toast: [...document.querySelectorAll('.toast')].some((t) => /Location is blocked/.test(t.textContent)) }));
    ok(st.from !== 'me' && st.toast, 'My location blocked: a clear message, and distances stay as they were');
    await ctx.close();
  }

  // ---------------------------------------------------------------- phone: filters fold away, map first, taps scroll to details
  {
    const { ctx, p } = await open({ ...devices['iPhone 13'] }, 'manager');
    await p.evaluate(() => { VF.mgr.ui.stView = 'map'; }); await go(p, 'm-stations');
    const lay = await p.evaluate(() => ({ filtersHidden: getComputedStyle(document.getElementById('st-filters')).display === 'none', btn: !!document.querySelector('.st-filter-btn') && getComputedStyle(document.querySelector('.st-filter-btn')).display !== 'none', mapTop: document.querySelector('#view .map-wrap').getBoundingClientRect().top, vh: innerHeight, banner: !!document.querySelector('.install-banner') }));
    ok(lay.filtersHidden && lay.btn, 'phone: station filters fold behind one “Filters” button');
    ok(lay.mapTop < lay.vh * 0.6, `phone: the map starts in the first screen (${Math.round(lay.mapTop)}px of ${lay.vh})`);
    ok(!lay.banner, 'phone: no install banner on inner pages');
    await p.click('.st-filter-btn'); await p.waitForTimeout(300);
    ok(await p.evaluate(() => getComputedStyle(document.getElementById('st-filters')).display !== 'none' && document.querySelector('.st-filter-btn').getAttribute('aria-expanded') === 'true'), 'phone: “Filters” opens them');
    await p.click('[data-act="m-stspeed"][data-k="dc"]'); await p.waitForTimeout(400);
    ok(await p.evaluate(() => /Filters\s*1/.test(document.querySelector('.st-filter-btn').textContent)), 'phone: the button shows how many filters are on');
    await p.evaluate(() => { VF.mgr.ui.stSpeed = 'all'; VF.mgr.ui.stFiltersOpen = false; VF.rerender(); }); await p.waitForTimeout(300);
    await p.evaluate(() => { window.scrollTo(0, 0); const g = document.querySelector('#view [data-act="m-stsel"]'); g.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await p.waitForTimeout(900);
    const seen = await p.evaluate(() => { const s = document.querySelector('#view .st-item.sel'); if (!s) return null; const r = s.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: innerHeight }; });
    ok(seen && seen.top < seen.vh && seen.bottom > 0, 'phone: tapping a station on the map brings its details into view');
    // full screen on a phone: nothing covers the map or its close button
    await p.click('#view .map-full-btn'); await p.waitForTimeout(400);
    const fs = await p.evaluate(() => { const btn = document.querySelector('.map-wrap.map-full .map-full-btn'); const r = btn.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); const mid = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return { btnOnTop: !!top && (top === btn || btn.contains(top)), mapOnTop: !!mid && !!mid.closest('.map-wrap.map-full') }; });
    ok(fs.btnOnTop && fs.mapOnTop, 'phone full screen: the map and its close button are on top of everything (header, tab bar)');
    await p.click('.map-wrap.map-full .map-full-btn'); await p.waitForTimeout(300);
    ok(await p.evaluate(() => !document.querySelector('.map-wrap.map-full')), 'phone full screen: the close button works');
    await go(p, 'm-dashboard');
    ok(!(await p.$('.install-banner')) && !!(await p.$('#view .tips-card')), 'phone home: one prompt at a time (tips first, no install offer yet)');
    await p.click('[data-act="tips-done"]'); await go(p, 'm-vehicles'); await go(p, 'm-dashboard');
    ok(!!(await p.$('.install-banner')), 'phone home: once the tips are done, the install offer shows');
    await ctx.close();
  }
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await b.close();
})();

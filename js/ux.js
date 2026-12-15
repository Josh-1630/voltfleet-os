/* VoltFleet OS — ease-of-use helpers shared by every role's app:
   - Full-screen maps: every map gets an expand button (Escape or the button again closes it).
   - "My location": a one-off position from the browser, used only on this device to find the nearest chargers.
     It is never saved, synced or sent anywhere.
   - Getting started: a short, dismissible card of tips on each role's home page, shown until "Got it". */
'use strict';
(function () {
  const { esc, icon } = VF;
  const U = VF.ux = { here: null, locating: false };
  const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } return null; };

  // ---------------------------------------------------------------- full-screen maps
  // Which map is full screen, by its map element's id, so a live re-draw of the page keeps it full screen.
  let fullId = null;
  const mapId = (w) => { const m = w.querySelector('.lmap[id], svg.map[id]'); return m ? m.id : null; };
  U.decorateMaps = () => {
    for (const w of document.querySelectorAll('#view .map-wrap')) {
      if (fullId && !w.classList.contains('map-full') && mapId(w) === fullId) setFull(w, true, true);
      if (w.querySelector(':scope > .map-full-btn')) continue;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'map-full-btn'; b.dataset.act = 'map-full';
      b.setAttribute('aria-label', 'Show the map full screen'); b.setAttribute('aria-pressed', 'false'); b.innerHTML = icon('maximize');
      w.appendChild(b);
    }
  };
  function setFull(wrap, on, quiet) {
    for (const a of document.querySelectorAll('.map-full-ancestor')) a.classList.remove('map-full-ancestor');
    if (on) for (let a = wrap.parentElement; a && a !== document.body; a = a.parentElement) a.classList.add('map-full-ancestor');
    wrap.classList.toggle('map-full', on); document.body.classList.toggle('map-full-open', on);
    fullId = on ? mapId(wrap) : null;
    let b = wrap.querySelector(':scope > .map-full-btn');
    if (!b) { U.decorateMaps(); b = wrap.querySelector(':scope > .map-full-btn'); }
    if (b) { b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', on ? 'Close the full-screen map' : 'Show the map full screen'); b.innerHTML = icon(on ? 'minimize' : 'maximize'); if (!quiet) b.focus(); }
    const l = wrap.querySelector('.lmap'); const inst = l && VF.maps && VF.maps.instances[l.id];
    if (inst) setTimeout(() => inst.map.invalidateSize(false), 60);
  }
  const openFull = () => document.querySelector('.map-wrap.map-full');
  VF.ACT['map-full'] = (el) => { const w = el.closest('.map-wrap'); if (w) setFull(w, !w.classList.contains('map-full')); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openFull()) { e.stopPropagation(); setFull(openFull(), false); } }, true);
  window.addEventListener('hashchange', () => { fullId = null; const w = openFull(); if (w) w.classList.remove('map-full'); document.body.classList.remove('map-full-open'); for (const a of document.querySelectorAll('.map-full-ancestor')) a.classList.remove('map-full-ancestor'); });
  // Live updates can replace a page's maps between full renders: keep buttons and the full-screen state in place.
  setInterval(() => { if (document.querySelector('#view .map-wrap')) U.decorateMaps(); else if (fullId) { fullId = null; document.body.classList.remove('map-full-open'); } }, 800);

  // ---------------------------------------------------------------- my location (this device only)
  U.locate = () => new Promise((resolve) => {
    if (U.here && Date.now() - U.here.at < 5 * 60e3) return resolve(U.here);
    if (!navigator.geolocation) { VF.toast('This browser can’t share your location.'); return resolve(null); }
    U.locating = true;
    navigator.geolocation.getCurrentPosition(
      (p) => { U.locating = false; U.here = { lat: p.coords.latitude, lon: p.coords.longitude, at: Date.now() }; resolve(U.here); },
      (err) => { U.locating = false; VF.toast(err && err.code === 1 ? 'Location is blocked for this site. Allow it in the browser’s settings to find chargers near you.' : 'Couldn’t get your location. Try again outside or later.'); resolve(null); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  });
  // Nearest map node to where you are (or null), for distances on the demo's road network.
  U.hereNode = () => (U.here && VF.nearestNode ? VF.nearestNode(U.here.lat, U.here.lon) : null);

  // ---------------------------------------------------------------- getting started
  const TIPS = {
    manager: [['layout-grid', 'Tap any tile or card to open the page behind it.'], ['search', 'Press / or use the search box to jump to any vehicle, station or driver.'], ['sparkles', 'Ask the assistant (bottom right) about your fleet in plain words.']],
    driver: [['bolt', 'Charge: one tap books the best charger on your route, so you skip the queue.'], ['wallet', 'Top up your wallet with MTN MoMo, Telecel Cash or AT Money.'], ['shield', 'Me: choose what data you share, any time.']],
    operator: [['plug', 'Tap a station to see its connectors and send remote commands.'], ['radio-tower', 'Real chargers: connect any OCPP 1.6J charger in a few minutes.'], ['sparkles', 'Ask the assistant (bottom right) about faults, bookings or prices.']],
    developer: [['key', 'Apps & keys: create an app and get its credentials.'], ['code', 'API explorer: try every endpoint with test vehicles.'], ['send', 'Webhooks: get told when charging starts, ends or a battery runs low.']],
    admin: [['layout-grid', 'Tap any tile or panel to open the page behind it.'], ['users', 'Users: personal details stay masked; revealing one is logged.'], ['shield', 'Privacy: consent records, data requests and the audit log.']],
  };
  U.tips = (role, page) => {
    const app = VF.apps[role]; if (!app || page !== app.home || !TIPS[role] || LS('voltfleet-os:tips:' + role)) return '';
    return `<section class="tips-card" aria-label="Getting started"><div class="tips-head"><strong>${icon('sparkles')}Getting started</strong>
        <button type="button" class="btn small" data-act="tips-done" data-role="${esc(role)}">Got it</button></div>
      <ul>${TIPS[role].map(([ic, t]) => `<li>${icon(ic)}<span>${esc(t)}</span></li>`).join('')}</ul></section>`;
  };
  VF.ACT['tips-done'] = (el) => { LS('voltfleet-os:tips:' + el.dataset.role, '1'); const c = el.closest('.tips-card'); if (c) c.remove(); };
  U.resetTips = () => { for (const r of Object.keys(TIPS)) LS('voltfleet-os:tips:' + r, null); };
})();

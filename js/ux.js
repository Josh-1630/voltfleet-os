/* VoltFleet OS — ease-of-use helpers shared by every role's app:
   - Full-screen maps: every map gets an expand button (Escape or the button again closes it).
   - "My location": a one-off position from the browser, used only on this device to find the nearest chargers.
     It is never saved, synced or sent anywhere.
   - Getting started: a short, dismissible card of tips on each role's home page, shown until "Got it".
   - Phones: a bottom tab bar for every role (four main pages and More), and tables that read as cards.
   - Search doubles as a quick-action launcher: with nothing typed it offers the role's common tasks and recent pages
     (page names only, kept on this device). */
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
    manager: [['layout-grid', 'Tap any tile or card to open the page behind it.'], ['search', 'Search (top of the screen) finds any vehicle, station or driver, and starts tasks like adding a vehicle.'], ['sparkles', 'Ask the assistant (bottom right) about your fleet in plain words.']],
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

  // ---------------------------------------------------------------- phone tab bar
  // Four main pages per role; everything else is one tap away under More (the full menu). Drivers keep their own five.
  U.TABS = {
    manager: [['m-dashboard', 'Home'], ['m-vehicles', 'Vehicles'], ['m-stations', 'Charging'], ['m-trips', 'Trips']],
    operator: [['op-live', 'Live'], ['op-stations', 'Stations'], ['op-bookings', 'Bookings'], ['op-alerts', 'Alerts']],
    admin: [['ad-overview', 'Overview'], ['ad-users', 'Users'], ['ad-privacy', 'Privacy'], ['ad-system', 'System']],
    developer: [['dev-overview', 'Overview'], ['dev-apps', 'Apps'], ['dev-explorer', 'Explorer'], ['dev-docs', 'Docs']],
  };
  U.tabbar = (role, on) => {
    const app = VF.apps[role]; if (!app) return '';
    const navOf = (id) => app.nav.find((n) => n.id === id && !n.hidden);
    if (!U.TABS[role]) return app.nav.filter((n) => !n.hidden).map((n) => `<a class="tab" href="#${n.id}" ${on === n.id ? 'aria-current="page"' : ''}>${icon(n.icon)}<span>${esc(n.label)}</span></a>`).join('');
    const tabs = U.TABS[role].filter(([id]) => navOf(id));
    const inTabs = tabs.some(([id]) => id === on);
    return tabs.map(([id, label]) => { const n = navOf(id); const b = app.badge ? app.badge(id) : 0; return `<a class="tab" href="#${id}" ${on === id ? 'aria-current="page"' : ''}>${icon(n.icon)}<span>${esc(label)}</span>${b ? `<i class="tab-badge" aria-label="${b} new">${b > 9 ? '9+' : b}</i>` : ''}</a>`; }).join('')
      + `<button type="button" class="tab" data-act="sb-open" aria-label="More pages"${inTabs ? '' : ' aria-current="page"'}>${icon('menu')}<span>More</span></button>`;
  };

  // ---------------------------------------------------------------- quick actions and recent pages (search)
  // Each entry: [icon, label, sub, { act } or { href }, extra words to match]. Actions open the same dialogs as the buttons.
  U.QUICK = {
    manager: [['plug-zap', 'Start a charging session', 'Charge a vehicle at a station', { act: 'm-start-session' }, 'charge plug'], ['plus', 'Add a vehicle', 'Fleet', { act: 'm-add-vehicle' }, 'new car van'], ['user-plus', 'Add a driver', 'Fleet', { act: 'm-add-driver' }, 'new employee'], ['map-pin', 'Find a charger', 'Charging stations near a vehicle or you', { href: '#m-stations' }, 'nearest station'], ['route', 'Plan a journey', 'Trips', { href: '#m-trips' }, 'trip route dispatch']],
    driver: [['bolt', 'Book a charger on my route', 'Holds a slot so you skip the queue', { act: 'd-auto' }, 'charge reserve'], ['plus', 'Top up my wallet', 'MTN MoMo, Telecel Cash or AT Money', { act: 'd-topup' }, 'money pay momo'], ['ticket', 'My bookings', 'Bookings', { href: '#driver-bookings' }, 'reservation slot'], ['shield', 'What I share', 'Me & privacy', { href: '#driver-privacy' }, 'privacy data consent']],
    operator: [['activity', 'See the live network', 'Live', { href: '#op-live' }, 'status load'], ['calendar', 'Check bookings', 'Bookings', { href: '#op-bookings' }, 'reservation slot'], ['tag', 'Change prices', 'Pricing & load', { href: '#op-pricing' }, 'tariff kwh price'], ['triangle-alert', 'Open alerts', 'Alerts & OCPP', { href: '#op-alerts' }, 'fault error']],
    admin: [['users', 'Find a user', 'Users', { href: '#ad-users' }, 'account person'], ['shield', 'Data requests', 'Privacy', { href: '#ad-privacy' }, 'erasure consent audit'], ['heart-pulse', 'System health', 'System', { href: '#ad-system' }, 'status uptime']],
    developer: [['key', 'Create an app and key', 'Apps & keys', { href: '#dev-apps' }, 'api credentials token'], ['code', 'Try the API', 'API explorer', { href: '#dev-explorer' }, 'endpoint request'], ['send', 'Set up a webhook', 'Webhooks', { href: '#dev-webhooks' }, 'events callback'], ['file-text', 'Read the docs', 'Docs & pricing', { href: '#dev-docs' }, 'documentation price']],
  };
  const toResult = ([ic, label, sub, go]) => Object.assign({ icon: ic, label, sub }, go);
  U.quick = (role) => (U.QUICK[role] || []).filter(([, , , go]) => !go.act || VF.ACT[go.act]).map(toResult);
  // Every word typed must appear somewhere (so "add veh" finds "Add a vehicle").
  U.quickMatch = (role, q) => { const words = q.toLowerCase().split(/\s+/).filter(Boolean); if (!words.length) return []; return (U.QUICK[role] || []).filter(([, l, s, go, kw]) => { const hay = (l + ' ' + s + ' ' + (kw || '')).toLowerCase(); return (!go.act || VF.ACT[go.act]) && words.every((w) => hay.includes(w)); }).map(toResult); };
  const RKEY = (role) => 'voltfleet-os:recent:' + role;
  U.visit = (role, page) => {
    const app = VF.apps[role]; if (!app || page === app.home) return;
    let r = []; try { r = JSON.parse(LS(RKEY(role)) || '[]'); } catch (e) { r = []; }
    if (!Array.isArray(r)) r = [];
    r = [page].concat(r.filter((x) => x !== page && typeof x === 'string')).slice(0, 4); LS(RKEY(role), JSON.stringify(r));
  };
  U.recent = (role, current) => {
    const app = VF.apps[role]; if (!app) return [];
    let r = []; try { r = JSON.parse(LS(RKEY(role)) || '[]'); } catch (e) { r = []; }
    return (Array.isArray(r) ? r : []).map((id) => app.nav.find((n) => n.id === id && !n.hidden)).filter((n) => n && n.id !== current).slice(0, 3).map((n) => ({ icon: n.icon, label: n.title || n.label, sub: 'Page', href: '#' + n.id }));
  };

  // ---------------------------------------------------------------- tables that read as cards on phones
  // Each cell carries its column name, so a narrow screen can show "Driver: Kwame" instead of a squeezed grid.
  U.labelTables = (root) => {
    for (const t of (root || document).querySelectorAll('#view table.t')) {
      const heads = [...t.querySelectorAll(':scope > thead th')].map((th) => th.textContent.trim());
      if (!heads.length) continue;
      t.classList.add('t-cards');
      for (const tr of t.querySelectorAll(':scope > tbody > tr')) {
        let i = 0;
        for (const td of tr.children) { const span = +td.getAttribute('colspan') || 1; if (!td.hasAttribute('data-label')) td.setAttribute('data-label', span > 1 ? '' : heads[i] || ''); i += span; }
      }
    }
  };
  setInterval(() => { if (document.querySelector('#view table.t td:not([data-label])')) U.labelTables(); }, 700);
})();


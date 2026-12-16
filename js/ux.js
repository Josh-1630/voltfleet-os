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
  // ---------------------------------------------------------------- phones: feel like a native app
  // Swipe left or right to move between the tabs, pages slide in from the side you're heading, each tab remembers
  // where you were (tap the tab you're on to go back to the top), More opens as a bottom sheet you can swipe away,
  // and the Ask button steps aside while you scroll down. Nothing here runs on a computer screen.
  const phone = () => window.matchMedia && window.matchMedia('(max-width: 820px)').matches;
  const tabsNow = () => [...document.querySelectorAll('#tabbar a.tab')].map((a) => a.getAttribute('href').slice(1));
  const buzz = () => { try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) { /* not supported */ } };
  const pos = {}; let restoreFor = null;
  U.dir = null; // 'next' or 'back' for the next page change, so it slides in from the right side
  U.goTab = (page, how) => {
    const list = tabsNow(); const from = list.indexOf(VF.route()); const to = list.indexOf(page);
    U.dir = from >= 0 && to >= 0 ? (to > from ? 'next' : 'back') : null;
    restoreFor = page; buzz();
    if (location.hash !== '#' + page) location.hash = page;
    return how;
  };
  // Called by the shell after a page is opened: slide in, then put the scroll back where this tab was left.
  U.entered = (view, page) => {
    if (U.dir && phone() && !(VF.motion && VF.motion.reduced())) {
      view.setAttribute('data-dir', U.dir);
      clearTimeout(U.dirT); U.dirT = setTimeout(() => view.removeAttribute('data-dir'), 450);
    }
    U.dir = null;
    if (restoreFor === page && pos[page] > 0) { const y = pos[page]; requestAnimationFrame(() => window.scrollTo(0, y)); }
    restoreFor = null;
  };
  let lastY = window.scrollY, ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      ticking = false; const y = window.scrollY; const r = VF.route(); if (r) pos[r] = y;
      const b = document.body; if (!b) return;
      b.classList.toggle('is-scrolled', y > 8);
      if (Math.abs(y - lastY) > 6) { b.classList.toggle('scroll-down', y > lastY && y > 120); lastY = y; }
      clearTimeout(U.idleT); U.idleT = setTimeout(() => b.classList.remove('scroll-down'), 1200); // back once you stop
    });
  }, { passive: true });
  // Tab bar: remember the direction, and a tap on the tab you're already on goes back to the top.
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('#tabbar a.tab'); if (!a) return;
    const page = a.getAttribute('href').slice(1);
    if (page === VF.route()) { e.preventDefault(); window.scrollTo({ top: 0, behavior: VF.motion && VF.motion.reduced() ? 'auto' : 'smooth' }); buzz(); return; }
    e.preventDefault(); U.goTab(page, 'tap');
  }, true);

  // Swipe between tabs. Not on maps, charts, sliders, text fields, or anything that scrolls sideways itself.
  const NO_SWIPE = '.lmap, .map-wrap, .leaflet-container, .chart-slot, input, textarea, select, [contenteditable], .seg, .tk-viewport, .op-st-pick, .dialog, .sheet, .d-sheet, .ai-panel, details[open] .conn-chips, [data-noswipe]';
  const scrollsSideways = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (n.scrollWidth > n.clientWidth + 2) { const o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll') return true; }
    }
    return false;
  };
  let sw = null;
  const blocked = () => document.body.classList.contains('map-full-open') || !!document.querySelector('.drawer-open') || (() => { const d = document.getElementById('dialog'); return !!(d && !d.hidden); })();
  document.addEventListener('touchstart', (e) => {
    sw = null; const why = (w) => { U.swipeWhy = w; };
    if (!phone() || e.touches.length !== 1 || blocked()) return why('off');
    const t = e.target; const view = document.getElementById('view');
    if (!view || !view.contains(t)) return why('outside');
    if ((t.closest && t.closest(NO_SWIPE)) || scrollsSideways(t)) return why('own-swipe');
    const p = e.touches[0];
    if (p.clientX < 18 || p.clientX > window.innerWidth - 18) return why('edge'); // leave the screen edges to the browser's own back gesture
    sw = { x: p.clientX, y: p.clientY, t: Date.now() }; why('tracking');
    // Live updates can replace the card under the finger mid-swipe; the end of the touch then goes to the old,
    // detached element and never reaches the document. Listen on the element itself too.
    t.addEventListener('touchend', swipeEnd, { once: true, passive: true });
  }, { passive: true });
  document.addEventListener('touchend', (e) => swipeEnd(e), { passive: true });
  function swipeEnd(e) {
    if (!sw) return; const s = sw; sw = null;
    const p = e.changedTouches[0]; const dx = p.clientX - s.x, dy = p.clientY - s.y;
    if (Date.now() - s.t > 1000 || Math.abs(dx) < 80 || Math.abs(dx) < Math.abs(dy) * 2) { U.swipeWhy = 'not-a-swipe'; return; }
    U.swipeWhy = 'swipe';
    const list = tabsNow(); const i = list.indexOf(VF.route()); if (i < 0) return;
    const j = i + (dx < 0 ? 1 : -1); if (j < 0 || j >= list.length) return;
    U.goTab(list[j], 'swipe');
  }

  // More: a bottom sheet on phones. Drag it down to close.
  let sh = null;
  document.addEventListener('touchstart', (e) => {
    sh = null; if (!phone()) return;
    const side = e.target.closest && e.target.closest('.drawer-open .sidebar'); if (!side) return;
    if (side.scrollTop > 0 && !e.target.closest('.sb-head')) return;
    sh = { y: e.touches[0].clientY, el: side, dy: 0 };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!sh) return; sh.dy = Math.max(0, e.touches[0].clientY - sh.y);
    if (sh.dy > 4) { sh.el.style.transition = 'none'; sh.el.style.transform = `translateY(${sh.dy}px)`; }
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (!sh) return; const s = sh; sh = null;
    s.el.style.transition = ''; s.el.style.transform = '';
    if (s.dy > 90 && VF.ACT['sb-close']) VF.ACT['sb-close']();
  }, { passive: true });
})();

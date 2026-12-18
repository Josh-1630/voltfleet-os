// Ease of use, round 2: a phone tab bar for every role, a slim phone header with search behind an icon, search as a
// quick-action launcher (common tasks, recent pages, Ctrl/Cmd+K, arrow keys), tables that read as cards on phones,
// and the driver's home putting an urgent charge first and showing what driving electric saved.
const { chromium, devices } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
const BLOCK = /supabase\.co|cartocdn|maptiler|osrm|wikipedia|wikimedia|open-meteo|fonts\.g/;
(async () => {
  const b = await chromium.launch(); const errs = [];
  const open = async (ctxOpts, role) => {
    const ctx = await b.newContext({ serviceWorkers: 'block', ...ctxOpts }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message)); await p.route(BLOCK, (r) => r.abort());
    await p.goto('http://localhost:8080/?demo'); await p.waitForTimeout(500);
    await p.click(`[data-role="${role}"]`); await p.click('.demo-acct:not([disabled])'); await p.waitForTimeout(1500);
    return { ctx, p };
  };
  const go = async (p, h) => { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(800); };
  const phone = devices['iPhone 13'];

  // ---------------------------------------------------------------- phone tab bar, every role
  const TABS = { manager: ['m-dashboard', 'm-vehicles', 'm-stations', 'm-trips', 'm-settings'], operator: ['op-live', 'op-stations', 'op-bookings', 'op-alerts', 'op-reports'], admin: ['ad-overview', 'ad-users', 'ad-privacy', 'ad-system', 'ad-network'], developer: ['dev-overview', 'dev-apps', 'dev-explorer', 'dev-docs', 'dev-webhooks'] };
  for (const [role, [home, t2, t3, t4, inner]] of Object.entries(TABS)) {
    const { ctx, p } = await open(phone, role);
    await go(p, home);
    const bar = await p.evaluate(() => { const t = document.getElementById('tabbar'); const r = t.getBoundingClientRect(); return { shown: getComputedStyle(t).display !== 'none', bottom: Math.round(r.bottom), vh: innerHeight, links: [...t.querySelectorAll('a.tab')].map((a) => a.getAttribute('href')), more: !!t.querySelector('button.tab[data-act="sb-open"]'), menuBtn: getComputedStyle(document.querySelector('.menu-btn')).display }; });
    ok(bar.shown && bar.bottom >= bar.vh - 1 && bar.links.join() === [home, t2, t3, t4].map((x) => '#' + x).join() && bar.more, `${role} phone: tab bar at the foot with 4 pages and More (${bar.links.join(' ')})`);
    ok(bar.menuBtn === 'none', `${role} phone: no separate menu button in the header`);
    await p.click(`#tabbar a[href="#${t3}"]`); await p.waitForTimeout(700);
    ok(await p.evaluate((t) => location.hash === '#' + t && document.querySelector(`#tabbar a[href="#${t}"]`).getAttribute('aria-current') === 'page', t3), `${role} phone: a tab opens its page and shows as current`);
    await go(p, inner);
    ok(await p.evaluate(() => document.querySelector('#tabbar [data-act="sb-open"]').getAttribute('aria-current') === 'page'), `${role} phone: on a page under More, More shows as current`);
    await p.click('#tabbar [data-act="sb-open"]'); await p.waitForTimeout(400);
    ok(await p.evaluate(() => document.getElementById('console').classList.contains('drawer-open')), `${role} phone: More opens the full menu`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    // nothing important hides behind the tab bar: the page's end can scroll above it
    const pad = await p.evaluate(() => parseFloat(getComputedStyle(document.getElementById('view')).paddingBottom));
    ok(pad >= 80, `${role} phone: the page leaves room for the tab bar (${pad}px)`);
    await ctx.close();
  }
  { // drivers keep their five tabs
    const { ctx, p } = await open(phone, 'driver');
    const tabs = await p.$$eval('#tabbar .tab span', (s) => s.map((x) => x.textContent));
    ok(tabs.join() === 'Home,Charge,Wallet,Bookings,Me', 'driver phone: own five tabs, no More (' + tabs.join() + ')');
    await ctx.close();
  }
  { // desktop: no tab bar, sidebar as before
    const { ctx, p } = await open({ viewport: { width: 1366, height: 860 } }, 'manager');
    ok(await p.evaluate(() => getComputedStyle(document.getElementById('tabbar')).display === 'none' && getComputedStyle(document.getElementById('sidebar')).display !== 'none'), 'desktop: sidebar, no tab bar');
    await ctx.close();
  }

  // ---------------------------------------------------------------- slim phone header and search
  {
    const { ctx, p } = await open(phone, 'manager');
    await go(p, 'm-stations'); await go(p, 'm-vehicles');
    const h = await p.evaluate(() => ({ crumbs: getComputedStyle(document.getElementById('crumbs')).display, search: getComputedStyle(document.getElementById('g-search-box')).display, top: Math.round(document.querySelector('.topbar').getBoundingClientRect().height), title: document.getElementById('view-title').textContent }));
    ok(h.crumbs === 'none' && h.search === 'none' && h.title === 'My Vehicles', `phone header: title only, search behind an icon (${h.top}px tall)`);
    ok(h.top <= 64, `phone header: slim (${h.top}px)`);
    await p.click('[data-act="search-open"]'); await p.waitForTimeout(300);
    const s = await p.evaluate(() => ({ shown: getComputedStyle(document.getElementById('g-search-box')).display !== 'none', focus: document.activeElement && document.activeElement.id, groups: [...document.querySelectorAll('#g-results .pop-group')].map((g) => g.textContent), items: [...document.querySelectorAll('#g-results .pop-item strong')].map((x) => x.textContent), exp: document.querySelector('[data-act="search-open"]').getAttribute('aria-expanded') }));
    ok(s.shown && s.focus === 'g-search' && s.exp === 'true', 'phone: the search icon opens and focuses the search box');
    ok(s.groups[0] === 'Quick actions' && s.items.includes('Add a vehicle') && s.items.includes('Start a charging session'), 'nothing typed: quick actions offered (' + s.items.slice(0, 5).join(', ') + ')');
    ok(s.groups.includes('Recent') && s.items.includes('Charging Stations') && !s.items.includes('My Vehicles'), 'recent pages listed, not the page you are on (' + s.items.slice(-2).join(', ') + ')');
    await p.fill('#g-search', 'add veh'); await p.waitForTimeout(250);
    const first = await p.$eval('#g-results .pop-item strong', (x) => x.textContent);
    ok(first === 'Add a vehicle', 'typing finds a task by its words: ' + first);
    await p.keyboard.press('Enter'); await p.waitForTimeout(500);
    ok(await p.evaluate(() => { const d = document.getElementById('dialog'); return d && !d.hidden && /vehicle/i.test(d.textContent); }), 'Enter runs it: the Add vehicle form opens');
    ok(await p.evaluate(() => !document.querySelector('.topbar').classList.contains('search-open')), 'and the search box folds away');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    await p.click('[data-act="search-open"]'); await p.waitForTimeout(200); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok(await p.evaluate(() => !document.querySelector('.topbar').classList.contains('search-open') && document.getElementById('g-results').hidden), 'Escape closes the search box');
    const stored = await p.evaluate(() => localStorage.getItem('voltfleet-os:recent:manager'));
    ok(/^\["m-[a-z0-9-]+"(,"m-[a-z0-9-]+")*\]$/.test(stored || ''), 'recent pages are stored as page names only: ' + stored);
    await ctx.close();
  }
  { // desktop keyboard: Ctrl+K, arrows, Enter
    const { ctx, p } = await open({ viewport: { width: 1366, height: 860 } }, 'manager');
    await p.keyboard.press('Control+k'); await p.waitForTimeout(300);
    ok(await p.evaluate(() => document.activeElement.id === 'g-search' && !document.getElementById('g-results').hidden), 'desktop: Ctrl+K opens search with quick actions');
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');
    const label = await p.evaluate(() => document.activeElement.classList.contains('pop-item') && document.activeElement.querySelector('strong').textContent);
    ok(label === 'Add a vehicle', 'arrow keys move through the list: ' + label);
    await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowUp');
    ok(await p.evaluate(() => document.activeElement.id === 'g-search'), 'arrow up returns to the search box');
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok(await p.evaluate(() => document.getElementById('g-results').hidden), 'Escape closes it');
    await p.keyboard.press('/'); await p.waitForTimeout(200); await p.fill('#g-search', 'van 0'); await p.waitForTimeout(200);
    ok((await p.$$('#g-results .pop-item')).length > 0, 'typing still finds vehicles');
    await ctx.close();
  }
  { // driver quick actions run the real dialogs
    const { ctx, p } = await open(phone, 'driver');
    await p.click('[data-act="search-open"]'); await p.waitForTimeout(250);
    const items = await p.$$eval('#g-results .pop-item strong', (x) => x.map((y) => y.textContent));
    ok(items[0] === 'Book a charger on my route' && items.includes('Top up my wallet'), 'driver: quick actions (' + items.slice(0, 4).join(', ') + ')');
    await p.click('#g-results .pop-item:has-text("Top up my wallet")'); await p.waitForTimeout(500);
    ok(await p.evaluate(() => { const d = document.getElementById('dialog'); return d && !d.hidden && /Mobile Money/.test(d.textContent); }), 'driver: Top up opens the Mobile Money form');
    await ctx.close();
  }

  // ---------------------------------------------------------------- tables as cards on phones
  for (const [role, page] of [['operator', 'op-bookings'], ['admin', 'ad-users'], ['operator', 'op-reports']]) {
    const { ctx, p } = await open(phone, role);
    await p.evaluate(() => { if (VF.ui.operator) Object.assign(VF.ui.operator.more, { bookings: true, reports: true }); });
    await go(p, page);
    const t = await p.evaluate(() => {
      const tb = [...document.querySelectorAll('#view table.t')].find((x) => !x.classList.contains('matrix') && !x.classList.contains('access') && x.querySelector('tbody tr td'));
      if (!tb) return null;
      const td = tb.querySelector('tbody tr td:nth-child(2)'); const row = tb.querySelector('tbody tr');
      return { labelled: [...tb.querySelectorAll('tbody td')].every((c) => c.hasAttribute('data-label')), label: td && td.getAttribute('data-label'), tdDisplay: td && getComputedStyle(td).display, rowW: Math.round(row.getBoundingClientRect().width), vw: innerWidth, over: document.documentElement.scrollWidth > innerWidth + 1, before: td && getComputedStyle(td, '::before').content };
    });
    ok(t && t.labelled && t.tdDisplay === 'flex' && t.before && t.before.includes(t.label), `${role} ${page}: table rows read as labelled cards (“${t && t.label}”)`);
    ok(t && t.rowW <= t.vw && !t.over, `${role} ${page}: cards fit the screen, no sideways scroll (${t && t.rowW}/${t && t.vw})`);
    await ctx.close();
  }
  { // the same tables stay tables on desktop
    const { ctx, p } = await open({ viewport: { width: 1366, height: 860 } }, 'operator');
    await p.evaluate(() => { VF.ui.operator.more.bookings = true; });
    await go(p, 'op-bookings');
    ok(await p.evaluate(() => getComputedStyle(document.querySelector('#view table.t tbody td')).display === 'table-cell'), 'desktop: tables unchanged');
    await ctx.close();
  }

  // ---------------------------------------------------------------- driver home: savings, and an urgent charge first
  {
    const { ctx, p } = await open(phone, 'driver');
    await go(p, 'driver-home');
    const w = await p.evaluate(() => { const a = document.querySelector('#view .win-strip'); return a ? { href: a.getAttribute('href'), text: a.textContent } : null; });
    ok(w && w.href === '#driver-wallet' && /You saved GHS [\d,]+ vs petrol/.test(w.text), 'driver home: shows what driving electric saved, linking to the wallet: ' + (w && w.text.trim().slice(0, 60)));
    const low = await p.evaluate(() => !!document.querySelector('#view .charge-card.is-low'));
    if (low) {
      const order = await p.evaluate(() => { const c = document.querySelector('#view .charge-card.is-low').getBoundingClientRect().top; const others = [...document.querySelectorAll('#view .dash > .card, #view .win-strip')].filter((x) => !x.classList.contains('charge-card')).map((x) => x.getBoundingClientRect().top); return { c, minOther: Math.min(...others) }; });
      ok(order.c <= order.minOther, 'driver home (phone): a needed charge comes before everything else');
    } else ok(true, 'driver home: no charge needed in this run (order check skipped)');
    await ctx.close();
  }
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await b.close();
})();

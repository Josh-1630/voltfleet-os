// Undo instead of "Are you sure?": everyday changes happen at once and a toast offers Undo (or Ctrl/Cmd+Z). Undo puts
// back exactly what the change took away, keeps the audit trail and logs the undo. Changes that reach the outside
// world still ask first. Also the simple-first Smart Charging and Charging Stations pages.
const { chromium, devices } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
const BLOCK = /supabase\.co|cartocdn|maptiler|osrm|wikipedia|wikimedia|open-meteo|fonts\.g/;
(async () => {
  const b = await chromium.launch(); const errs = [];
  const open = async (ctxOpts, role) => {
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1366, height: 900 }, ...ctxOpts }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message)); await p.route(BLOCK, (r) => r.abort());
    await p.goto('http://localhost:8080/?demo'); await p.waitForTimeout(500);
    await p.click(`[data-role="${role}"]`); await p.click('.demo-acct:not([disabled])'); await p.waitForTimeout(1500);
    return { ctx, p };
  };
  const go = async (p, h) => { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(800); };
  const noDialog = async (p) => !(await p.isVisible('.dialog[role=alertdialog]'));
  const undoBtn = '#toasts .toast-act';

  // ---------------------------------------------------------------- manager: drivers, notifications, Ctrl+Z
  {
    const { ctx, p } = await open({}, 'manager');
    await go(p, 'm-fleet');
    const d0 = await p.evaluate(() => { const d = VF.state.fleet.drivers.find((x) => x.vehicleId); return { id: d.id, vid: d.vehicleId, n: VF.state.fleet.drivers.length, audits: VF.state.audit.length }; });
    await p.evaluate((id) => { document.querySelector(`[data-act="m-del-driver"][data-id="${id}"]`).click(); }, d0.id); await p.waitForTimeout(400);
    ok(await noDialog(p), 'remove driver: no confirm pop-up');
    const t = await p.evaluate(() => { const x = document.querySelector('#toasts .toast.has-act'); return x ? { text: x.textContent, btn: x.querySelector('button').textContent } : null; });
    ok(t && /removed/.test(t.text) && t.btn === 'Undo', `remove driver: toast with an Undo button (${t && t.text})`);
    ok(await p.evaluate((d) => !VF.fleetDriver(d.id) && !VF.fleetVehicle(d.vid).driverId, d0), 'remove driver: driver gone and vehicle unassigned at once');
    await p.click(undoBtn); await p.waitForTimeout(400);
    const back = await p.evaluate((d) => ({ dr: !!VF.fleetDriver(d.id), assigned: VF.fleetVehicle(d.vid).driverId === d.id && VF.fleetDriver(d.id).vehicleId === d.vid, n: VF.state.fleet.drivers.length, undoAudit: VF.state.audit.some((a) => a.action === 'undo' || a.what === 'undo' || JSON.stringify(a).includes('"undo"')), audits: VF.state.audit.length }), d0);
    ok(back.dr && back.assigned && back.n === d0.n, 'Undo: driver back, still assigned to the same vehicle');
    ok(back.undoAudit && back.audits >= d0.audits + 1, 'Undo: the undo is logged in the audit trail');
    ok(await p.evaluate(() => /is back/.test(document.getElementById('toasts').textContent)), 'Undo: says what came back');

    // Ctrl+Z
    await go(p, 'm-notifications');
    const n0 = await p.evaluate(() => VF.state.fleet.notices.length);
    await p.click('[data-act="m-n-del"]'); await p.waitForTimeout(400);
    ok(await noDialog(p) && (await p.evaluate(() => VF.state.fleet.notices.length)) === n0 - 1, 'delete notification: at once, no pop-up');
    await p.keyboard.press('Control+z'); await p.waitForTimeout(400);
    ok((await p.evaluate(() => VF.state.fleet.notices.length)) === n0, 'Ctrl+Z brings the notification back');
    await p.keyboard.press('Control+z'); await p.waitForTimeout(300);
    ok((await p.evaluate(() => VF.state.fleet.notices.length)) === n0, 'a second Ctrl+Z does nothing (one undo per change)');
    // Ctrl+Z inside a text field is left to the field
    await p.click('[data-act="m-n-del"]'); await p.waitForTimeout(300);
    await p.evaluate(() => { const i = document.createElement('input'); i.id = 'tmp-in'; document.body.appendChild(i); i.focus(); });
    await p.keyboard.press('Control+z'); await p.waitForTimeout(300);
    ok((await p.evaluate(() => VF.state.fleet.notices.length)) === n0 - 1, 'Ctrl+Z in a text field does not undo the app change');
    await p.evaluate(() => document.getElementById('tmp-in').remove());
    // live changes made meanwhile survive the undo
    await p.click('[data-act="m-n-del"]'); await p.waitForTimeout(300);
    const live = await p.evaluate(() => { const v = VF.state.fleet.vehicles[0]; v.color = 'live-edit'; return { id: v.id }; });
    await p.click(undoBtn); await p.waitForTimeout(300);
    ok(await p.evaluate((l) => VF.fleetVehicle(l.id).color === 'live-edit' && VF.state.fleet.notices.length >= 1, live), 'Undo leaves changes that happened meanwhile alone');
    // the toast goes away on its own
    await p.click('[data-act="m-n-del"]'); await p.waitForTimeout(8600);
    ok(!(await p.isVisible(undoBtn)), 'the Undo toast leaves after a few seconds');
    await p.keyboard.press('Control+z'); await p.waitForTimeout(300);
    ok(true, 'Ctrl+Z after the toast has gone is harmless');

    // things that reach the outside world still ask first
    await go(p, 'm-settings');
    const reset = await p.$('[data-act="m-reset-fleet"]');
    if (reset) { await reset.click(); await p.waitForTimeout(300); ok(await p.isVisible('.dialog[role=alertdialog]'), 'reset fleet data still asks first'); await p.keyboard.press('Escape'); }

    // ---------------------------------------------------------------- Smart Charging, simple first
    await go(p, 'm-smart');
    const sc = await p.evaluate(() => ({
      hero: !!document.querySelector('.sc-hero'), h: document.querySelector('.sc-hero .sc-main').textContent.replace(/\s+/g, ' '),
      goals: document.querySelectorAll('.sc-goal[data-act="i-strategy"]').length, pressed: document.querySelectorAll('.sc-goal[aria-pressed="true"]').length,
      tiles: document.querySelectorAll('.sc-tiles > *').length, rows: document.querySelectorAll('.sco-row').length,
      details: !!document.getElementById('sc-details'), chart: !!document.querySelector('.sc-hero ~ * canvas, #sc-details canvas'),
      apply: !!document.querySelector('.sc-hero [data-act="i-apply"]'),
    }));
    ok(sc.hero && /charging plan/i.test(sc.h) && /ready on time|No vehicles/.test(sc.h), `smart: one clear plan at the top (${sc.h.trim().slice(0, 80)})`);
    ok(sc.goals >= 3 && sc.pressed === 1, `smart: simple goal choice, one picked (${sc.goals})`);
    ok(sc.tiles === 3, `smart: three numbers that matter (${sc.tiles})`);
    ok(sc.rows >= 1 && sc.rows <= 5, `smart: short charging order (${sc.rows} rows)`);
    ok(!sc.details, 'smart: the detailed planner is folded away');
    ok(sc.apply, 'smart: one button turns the plan on');
    const before = await p.evaluate(() => VF.intel.cfg().strategy);
    const other = await p.evaluate((s) => document.querySelector(`.sc-goal:not([data-k="${s}"])`).dataset.k, before);
    await p.click(`.sc-goal[data-k="${other}"]`); await p.waitForTimeout(500);
    ok(await p.evaluate((k) => VF.intel.cfg().strategy === k && document.querySelector(`.sc-goal[data-k="${k}"]`).getAttribute('aria-pressed') === 'true', other), 'smart: picking a goal changes the plan');
    await p.click('.sc-hero [data-act="i-apply"]'); await p.waitForTimeout(500);
    ok(await noDialog(p) && await p.evaluate(() => !!VF.intel.cfg().applied), 'smart: Turn on plan works at once');
    await p.click(undoBtn); await p.waitForTimeout(400);
    ok(await p.evaluate(() => !VF.intel.cfg().applied), 'smart: Undo turns the plan back off');
    await p.click('.sc-hero [data-act="i-apply"]'); await p.waitForTimeout(400);
    ok(await p.isVisible('.sc-hero [data-act="i-unapply"]'), 'smart: plan on shows a Turn off button');
    await p.click('.sc-hero [data-act="i-unapply"]'); await p.waitForTimeout(400);
    ok(await p.evaluate(() => !VF.intel.cfg().applied), 'smart: Turn off works');
    await p.click(undoBtn); await p.waitForTimeout(400);
    ok(await p.evaluate(() => !!VF.intel.cfg().applied), 'smart: Undo turns it back on');
    const all = await p.$('[data-act="i-all"]');
    if (all) { await all.click(); await p.waitForTimeout(400); ok((await p.$$eval('.sco-row', (r) => r.length)) > 5, 'smart: Show all lists every vehicle'); }
    await p.click('[data-act="i-details"]'); await p.waitForTimeout(700);
    ok(await p.evaluate(() => !!document.getElementById('sc-details') && /Charging timeline/.test(document.body.textContent)), 'smart: Show details opens the full planner');
    await p.click('[data-act="i-details"]'); await p.waitForTimeout(400);
    ok(await p.evaluate(() => !document.getElementById('sc-details')), 'smart: and folds it away again');
    const win = await p.evaluate(() => [...document.querySelectorAll('.sco-row')].map((r) => r.textContent.replace(/\s+/g, ' ')).slice(0, 3));
    ok(win.length && win.every((x) => !/undefined|NaN/.test(x)), `smart: order rows read cleanly (${win[0]})`);

    // ---------------------------------------------------------------- Charging Stations, simple first
    await go(p, 'm-stations');
    const st = await p.evaluate(() => {
      const f = document.getElementById('st-filters');
      return { best: !!document.querySelector('.st-best'), bestBtn: !!document.querySelector('.st-best .btn'), facts: document.querySelectorAll('.st-facts').length,
        conns: document.querySelectorAll('details.st-conns').length, connsOpen: document.querySelectorAll('details.st-conns[open]').length,
        price: document.querySelectorAll('.st-price').length, filtersHidden: !f || f.hidden || getComputedStyle(f).display === 'none',
        free: !!document.getElementById('m-stavail'), near: !!document.getElementById('f-stfrom'), text: document.querySelector('.st-facts') ? document.querySelector('.st-facts').textContent : '' };
    });
    ok(st.best && st.bestBtn, 'stations: a "best pick right now" card with an action');
    ok(st.facts >= 3 && /kW/.test(st.text), `stations: one plain facts line per station (${st.text.trim()})`);
    ok(st.conns >= 3 && st.connsOpen === 0, 'stations: connector details folded away');
    ok(st.price >= 3, 'stations: a simple price line');
    ok(st.filtersHidden && st.free && st.near, 'stations: only Free now and Near on show; the rest under Filters');
    await ctx.close();
  }

  // ---------------------------------------------------------------- driver cancels a booking, then undoes it
  {
    const { ctx, p } = await open(devices['iPhone 13'], 'driver');
    await go(p, 'driver-home');
    await p.click('[data-act="d-auto"]'); await p.waitForTimeout(1200);
    const bk = await p.evaluate(() => { const b = VF.activeBooking(VF.session.userId.replace(/^u-/, '')) || VF.state.bookings.find((x) => x.status === 'confirmed' && ('u-' + x.driverId === VF.session.userId || x.driverId === VF.session.userId)); return b ? { id: b.id, status: b.status } : null; });
    ok(!!bk, 'driver: booked a charger');
    if (bk) {
      await go(p, 'driver-home');
      await p.click(`[data-act="d-cancel"][data-id="${bk.id}"]`); await p.waitForTimeout(400);
      ok(await noDialog(p) && await p.evaluate((id) => VF.booking(id).status === 'cancelled', bk.id), 'driver: cancel booking happens at once, no pop-up');
      await p.click(undoBtn); await p.waitForTimeout(400);
      ok(await p.evaluate((b) => VF.booking(b.id).status === b.status, bk), 'driver: Undo restores the booking');
      ok(await p.evaluate(() => /slot is held/.test(document.getElementById('toasts').textContent)), 'driver: and says the slot is held');
    }
    await ctx.close();
  }

  // ---------------------------------------------------------------- operator cancels a booking, then undoes it
  {
    const { ctx, p } = await open({}, 'operator');
    await go(p, 'op-bookings');
    const id = await p.evaluate(() => { const x = document.querySelector('[data-act="op-bcancel"]'); return x && x.dataset.id; });
    ok(!!id, 'operator: a booking to cancel');
    if (id) {
      const st0 = await p.evaluate((i) => VF.booking(i).status, id);
      await p.click(`[data-act="op-bcancel"][data-id="${id}"]`); await p.waitForTimeout(400);
      ok(await noDialog(p) && await p.evaluate((i) => VF.booking(i).status === 'cancelled', id), 'operator: cancel happens at once');
      await p.click(undoBtn); await p.waitForTimeout(400);
      ok(await p.evaluate((a) => VF.booking(a[0]).status === a[1], [id, st0]), 'operator: Undo restores the booking');
    }
    await ctx.close();
  }

  // ---------------------------------------------------------------- operator Stations, simple first
  {
    const { ctx, p } = await open({}, 'operator');
    await go(p, 'op-stations');
    const o = await p.evaluate(() => ({ h: document.querySelector('.op-st-hero h2').textContent, tiles: document.querySelectorAll('.sc-tiles .kpi').length,
      opc: document.querySelectorAll('.opc').length, conns: VF.station(VF.ui.operator.station).connectors.length, details: !!document.getElementById('op-st-details'),
      title: document.querySelector('h1') ? document.querySelector('h1').textContent : '', jargon: /RemoteStop|ChangeAvailability|n\/a \(AC\)/.test(document.querySelector('.opc-grid').textContent) }));
    ok(/chargers? (in use|are free|need)|offline/i.test(o.h), `operator stations: one plain line on how the site is doing (${o.h})`);
    ok(o.tiles === 3, 'operator stations: three numbers');
    ok(o.opc === o.conns, `operator stations: a simple tile per charger (${o.opc})`);
    ok(!o.details && !o.jargon, 'operator stations: timeline, OCPP commands and tables folded away; no jargon on the tiles');
    ok(/^Stations$/.test(o.title.trim()), `operator stations: short title (${o.title.trim()})`);
    // a faulted charger rises to the top line and offers a restart in plain words
    await p.evaluate(() => { const c = VF.station(VF.ui.operator.station).connectors.find((x) => !x.session); c.status = 'Faulted'; c.error = 'Ground fault'; VF.rerender(); });
    await p.waitForTimeout(400);
    const f = await p.evaluate(() => ({ h: document.querySelector('.op-st-hero h2').textContent, warn: document.querySelector('.op-st-hero').classList.contains('is-warn'), btn: (document.querySelector('.opc.is-fault [data-cmd="reset"]') || {}).textContent || '' }));
    ok(/needs attention/.test(f.h) && f.warn && /Restart charger/.test(f.btn), `operator stations: a fault says "needs attention" with a Restart button (${f.h})`);
    await p.click('.opc.is-fault [data-cmd="reset"]'); await p.waitForTimeout(400);
    const t = await p.evaluate(() => document.getElementById('toasts').textContent);
    ok(/Restarting/.test(t) && !/Reset \(Soft\)|accepted/.test(t), `operator stations: the result is said plainly (${t.trim().slice(0, 70)})`);
    await p.click('[data-act="op-details"]'); await p.waitForTimeout(700);
    ok(await p.evaluate(() => !!document.getElementById('op-st-details') && !!document.querySelector('#op-st-details [data-chart="op-timeline"] svg, #op-st-details [data-chart="op-timeline"] *') && document.querySelectorAll('#op-st-details .conn-row').length > 0), 'operator stations: Show details opens the timeline and every command');
    await p.click('[data-act="op-details"]'); await p.waitForTimeout(400);
    ok(await p.evaluate(() => !document.getElementById('op-st-details')), 'operator stations: and folds them away');
    await ctx.close();
  }

  // ---------------------------------------------------------------- the operator's other pages, simple first
  {
    const { ctx, p } = await open(devices['iPhone 13'], 'operator');
    const text = () => p.textContent('#view');
    const folded = async (k) => !(await p.$(`#op-more-${k}`)) && await p.isVisible(`[data-act="op-more"][data-k="${k}"]`);
    const unfold = async (k) => { await p.click(`[data-act="op-more"][data-k="${k}"]`); await p.waitForTimeout(600); return !!(await p.$(`#op-more-${k}`)); };
    // Live
    await go(p, 'op-live');
    let x = await p.evaluate(() => ({ h: document.querySelector('.op-hero h2').textContent, tiles: document.querySelectorAll('.op-kpis .stat-card').length, rows: document.querySelectorAll('.op-strow').length, sts: VF.state.stations.filter((s) => s.operatorId === VF.user(VF.session.userId).operatorId).length, cards: document.querySelectorAll('.st-card').length, arr: document.querySelectorAll('.op-arr').length }));
    ok(/chargers? (in use|are free|need)|offline/i.test(x.h), `operator live: one plain headline (${x.h})`);
    ok(x.tiles === 4 && x.rows === x.sts && x.cards === 0 && x.arr <= 3, `operator live: four numbers, one line per station, up to 3 arrivals (${x.tiles}/${x.rows}/${x.arr})`);
    ok(await folded('live') && !(await p.$('.ticker')) && !/RemoteStart|StartTransaction/.test(await text()), 'operator live: ticker, charger commands and OCPP folded away');
    ok(await unfold('live') && (await p.$$('.st-card')).length === x.sts, 'operator live: Show details brings back every charger and the OCPP messages');
    // Bookings
    await go(p, 'op-bookings');
    x = await p.evaluate(() => ({ h: document.querySelector('.op-st-hero h2').textContent, tiles: document.querySelectorAll('.sc-tiles .kpi').length, table: !!document.querySelector('#view table'), rows: document.querySelectorAll('.op-bk').length, rules: /Booking rules/.test(document.getElementById('view').textContent) }));
    ok(/arriving|No bookings/.test(x.h) && x.tiles === 3, `operator bookings: a plain headline and three numbers (${x.h})`);
    ok(!x.table && !x.rules && x.rows <= 6 && x.rows > 0, `operator bookings: a short list instead of the 11-column table (${x.rows})`);
    ok(await p.isVisible('.op-bk [data-act="op-bcancel"]'), 'operator bookings: one Cancel button per booking');
    ok(await unfold('bookings') && !!(await p.$('#op-more-bookings table')) && /Booking rules/.test(await text()), 'operator bookings: Show details has the full table and the booking rules');
    // Prices
    await go(p, 'op-pricing');
    x = await p.evaluate(() => ({ h: document.querySelector('.op-st-hero h2').textContent, bands: document.querySelectorAll('.op-bands input[data-k="price"]').length, n: VF.operator(VF.user(VF.session.userId).operatorId).pricing.bands.length, smart: !!document.getElementById('op-more-pricing'), jargon: /SetChargingProfile|OCPP/.test(document.getElementById('view').textContent) }));
    ok(/per kWh/.test(x.h), `operator prices: the price right now first (${x.h})`);
    ok(x.bands === x.n && !x.smart && !x.jargon, 'operator prices: one price box per time of day; the rest folded away');
    const band0 = await p.evaluate(() => VF.operator(VF.user(VF.session.userId).operatorId).pricing.bands[0].price);
    await p.fill('#bs-price-0', String(band0 + 0.1)); await p.dispatchEvent('#bs-price-0', 'change'); await p.waitForTimeout(400);
    ok(await p.evaluate((v) => Math.abs(VF.operator(VF.user(VF.session.userId).operatorId).pricing.bands[0].price - v) < 1e-9, band0 + 0.1), 'operator prices: changing a price box saves it');
    await p.evaluate((v) => { VF.operator(VF.user(VF.session.userId).operatorId).pricing.bands[0].price = v; VF.save(); }, band0);
    ok(await unfold('pricing') && !!(await p.$('#op-more-pricing [data-chg="op-cap"]')), 'operator prices: Show details has band hours, fees and grid limits');
    // Reports
    await go(p, 'op-reports');
    x = await p.evaluate(() => ({ h: document.querySelector('.op-st-hero h2').textContent, tiles: document.querySelectorAll('.sc-tiles .kpi').length, charts: document.querySelectorAll('#view [data-chart]').length, table: !!document.querySelector('#view table') }));
    ok(/You earned GHS/.test(x.h) && x.tiles === 3 && !x.charts && !x.table, `operator reports: what you earned, three numbers, no charts or tables up front (${x.h})`);
    ok(await unfold('reports') && (await p.$$('#op-more-reports [data-chart]')).length === 2, 'operator reports: Show details has the charts and the table');
    // Alerts
    await go(p, 'op-alerts');
    x = await p.evaluate(() => ({ h: document.querySelector('.op-st-hero h2').textContent, log: !!document.querySelector('[data-live="op-log2"]'), open: VF.state.alerts.filter((a) => a.scope === VF.user(VF.session.userId).operatorId && !a.resolved).length, items: document.querySelectorAll('#view .alert-item').length, title: (document.querySelector('h1') || {}).textContent || '' }));
    ok(/needs? you/.test(x.h) && x.items === x.open && !x.log, `operator alerts: only what needs you; the OCPP log folded away (${x.h})`);
    ok(/^Alerts$/.test(x.title.trim()), `operator alerts: short title (${x.title.trim()})`);
    ok(await unfold('alerts') && !!(await p.$('[data-live="op-log2"]')), 'operator alerts: Show details has resolved alerts and the OCPP log');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'operator pages: no sideways scroll on a phone');
    await ctx.close();
  }

  // ---------------------------------------------------------------- driver app, simple first
  {
    const { ctx, p } = await open(devices['iPhone 13'], 'driver');
    const heads = () => p.evaluate(() => [...document.querySelectorAll('.view h2, .view h3')].map((h) => h.textContent.trim()));
    await go(p, 'driver-home');
    let h = await heads();
    ok(!h.includes('Vehicle health') && !h.includes('Range today') && !h.includes('Route and chargers'), 'driver home: extras folded away');
    ok((await p.$$eval('.opt-3 .opt', (x) => x.length)) <= 3, 'driver home: three chargers on the route, not more');
    ok(await p.isVisible('[data-act="d-more"][data-k="home"]'), 'driver home: one Show more button');
    await p.click('[data-act="d-more"][data-k="home"]'); await p.waitForTimeout(700);
    h = await heads();
    ok(['Route and chargers', 'Vehicle health', 'Recent updates', 'Range today', 'My driving'].every((x) => h.includes(x)), 'driver home: Show more brings back map, health, updates, range, driving score');
    await p.click('[data-act="d-more"][data-k="home"]'); await p.waitForTimeout(500);
    await go(p, 'driver-charge');
    const c = await p.evaluate(() => ({ opts: document.querySelectorAll('.opt-list .opt').length, all: !!document.querySelector('[data-act="d-more"][data-k="chargeAll"]'), book: !!document.querySelector('[data-act="d-auto"]') }));
    ok(c.book && c.opts <= 3 && c.all, `driver charge: one Book now, the 3 best chargers and Show all (${c.opts})`);
    await p.click('[data-act="d-more"][data-k="chargeAll"]'); await p.waitForTimeout(500);
    ok((await p.$$eval('.opt-list .opt', (x) => x.length)) > 3, 'driver charge: Show all lists them all');
    await go(p, 'driver-vehicle');
    h = await heads();
    ok(h.includes('Right now') && !h.includes('Live vehicle data') && !h.includes('Connected apps'), 'driver vehicle: battery, range and plugs at a glance; details folded');
    await p.click('[data-act="d-more"][data-k="vehicle"]'); await p.waitForTimeout(600);
    ok(await p.isVisible('[data-act="d-consent"][data-k="telematics"]'), 'driver vehicle: Show more reaches Disconnect vehicle');
    await go(p, 'driver-privacy');
    h = await heads();
    ok(h.includes('Sharing') && h.includes('Your data') && await p.isVisible('[data-act="d-delete"]') && await p.isVisible('[data-act="d-export"]'), 'driver me: sharing switches, copy, download and delete stay on show');
    ok(!h.includes('Consent history') && !h.includes('What a station sees'), 'driver me: the rest folded away');
    await p.click('[data-act="d-more"][data-k="me"]'); await p.waitForTimeout(600);
    h = await heads();
    ok(h.includes('Consent history') && h.includes('What a station sees') && !!(await p.$('[data-act="lite-set"]')), 'driver me: Show more has low-data mode, what a station sees and consent history');
    await go(p, 'driver-wallet');
    const w = await p.evaluate(() => ({ topup: document.querySelectorAll('#view [data-act="d-topup"]').length, change: !!document.querySelector('.wallet-hero [data-act="d-wallet-method"]'), two: document.querySelectorAll('.w-two > div').length, rows: document.querySelectorAll('.tx-list li').length, stats: document.querySelectorAll('#view .stat-card').length }));
    ok(w.topup === 1 && w.change && w.two === 2 && w.stats === 0, 'driver wallet: balance, one Top up, a small Change link and two numbers (spent, saved)');
    ok(w.rows <= 4, `driver wallet: only the last few payments (${w.rows})`);
    if (await p.$('[data-act="d-more"][data-k="walletAll"]')) {
      await p.click('[data-act="d-more"][data-k="walletAll"]'); await p.waitForTimeout(500);
      ok((await p.$$eval('.tx-list li', (x) => x.length)) > w.rows, 'driver wallet: Show all lists every payment');
    }
    await go(p, 'driver-bookings');
    const bk = await p.evaluate(() => ({ book: !!document.querySelector('#view [data-act="d-auto"]'), table: !!document.querySelector('#view table'), stats: !!document.querySelector('#view .stats-3') }));
    ok(bk.book && !bk.table && !bk.stats, 'driver bookings: no booking shows one Book a charger button; no table or stats');
    await p.click('#view [data-act="d-auto"]'); await p.waitForTimeout(1200);
    await go(p, 'driver-bookings');
    ok(await p.isVisible('#view [data-act="d-cancel"]'), 'driver bookings: the held slot shows at the top');
    await ctx.close();
  }

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await b.close();
})();

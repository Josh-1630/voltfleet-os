// Phones feel like a native app: swipe between tabs (pages slide in from that side), each tab keeps its scroll
// position, tapping the tab you're on goes back to the top, More is a bottom sheet you can drag away, and the
// Ask button steps aside while scrolling down. Maps, sliders and sideways-scrolling strips keep their own swipes.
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
  const swipe = async (p, x0, x1, y = 520, y1 = y + 5) => {
    const c = await p.context().newCDPSession(p);
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let k = 1; k <= 6; k++) await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * k / 6, y: y + (y1 - y) * k / 6 }] });
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await p.waitForTimeout(700);
  };
  const hash = (p) => p.evaluate(() => location.hash.slice(1));

  // ---------------------------------------------------------------- driver: swipe through the tabs
  let { ctx, p } = await open(devices['iPhone 13'], 'driver');
  ok((await hash(p)) === 'driver-home', 'driver starts on Home');
  const c0 = await p.context().newCDPSession(p);
  await c0.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 520 }] });
  for (let k = 1; k <= 6; k++) await c0.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 300 - 220 * k / 6, y: 524 }] });
  await c0.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(120);
  const mid = await p.evaluate(() => [location.hash.slice(1), document.getElementById('view').getAttribute('data-dir'), VF.ux.swipeWhy, (() => { const el = document.elementFromPoint(300, 520); return el ? el.tagName + '.' + String(el.className.baseVal != null ? el.className.baseVal : el.className).slice(0, 40) : '-'; })(), !!document.querySelector('.drawer-open'), (() => { const d = document.getElementById('dialog'); return !!(d && !d.hidden); })()]);
  ok(mid[0] === 'driver-charge' && mid[1] === 'next', `swipe left opens the next tab and slides in from the right (${mid.join(' ')})`);
  await p.waitForTimeout(600);
  ok(await p.evaluate(() => document.querySelector('#tabbar a[href="#driver-charge"]').getAttribute('aria-current') === 'page'), 'the tab bar follows the swipe');
  await swipe(p, 80, 300);
  ok((await hash(p)) === 'driver-home', 'swipe right goes back');
  await swipe(p, 80, 300);
  ok((await hash(p)) === 'driver-home', 'no tab before the first: swipe right on Home stays');
  await swipe(p, 300, 230);
  ok((await hash(p)) === 'driver-home', 'a short drag does not change tab');
  await swipe(p, 300, 120, 400, 700);
  ok((await hash(p)) === 'driver-home', 'a mostly-up-and-down drag (scrolling) does not change tab');
  await swipe(p, 8, 300);
  ok((await hash(p)) === 'driver-home', 'drags from the very edge are left to the browser’s back gesture');
  // maps keep their own swipe
  await p.evaluate(() => { location.hash = 'driver-charge'; }); await p.waitForTimeout(900);
  const mapBox = await p.evaluate(() => { const m = document.querySelector('.map-wrap, .lmap'); if (!m) return null; m.scrollIntoView({ block: 'center' }); const r = m.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  if (mapBox) { await p.waitForTimeout(300); await swipe(p, mapBox.x + 100, mapBox.x - 100, mapBox.y, mapBox.y); ok((await hash(p)) === 'driver-charge', 'swiping on a map moves the map, not the tab'); }
  // scroll memory and back to top
  await p.evaluate(() => { location.hash = 'driver-home'; }); await p.waitForTimeout(900);
  await p.evaluate(() => window.scrollTo(0, 500)); await p.waitForTimeout(300);
  await p.click('#tabbar a[href="#driver-wallet"]'); await p.waitForTimeout(800);
  ok((await p.evaluate(() => window.scrollY)) === 0, 'a new tab opens at the top');
  await p.click('#tabbar a[href="#driver-home"]'); await p.waitForTimeout(900);
  const back = await p.evaluate(() => window.scrollY);
  ok(Math.abs(back - 500) < 40, `going back to a tab puts you where you were (${back})`);
  await p.click('#tabbar a[href="#driver-home"]');
  // Smooth scrolling can run long on a busy machine: wait for it to settle rather than a fixed second.
  await p.waitForFunction(() => window.scrollY < 5, null, { timeout: 4000 }).catch(() => {});
  ok((await p.evaluate(() => window.scrollY)) < 5, 'tapping the tab you are on scrolls to the top');
  // Ask button steps aside while scrolling down, comes back when you stop
  await p.evaluate(() => window.scrollTo(0, 200)); await p.waitForTimeout(150); await p.evaluate(() => window.scrollTo(0, 700)); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.body.classList.contains('scroll-down')), 'Ask button tucks away while scrolling down');
  await p.waitForTimeout(1500);
  ok(await p.evaluate(() => !document.body.classList.contains('scroll-down')), 'and comes back when scrolling stops');
  await ctx.close();

  // ---------------------------------------------------------------- manager: More as a bottom sheet
  ({ ctx, p } = await open(devices['iPhone 13'], 'manager'));
  await p.evaluate(() => document.querySelectorAll('.tips, .install-banner').forEach((x) => x.remove()));
  await p.click('#tabbar [data-act="sb-open"]'); await p.waitForTimeout(600);
  const sheet = await p.evaluate(() => { const s = document.getElementById('sidebar').getBoundingClientRect(); const l = document.querySelector('#nav-links .nav-link').getBoundingClientRect(); return { bottom: Math.round(s.bottom), vh: innerHeight, top: Math.round(s.top), w: Math.round(s.width), cols: getComputedStyle(document.getElementById('nav-links')).gridTemplateColumns.split(' ').length, tileH: Math.round(l.height) }; });
  ok(sheet.bottom >= sheet.vh - 1 && sheet.top > 40 && sheet.w >= 380, `More opens as a sheet from the bottom (top ${sheet.top}px)`);
  ok(sheet.cols === 3 && sheet.tileH >= 70, `pages as big tiles, 3 to a row (${sheet.tileH}px)`);
  await swipe(p, 200, 200, sheet.top + 12, sheet.top + 240);
  ok(await p.evaluate(() => !document.getElementById('console').classList.contains('drawer-open')), 'dragging the sheet down closes it');
  await p.click('#tabbar [data-act="sb-open"]'); await p.waitForTimeout(600);
  await p.click('#nav-links a[href="#m-smart"]'); await p.waitForTimeout(900);
  ok((await hash(p)) === 'm-smart' && await p.evaluate(() => !document.getElementById('console').classList.contains('drawer-open')), 'a tile opens its page and the sheet closes');
  await ctx.close();

  // ---------------------------------------------------------------- computers: none of this
  ({ ctx, p } = await open({ viewport: { width: 1366, height: 900 } }, 'manager'));
  ok(await p.evaluate(() => { const s = document.getElementById('sidebar').getBoundingClientRect(); return s.left === 0 && s.height > 800 && s.width < 320; }), 'computer: the sidebar stays a sidebar');
  await ctx.close();

  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await b.close();
})();

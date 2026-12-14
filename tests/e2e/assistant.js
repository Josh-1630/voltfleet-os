// VoltFleet assistant (js/assistant.js): one chat for every role, answers rendered safely, no personal data or
// secrets in what is sent, built-in help when the server is off, conversation forgotten at sign-out.
const { ROOT, FIX, OUT } = require('../lib.cjs');
const { chromium } = require('playwright');
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  let mode = 'ai'; const bodies = [];
  await p.route(/supabase\.co|cartocdn|osrm|wikipedia|wikimedia|open-meteo|fonts\.g/, (r) => r.abort());
  await p.route(/functions\/v1\/assistant/, async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204 });
    const body = JSON.parse(r.request().postData() || '{}'); bodies.push(body);
    if (mode === 'off') return r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'The assistant isn’t switched on yet.' }) });
    const first = (body.pages && body.pages[1]) || { id: 'x', title: 'x' };
    const reply = `Here you go. Open [${first.title}](#${first.id}).\n- **Bold** point\n- <img src=x onerror="window.__xss=1"> and [evil](javascript:alert(1)) and [nowhere](#not-a-page)`;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reply, role: body.role }) });
  });
  await p.goto('http://localhost:8080/?demo'); await p.waitForTimeout(500);
  ok(await p.evaluate(() => document.getElementById('ai-fab') == null || document.getElementById('ai-fab').hidden), 'no assistant on the sign-in screen');
  const as = async (role) => { await p.evaluate(() => { try { VF.signOut(); } catch (e) {} }); await p.waitForTimeout(500); await p.click(`[data-role="${role}"]`); await p.click('.demo-acct:not([disabled])'); await p.waitForTimeout(1500); };
  // Personal data and secrets that must never be sent
  const secrets = async () => p.evaluate(() => {
    const s = VF.state; const out = [];
    for (const u of s.users || []) { if (u.name) out.push(u.name); if (u.phone) out.push(u.phone); if (u.email) out.push(u.email); }
    for (const d of s.drivers || []) { if (d.name) out.push(d.name); if (d.phone) out.push(d.phone); }
    for (const v of s.vehicles || []) { if (v.plate) out.push(v.plate); if (v.vin) out.push(v.vin); }
    if (s.fleet) { for (const d of s.fleet.drivers) { if (d.name) out.push(d.name); if (d.phone) out.push(d.phone); if (d.license) out.push(d.license); } for (const v of s.fleet.vehicles) { if (v.plate) out.push(v.plate); if (v.vin) out.push(v.vin); } }
    if (s.connect) for (const a of s.connect.apps) { for (const k of ['clientSecret', 'secret', 'clientId', 'redirect', 'webhookSecret']) if (a[k]) out.push(String(a[k])); }
    return [...new Set(out.filter((x) => String(x).length >= 5))];
  });
  for (const role of ['manager', 'driver', 'operator', 'developer', 'admin']) {
    await as(role);
    const fab = await p.$('#ai-fab'); ok(fab && !(await fab.evaluate((x) => x.hidden)), `${role}: the “Ask” button is shown`);
    await p.click('#ai-fab'); await p.waitForTimeout(300);
    const chips = await p.$$eval('.ai-suggest .chip', (xs) => xs.map((x) => x.textContent));
    ok(chips.length === 3, `${role}: three suggested questions (${chips[0]})`);
    bodies.length = 0; await p.click('.ai-suggest .chip'); await p.waitForTimeout(700);
    const sent = bodies[0] || {};
    ok(sent.role === role && sent.messages && sent.messages.at(-1).text === chips[0] && Array.isArray(sent.pages) && sent.pages.length > 2, `${role}: question sent with role, page list and page data`);
    const all = await secrets(); const leaked = all.filter((x) => JSON.stringify(sent).includes(x));
    ok(all.length >= 20, `${role}: checked against ${all.length} known names, phones, plates and keys`);
    ok(leaked.length === 0, `${role}: no names, phones, plates, VINs, keys or secrets in what is sent` + (leaked.length ? ': ' + leaked.slice(0, 3).join(', ') : ''));
    const html = await p.$eval('#ai-body', (x) => x.innerHTML);
    ok(/<strong>Bold<\/strong>/.test(html) && /<li>/.test(html), `${role}: answer formatted (bold, list)`);
    ok(!(await p.evaluate(() => window.__xss)) && !/<img/i.test(html) && !/javascript:/i.test(await p.$$eval('#ai-body a', (as) => as.map((a) => a.getAttribute('href')).join(' '))) && !/href="#not-a-page"/.test(html), `${role}: HTML in answers shown as text; only links to real app pages`);
    const target = sent.pages[1].id; await p.click(`#ai-body a[href="#${target}"]`); await p.waitForTimeout(600);
    ok((await p.evaluate(() => location.hash.slice(1))) === target, `${role}: a link in the answer opens ${target}`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok(await p.evaluate(() => document.getElementById('ai-panel').hidden), `${role}: Escape closes the assistant`);
  }
  // Follow-up questions carry the conversation; history is not sent beyond the limit
  await p.click('#ai-fab'); await p.waitForTimeout(200);
  bodies.length = 0; await p.fill('#ai-q', 'And what about tomorrow?'); await p.keyboard.press('Enter'); await p.waitForTimeout(700);
  ok(bodies[0] && bodies[0].messages.length >= 3 && bodies[0].messages.at(-1).text === 'And what about tomorrow?', 'follow-up question sends the conversation so far (' + (bodies[0] && bodies[0].messages.length) + ' messages)');
  // Sign-out forgets the conversation
  await as('manager'); await p.click('#ai-fab'); await p.waitForTimeout(200);
  ok(await p.evaluate(() => VF.assistant.turns.length === 0 && !!document.querySelector('.ai-suggest')), 'signing out forgets the conversation');
  // Built-in help when the server is off
  mode = 'off'; await p.evaluate(() => { VF.assistant.mode = null; }); await p.fill('#ai-q', 'How can I make charging cheaper?'); await p.keyboard.press('Enter'); await p.waitForTimeout(700);
  const off = await p.$eval('#ai-body', (x) => ({ text: x.textContent, links: [...x.querySelectorAll('a')].map((a) => a.getAttribute('href')) }));
  ok(/Built-in answer/.test(off.text) && /kWh/.test(off.text) && /\d/.test(off.text) && off.links.includes('#m-smart'), 'server off: a real answer with the fleet’s own figures, and a link (' + off.links.join(' ') + ')');
  ok(await p.evaluate(() => /built-in answers/.test(document.querySelector('.ai-head p').textContent)), 'the header says these are built-in answers');
  // Every role's suggested questions get a direct answer (not just a page pointer) when the AI is off
  const expect = { manager: [/vehicle/i, /ready|vehicles are/i], driver: [/km|battery/i, /Book now|slot/i, /Top up/], operator: [/connector|No faults/i, /charging/i, /Add a charger/], developer: [/\/v1\/vehicles\/\{id\}\/battery/, /charge\.started/, /revoke/], admin: [/stations are online/, /Reveal/, /audit log/] };
  for (const [role, pats] of Object.entries(expect)) {
    await as(role); await p.evaluate(() => { VF.assistant.mode = 'local'; VF.assistant.localAt = Date.now(); });
    await p.click('#ai-fab'); await p.waitForTimeout(200);
    const qs = await p.$$eval('.ai-suggest .chip', (xs) => xs.map((x) => x.dataset.q));
    const answers = [];
    for (const q of qs) { await p.evaluate((q) => VF.assistant.ask(q), q); await p.waitForTimeout(250); answers.push(await p.evaluate(() => VF.assistant.turns.at(-1).text)); }
    const generic = answers.filter((a) => /only answer common questions/.test(a));
    const missing = pats.filter((re, i) => !answers.some((a) => re.test(a)));
    ok(generic.length === 0 && missing.length === 0, `${role}: built-in answers for all ${qs.length} suggested questions` + (generic.length || missing.length ? ' — ' + answers.map((a) => a.slice(0, 60)).join(' | ') : ''));
    await p.keyboard.press('Escape');
  }
  // Accessibility of the open panel with a conversation, in both themes (axe-core)
  const { AXE } = require('../lib.cjs');
  if (AXE) {
    const axe = require('fs').readFileSync(AXE, 'utf8'); mode = 'ai';
    for (const theme of ['light', 'dark']) {
      await p.evaluate((t) => { VF.theme.set(t); VF.assistant.mode = null; }, theme);
      if (await p.evaluate(() => document.getElementById('ai-panel').hidden)) await p.click('#ai-fab');
      await p.fill('#ai-q', 'Accessibility check'); await p.keyboard.press('Enter'); await p.waitForTimeout(700);
      if (!(await p.evaluate(() => !!window.axe))) await p.evaluate(axe);
      const v = await p.evaluate(async () => (await axe.run(document.getElementById('ai-panel'), { resultTypes: ['violations'] })).violations.map((x) => x.id + ' (' + x.nodes.length + ')'));
      const fv = await p.evaluate(async () => (await axe.run(document.getElementById('ai-fab'), { resultTypes: ['violations'] })).violations.map((x) => x.id));
      ok(v.length === 0 && fv.length === 0, `${theme}: open assistant has no accessibility violations` + (v.length || fv.length ? ': ' + v.concat(fv).join(', ') : ''));
    }
    await p.evaluate(() => VF.theme.set('light'));
  } else ok(false, 'axe-core not found (set AXE_PATH or npm ci in tests/)');
  // Phone: the button sits above the tab bar, the panel fits the screen
  mode = 'ai'; await p.setViewportSize({ width: 390, height: 844 }); await as('driver'); await p.waitForTimeout(300);
  const lay = await p.evaluate(() => { const f = document.getElementById('ai-fab').getBoundingClientRect(); const t = document.querySelector('.tabbar'); const tb = t ? t.getBoundingClientRect() : null; return { fabBottom: f.bottom, tabTop: tb ? tb.top : null, w: innerWidth }; });
  ok(lay.tabTop == null || lay.fabBottom <= lay.tabTop, `phone: the button sits above the tab bar (${Math.round(lay.fabBottom)} ≤ ${lay.tabTop && Math.round(lay.tabTop)})`);
  await p.click('#ai-fab'); await p.waitForTimeout(300);
  const pr = await p.evaluate(() => { const r = document.getElementById('ai-panel').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: innerWidth, h: innerHeight, sw: document.documentElement.scrollWidth }; });
  ok(pr.l >= 0 && pr.r <= pr.w && pr.t >= 0 && pr.b <= pr.h && pr.sw <= pr.w, 'phone: the panel fits the screen with no sideways scrolling');
  await p.screenshot({ path: OUT + '/assistant-phone.png' });
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await b.close();
})();

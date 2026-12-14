/* VoltFleet OS — the VoltFleet assistant: a chat helper in every role's app (fleet manager, driver, charge point
   operator, developer, admin). Questions go to the `assistant` Edge Function, which asks Claude (Anthropic).
   Privacy: the page data sent with a question is built here, per role, from what this person can already see, and
   leaves out names, phone numbers, plates, locations, keys and secrets. The conversation lives only in this tab and is
   cleared at sign-out. Without the server (not switched on, offline) it answers from built-in help that points to the
   right page. */
'use strict';
(function () {
  const { esc, icon } = VF;
  const cloud = window.VOLTFLEET_CLOUD || {};
  const FN = cloud.url ? cloud.url.replace(/\/$/, '') + '/functions/v1/assistant' : '';
  const A = VF.assistant = { open: false, busy: false, turns: [], owner: null, mode: null }; // mode: 'ai' | 'local' | null (unknown)
  const MAX_TURNS = 12;

  // ---------------------------------------------------------------- who is using it
  const user = () => (VF.session && VF.user ? VF.user(VF.session.userId) : null);
  const role = () => { const u = user(); return u && !u.deleted && VF.apps && VF.apps[u.role] ? u.role : null; };
  const ownerKey = () => { const u = user(); return u ? [VF.mode || 'demo', u.id, u.role].join(':') : null; };
  const pages = (r) => ((VF.apps[r] && VF.apps[r].nav) || []).filter((n) => !n.hidden && VF.apps[r].pages[n.id]).map((n) => ({ id: n.id, title: n.title || n.label }));
  const pageTitle = (r, id) => { const n = ((VF.apps[r] && VF.apps[r].nav) || []).find((x) => x.id === id); return n ? n.title || n.label : id; };

  // ---------------------------------------------------------------- page data sent with a question (no personal data)
  const pct = (n) => Math.round(n) + '%';
  const count = (arr, f) => arr.filter(f).length;
  const CONTEXT = {
    manager() {
      const f = VF.state.fleet; if (!f) return '';
      const vs = f.vehicles; const st = (s) => count(vs, (v) => v.status === s);
      const avg = vs.length ? vs.reduce((a, v) => a + v.soc, 0) / vs.length : 0;
      const low = vs.filter((v) => v.soc < 25).sort((a, b) => a.soc - b.soc).slice(0, 8);
      const m = VF.fleetMetrics ? VF.fleetMetrics(30) : null;
      const free = VF.state.stations.filter((s) => s.status === 'online' && s.connectors.some((c) => c.status === 'Available')).length;
      return [
        `Fleet: ${vs.length} vehicles (${st('in_use')} in use, ${st('charging') + st('waiting')} charging, ${st('available')} available, ${st('maintenance')} in maintenance, ${st('offline')} offline). Average battery ${pct(avg)}.`,
        low.length ? `Lowest batteries: ${low.map((v) => `${v.name} (${v.model}) ${pct(v.soc)}, ${v.status.replace('_', ' ')}`).join('; ')}.` : 'No vehicle is below 25%.',
        m ? `Last 30 days: ${Math.round(m.kwh)} kWh used, charging cost ${VF.fmt.money(m.cost, 0)}, ${m.co2.toFixed(1)} t CO2 saved vs diesel.` : '',
        `Public stations with a free connector now: ${free} of ${VF.state.stations.length}.`,
        `Depots: ${f.depots.length}. Drivers: ${f.drivers.length}.`,
      ].filter(Boolean).join('\n');
    },
    driver() {
      const u = user(); const d = u && VF.driver(u.driverId); const v = d && VF.driverVehicle(d.id); if (!v) return 'No vehicle linked.';
      const b = VF.activeBooking(d.id); const trip = v.trip && !v.trip.done ? v.trip : null;
      return [
        `My car: ${v.model}. Battery ${pct(v.soc)}, range about ${Math.round(VF.rangeKm(v))} km, status ${String(v.status).replace('_', ' ')}.`,
        trip ? `On a trip: ${pct((trip.doneKm / Math.max(1, trip.totalKm)) * 100)} done, ${Math.max(0, Math.round(trip.totalKm - trip.doneKm))} km to go.` : 'Not on a trip.',
        b ? `Charging booking: ${b.status}, slot at ${VF.fmtTime(b.start)}.` : 'No active charging booking.',
        d.rescue && d.rescue.status !== 'done' ? `Roadside rescue: ${d.rescue.status}, arriving about ${VF.fmtTime(d.rescue.eta)}.` : '',
        d.consents ? `Vehicle data sharing is ${d.consents.telematics ? 'on' : 'off'}.` : '',
      ].filter(Boolean).join('\n');
    },
    operator() {
      const u = user(); const sts = VF.state.stations.filter((s) => s.operatorId === (u && u.operatorId)); if (!sts.length) return 'No stations.';
      const line = (s) => { const c = (k) => count(s.connectors, (x) => x.status === k); return `${s.name}: ${s.status}, ${s.connectors.length} connectors (${c('Available')} free, ${c('Charging')} charging, ${c('Faulted')} faulted, ${c('Unavailable')} unavailable)`; };
      const ids = new Set(sts.map((s) => s.id)); const soon = VF.now() + 4 * 3600e3;
      const upcoming = count(VF.state.bookings, (b) => ids.has(b.stationId) && b.status === 'confirmed' && b.start <= soon);
      return [`My stations:`, ...sts.map((s) => '- ' + line(s)), `Bookings arriving in the next 4 hours: ${upcoming}.`].join('\n');
    },
    developer() {
      const u = user(); const c = VF.state.connect; if (!c) return '';
      const apps = c.apps.filter((a) => a.orgId === (u && u.orgId));
      return [`My apps: ${apps.length}.`, ...apps.map((a) => `- ${a.name}: ${a.mode} mode, ${a.status}, plan ${a.plan}, ${Object.keys(a.scopes || {}).length} scopes`)].join('\n'); // never keys, secrets or redirect URLs
    },
    admin() {
      const s = VF.state; const conns = s.stations.flatMap((x) => x.connectors); const c = (k) => count(conns, (x) => x.status === k);
      return [`Network: ${count(s.stations, (x) => x.status === 'online')} of ${s.stations.length} stations online, ${s.operators.length} operators.`,
        `Connectors: ${conns.length} (${c('Available')} free, ${c('Charging')} charging, ${c('Faulted')} faulted).`,
        `Open alerts: ${count(s.alerts || [], (a) => !a.resolved)}.`].join('\n'); // no user records
    },
  };
  function context(r) {
    let body = ''; try { body = CONTEXT[r] ? CONTEXT[r]() : ''; } catch (e) { body = ''; }
    const src = VF.mode === 'account' ? 'This organisation’s workspace (demo simulation unless live data is connected).' : 'Public demo with simulated sample data.';
    return `Data source: ${src}\nTime now: ${VF.fmtTime ? VF.fmtTime(VF.now()) : ''}\n${body}`.slice(0, 7500);
  }

  // ---------------------------------------------------------------- built-in help (no server)
  const KEYWORDS = {
    'm-dashboard': 'overview kpi today status summary', 'm-vehicles': 'vehicle car van list battery low status attention', 'm-stations': 'station charger nearby free map directions',
    'm-sessions': 'charging session stop energy cost csv', 'm-trips': 'trip journey route plan dispatch', 'm-fleet': 'depot allocation driver assign utilisation',
    'm-energy': 'energy consumption kwh tariff peak efficiency', 'm-reports': 'report export csv board', 'm-notifications': 'notification alert message',
    'm-settings': 'settings profile theme dark low data organisation', 'm-smart': 'smart charging cheaper cost tariff plan night peak queue', 'm-health': 'maintenance service brake tyre battery health breakdown',
    'm-routes': 'route optimise optimize deliveries jobs import', 'm-v2g': 'v2g grid sell energy', 'm-impact': 'roi savings cost per km esg co2 carbon',
    'm-tower': 'control tower outage grid generator exceptions live', 'm-drivers': 'driver score eco coaching', 'm-electrify': 'electrify diesel petrol replace payback',
    'm-finance': 'finance invoice client battery depreciation reimbursement momo', 'm-alerts': 'sms whatsapp language alerts quiet hours',
    'driver-home': 'battery range home trip arrive reach', 'driver-charge': 'charger book booking route queue plug', 'driver-wallet': 'wallet momo mobile money top up pay receipt balance',
    'driver-bookings': 'booking history code cancel', 'driver-privacy': 'privacy data consent delete download alerts language me', 'driver-vehicle': 'vehicle health tyres temperature',
    'op-live': 'live network now overview', 'op-stations': 'station connector command reset unlock stop timeline', 'op-bookings': 'booking arriving held slot',
    'op-pricing': 'price tariff load smart charging grid limit rules', 'op-reports': 'report energy revenue csv', 'op-alerts': 'fault alert ocpp log message', 'op-ocpp': 'real charger connect ocpp key network',
    'dev-overview': 'overview usage', 'dev-apps': 'app key secret client rotate', 'dev-vehicles': 'vehicle test sandbox', 'dev-explorer': 'api explorer endpoint battery try error',
    'dev-compat': 'compatibility vin make supported', 'dev-webhooks': 'webhook event signed charge started completed', 'dev-docs': 'docs pricing plan scope consent',
    'ad-overview': 'overview health network', 'ad-network': 'stations bookings operators', 'ad-vehicles': 'oem make integration compatibility', 'ad-users': 'users roles reveal masked',
    'ad-privacy': 'privacy compliance audit retention consent requests', 'ad-system': 'system clock demo reset settings', 'ad-connect': 'developer platform connect',
  };
  const words = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2);
  // Direct answers to the common questions, computed on this device from the same data the pages show, so the chat
  // still gives a real answer when the AI is off or offline. Returns null when the question isn't one of these.
  const has = (q, ...ws) => ws.some((w) => q.includes(w));
  const km = (n) => Math.round(n) + ' km';
  const DIRECT = {
    manager(q) {
      const f = VF.state.fleet; if (!f) return null; const vs = f.vehicles;
      if (has(q, 'attention', 'problem', 'issue', 'low batter', 'urgent', 'wrong')) {
        const items = vs.filter((v) => v.soc < 20 || ['maintenance', 'offline'].includes(v.status)).sort((a, b) => a.soc - b.soc);
        if (!items.length) return 'Nothing needs attention right now: every vehicle is above 20% and none is offline or in maintenance. [My Vehicles](#m-vehicles)';
        return `**${items.length} vehicle${items.length > 1 ? 's need' : ' needs'} attention:**\n${items.slice(0, 8).map((v) => `- **${v.name}** (${v.model}): ${v.status === 'maintenance' ? 'in maintenance' : v.status === 'offline' ? 'offline' : pct(v.soc) + ' battery, ' + String(v.status).replace('_', ' ')}`).join('\n')}\nSend low vehicles to charge from [My Vehicles](#m-vehicles), or see the live picture in the [Control Tower](#m-tower).`;
      }
      if (has(q, 'cost', 'cheap', 'save', 'saving', 'spend', 'money', 'bill')) {
        const m = VF.fleetMetrics(30); let plan = null; try { plan = VF.intel.plan(); } catch (e) { plan = null; }
        return `In the last 30 days the fleet used **${Math.round(m.kwh).toLocaleString()} kWh** and charging cost **${VF.fmt.money(m.cost, 0)}** (${VF.fmt.money(m.cost / Math.max(1, m.kwh))} per kWh).`
          + (plan && plan.savings > 0 ? `\nSmart charging tonight would cut depot charging cost by about **${Math.round(plan.savingsPct)}%** (${VF.fmt.money(plan.savings, 0)}) by moving energy to cheaper hours. Turn it on in [Smart Charging](#m-smart).` : '\nMoving charging to off-peak hours is the biggest saving: see [Smart Charging](#m-smart).')
          + '\nCosts by day and tariff band are in [Energy Analytics](#m-energy).';
      }
      if (has(q, 'ready', 'tomorrow', 'morning', 'shift')) {
        let plan = null; try { plan = VF.intel.plan(); } catch (e) { plan = null; }
        const full = vs.filter((v) => v.soc >= 80).length; const charging = vs.filter((v) => v.status === 'charging' || v.status === 'waiting').length;
        return `${full} of ${vs.length} vehicles are at 80% or more now, and ${charging} are charging.` + (plan ? `\nWith the smart charging plan, **${plan.ready} of ${plan.total}** depot vehicles will be charged enough for their first job (${plan.proof} would still be ready if the grid fails).` : '') + '\nCheck the plan in [Smart Charging](#m-smart).';
      }
      return null;
    },
    driver(q) {
      const u = user(); const d = u && VF.driver(u.driverId); const v = d && VF.driverVehicle(d.id); if (!v) return null;
      const range = VF.rangeKm(v); const trip = v.trip && !v.trip.done ? v.trip : null;
      if (has(q, 'make it', 'reach', 'enough', 'battery', 'range', 'arrive', 'how far')) {
        if (!trip) return `Your battery is at **${pct(v.soc)}**: about **${km(range)}** of range. You’re not on a trip now. Choose a destination on [Home](#driver-home) to check it.`;
        const left = Math.max(0, trip.totalKm - trip.doneKm); const spare = range - left;
        if (spare >= 15) return `**Yes.** You have about ${km(range)} of range and ${km(left)} to go, so you’ll arrive with about ${km(spare)} to spare.`;
        if (spare >= 0) return `**Only just.** You have about ${km(range)} of range for ${km(left)} to go. Charge on the way to be safe: [Charge](#driver-charge).`;
        return `**No.** You have about ${km(range)} of range but ${km(left)} to go. Book a charger on your route now: [Charge](#driver-charge).` + (v.soc < 10 ? ' If you’re stuck, use roadside rescue on [Home](#driver-home).' : '');
      }
      if (has(q, 'book', 'charger', 'charge', 'plug', 'station')) {
        const b = VF.activeBooking(d.id);
        if (b) return `You already have a charging slot at **${VF.fmtTime(b.start)}** (code ${b.code}). Details are in [Bookings](#driver-bookings).`;
        return 'Open [Charge](#driver-charge) and tap **Book now** (“Book the best charger on my route”). It checks every charger that fits your car along the route and holds a slot for when you arrive, so you don’t queue.';
      }
      if (has(q, 'top up', 'topup', 'momo', 'mobile money', 'wallet', 'pay', 'balance')) return 'Open [Wallet](#driver-wallet) and tap **Top up**. Choose the amount and confirm on your phone with MTN MoMo, Telecel Cash or AT Money. Bookings and charging are then paid from the wallet, and receipts appear under Activity.';
      return null;
    },
    operator(q) {
      const u = user(); const sts = VF.state.stations.filter((s) => s.operatorId === (u && u.operatorId)); if (!sts.length) return null;
      if (has(q, 'fault', 'broken', 'error', 'problem', 'down')) {
        const bad = []; for (const s of sts) for (const c of s.connectors) if (c.status === 'Faulted' || c.status === 'Unavailable') bad.push(`- **${s.name}**: ${c.label || c.id} (${c.type}) is ${c.status.toLowerCase()}`);
        return bad.length ? `**${bad.length} connector${bad.length > 1 ? 's have' : ' has'} a problem:**\n${bad.slice(0, 10).join('\n')}\nReset or re-enable them remotely in [Stations](#op-stations); the message history is in [Alerts & OCPP](#op-alerts).` : 'No faults right now: every connector is working. Live status is on [Live](#op-live).';
      }
      if (has(q, 'busy', 'utilis', 'utiliz', 'how many', 'load', 'usage')) {
        return `**Right now:**\n${sts.map((s) => { const ch = s.connectors.filter((c) => c.status === 'Charging').length; return `- **${s.name}**: ${ch} of ${s.connectors.length} connectors charging`; }).join('\n')}\nTrends by day are in [Reports](#op-reports).`;
      }
      if (has(q, 'real charger', 'connect', 'ocpp', 'hardware')) return 'Open [Real chargers](#op-ocpp), create a charging network, then **Add a charger**. You get a WebSocket address, the charge point ID and a password (shown once) to enter in the charger’s settings. It works with any OCPP 1.6J charger, and there’s a simulated charger to try it without hardware.';
      return null;
    },
    developer(q) {
      if (has(q, 'battery', 'soc', 'charge level')) return 'Call **GET /v1/vehicles/{id}/battery** with an access token that has the **read_battery** scope (the driver approves it in the consent flow). It returns the battery level and range. Try it in the [API explorer](#dev-explorer).';
      if (has(q, 'webhook', 'event', 'notify')) return 'Available webhooks: **charge.started**, **charge.completed**, **battery.low**, **vehicle.connected** and **vehicle.disconnected**. Deliveries are signed so you can verify them. Set them up in [Webhooks](#dev-webhooks).';
      if (has(q, 'consent', 'permission', 'scope', 'authori')) return 'Drivers choose their car brand, sign in with the carmaker (or pair a plug-in device) and approve each permission your app asks for. Location is always optional. They can revoke access at any time in the driver app; your app is then cut off and told to delete the data within 30 days. Details in [Docs & pricing](#dev-docs).';
      return null;
    },
    admin(q) {
      const s = VF.state;
      if (has(q, 'health', 'network', 'status', 'overview')) { const conns = s.stations.flatMap((x) => x.connectors); const c = (k) => conns.filter((x) => x.status === k).length;
        return `**${s.stations.filter((x) => x.status === 'online').length} of ${s.stations.length}** stations are online. Connectors: ${c('Available')} free, ${c('Charging')} charging, ${c('Faulted')} faulted. Open alerts: ${(s.alerts || []).filter((a) => !a.resolved).length}. See the [Overview](#ad-overview).`; }
      if (has(q, 'mask', 'reveal', 'personal', 'details')) return 'Names, phone numbers and plates are masked in [Users & roles](#ad-users). Tap **Reveal** on a user and give a reason; the reveal is recorded in the audit log.';
      if (has(q, 'audit', 'log')) return 'The audit log is on [Privacy & compliance](#ad-privacy), with consent records, data requests and retention settings.';
      return null;
    },
  };
  function localAnswer(r, q) {
    let direct = null; try { direct = DIRECT[r] ? DIRECT[r](String(q).toLowerCase()) : null; } catch (e) { direct = null; }
    if (direct) return direct;
    const qs = new Set(words(q));
    const scored = pages(r).map((p) => { const ws = words(p.title + ' ' + (KEYWORDS[p.id] || '')); let s = 0; for (const w of ws) if (qs.has(w) || [...qs].some((x) => x.length > 3 && (w.startsWith(x) || x.startsWith(w)))) s++; return { p, s }; })
      .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 3);
    if (!scored.length) return `I can only answer common questions until the AI assistant is switched on. These pages cover most things:\n${pages(r).slice(0, 4).map((p) => `- [${p.title}](#${p.id})`).join('\n')}`;
    return `I can only answer common questions until the AI assistant is switched on. Here’s where to find that:\n${scored.map((x) => `- [${x.p.title}](#${x.p.id})`).join('\n')}`;
  }

  // ---------------------------------------------------------------- server
  async function post(body) {
    if (!FN) throw Object.assign(new Error('offline'), { local: true });
    const bearer = VF.mode === 'account' && VF.auth && VF.auth.bearer ? VF.auth.bearer() : null;
    let r;
    try { r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cloud.key ? { apikey: cloud.key } : {}), ...(bearer ? { Authorization: bearer } : {}) }, body: JSON.stringify(body) }); }
    catch (e) { throw Object.assign(new Error('offline'), { local: true }); }
    let j = null; try { j = await r.json(); } catch (e) { /* not JSON */ }
    if (r.status === 503 || r.status === 404) throw Object.assign(new Error((j && j.error) || 'not switched on'), { local: true });
    if (!r.ok) throw new Error((j && j.error) || `The assistant couldn’t answer (${r.status}).`);
    return j;
  }

  // ---------------------------------------------------------------- rendering (escaped; only in-app links)
  function format(text, r) {
    const ids = new Set(pages(r).map((p) => p.id).concat(Object.keys((VF.apps[r] && VF.apps[r].pages) || {})));
    const inline = (s) => esc(s)
      .replace(/\[([^\]\n]{1,80})\]\(#([a-z0-9-]{1,40})\)/g, (m, label, id) => (ids.has(id) ? `<a href="#${id}" data-act="ai-go">${label}</a>` : label))
      .replace(/\*\*([^*\n]{1,200})\*\*/g, '<strong>$1</strong>');
    const out = []; let list = null;
    for (const line of String(text).split('\n')) {
      const m = /^\s*[-•*]\s+(.*)$/.exec(line);
      if (m) { if (!list) { list = []; } list.push(`<li>${inline(m[1])}</li>`); continue; }
      if (list) { out.push(`<ul>${list.join('')}</ul>`); list = null; }
      if (line.trim()) out.push(`<p>${inline(line)}</p>`);
    }
    if (list) out.push(`<ul>${list.join('')}</ul>`);
    return out.join('');
  }
  const SUGGEST = {
    manager: ['Which vehicles need attention right now?', 'How can I cut our charging costs?', 'Is the fleet ready for tomorrow?'],
    driver: ['Will I make it with my battery?', 'How do I book a charger on my route?', 'How do I top up with Mobile Money?'],
    operator: ['Which connectors have faults?', 'How busy are my stations?', 'How do I connect a real charger?'],
    developer: ['How do I read a vehicle’s battery level?', 'Which webhooks can I use?', 'How does driver consent work?'],
    admin: ['How healthy is the network?', 'How do I see a user’s masked details?', 'Where is the audit log?'],
  };
  const ROLE_NAME = { manager: 'Fleet manager', driver: 'Driver', operator: 'Charge point operator', developer: 'Developer', admin: 'VoltFleet admin' };

  function shell() {
    let fab = document.getElementById('ai-fab'); let panel = document.getElementById('ai-panel');
    if (!fab) {
      fab = document.createElement('button'); fab.id = 'ai-fab'; fab.type = 'button'; fab.className = 'ai-fab'; fab.dataset.act = 'ai-toggle';
      fab.setAttribute('aria-label', 'Ask the VoltFleet assistant'); fab.setAttribute('aria-expanded', 'false'); fab.setAttribute('aria-controls', 'ai-panel');
      fab.innerHTML = `${icon('sparkles')}<span>Ask</span>`; fab.hidden = true; document.body.appendChild(fab);
      panel = document.createElement('section'); panel.id = 'ai-panel'; panel.className = 'ai-panel'; panel.hidden = true;
      panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'VoltFleet assistant'); document.body.appendChild(panel);
    }
    return { fab, panel };
  }
  function render() {
    const { panel } = shell(); const r = role(); if (!r) return;
    const msgs = A.turns.map((t) => `<div class="ai-msg ${t.role === 'user' ? 'me' : 'bot'}${t.error ? ' err' : ''}">${t.role === 'user' ? `<p>${esc(t.text)}</p>` : format(t.text, r)}${t.local ? '<span class="ai-tag">Built-in answer</span>' : ''}</div>`).join('');
    const driving = r === 'driver' && (() => { try { const u = user(); const v = VF.driverVehicle(VF.driver(u.driverId).id); return v && (v.status === 'in_use' || v.status === 'driving' || (v.trip && !v.trip.done && v.speed > 0)); } catch (e) { return false; } })();
    panel.innerHTML = `<div class="ai-head"><span class="ai-badge">${icon('sparkles')}</span><div class="grow"><h2>VoltFleet assistant</h2><p>${esc(ROLE_NAME[r])}${A.mode === 'local' ? ' · built-in answers' : ''}</p></div>
        ${A.turns.length ? `<button type="button" class="icon-btn" data-act="ai-clear" aria-label="Start a new conversation">${icon('rotate-ccw')}</button>` : ''}
        <button type="button" class="icon-btn" data-act="ai-toggle" aria-label="Close the assistant">${icon('x')}</button></div>
      <div class="ai-body" id="ai-body" aria-live="polite">
        ${driving ? `<p class="ai-note warn">${icon('triangle-alert')}<span>Driving? Stop safely before reading or typing.</span></p>` : ''}
        ${A.turns.length ? msgs : `<div class="ai-hello"><p>Hi! Ask me about ${r === 'driver' ? 'your battery, charging, bookings or wallet' : r === 'operator' ? 'your stations, faults, bookings and prices' : r === 'developer' ? 'the Connect API, keys, webhooks and consent' : r === 'admin' ? 'the network, integrations, users and compliance' : 'your fleet, charging costs, routes and reports'}, or how to do something in VoltFleet.</p>
          <div class="ai-suggest">${SUGGEST[r].map((s) => `<button type="button" class="chip" data-act="ai-suggest" data-q="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>`}
        ${A.busy ? '<div class="ai-msg bot ai-typing" aria-label="Thinking"><i></i><i></i><i></i></div>' : ''}
      </div>
      <form class="ai-form" id="ai-form"><label class="sr-only" for="ai-q">Your question</label>
        <textarea id="ai-q" class="input" rows="1" maxlength="1000" placeholder="Ask a question…" ${A.busy ? 'disabled' : ''}></textarea>
        <button type="submit" class="btn primary icon-only" aria-label="Send" ${A.busy ? 'disabled' : ''}>${icon('send')}</button></form>
      <p class="ai-foot">Answers come from an AI model (Claude, by Anthropic) and can be wrong. Don’t share personal details. Chats aren’t saved.</p>`;
    const body = panel.querySelector('#ai-body'); body.scrollTop = body.scrollHeight;
  }
  function sync() {
    const { fab, panel } = shell(); const r = role(); const key = ownerKey();
    if (key !== A.owner) { A.owner = key; A.turns = []; A.busy = false; if (A.open) setOpen(false); } // new person or sign-out: forget the conversation
    fab.hidden = !r; fab.classList.toggle('driver', r === 'driver');
    if (!r && !panel.hidden) setOpen(false);
  }
  function setOpen(on) {
    const { fab, panel } = shell(); A.open = !!on && !!role();
    panel.hidden = !A.open; fab.setAttribute('aria-expanded', String(A.open)); fab.classList.toggle('on', A.open);
    if (A.open) { render(); setTimeout(() => { const q = document.getElementById('ai-q'); if (q) q.focus(); }, 0); }
    else if (document.activeElement && panel.contains(document.activeElement)) fab.focus();
  }
  A.ask = async function (question) {
    const r = role(); const q = String(question || '').trim().slice(0, 1000); if (!r || !q || A.busy) return;
    A.turns.push({ role: 'user', text: q }); A.turns = A.turns.slice(-MAX_TURNS); A.busy = true; render();
    let answer; let local = false; let error = false;
    try {
      // After the server was unreachable or not switched on, use built-in help for a minute, then try it again.
      if (A.mode === 'local' && Date.now() - (A.localAt || 0) < 60_000) throw Object.assign(new Error('local'), { local: true });
      const hist = A.turns.filter((t) => !t.local && !t.error).map((t) => ({ role: t.role, text: t.text }));
      const j = await post({ role: r, page: VF.route(), pages: pages(r), context: context(r), messages: hist });
      answer = String((j && j.reply) || ''); A.mode = 'ai';
    } catch (e) {
      if (e.local) { if (A.mode !== 'local') A.localAt = Date.now(); A.mode = 'local'; local = true; answer = localAnswer(r, q); } else { error = true; answer = e.message; }
    }
    if (A.owner !== ownerKey()) return; // signed out meanwhile
    A.busy = false; A.turns.push({ role: 'assistant', text: answer, local, error }); A.turns = A.turns.slice(-MAX_TURNS);
    if (A.open) render();
  };

  Object.assign(VF.ACT, {
    'ai-toggle': () => setOpen(!A.open),
    'ai-clear': () => { A.turns = []; render(); const q = document.getElementById('ai-q'); if (q) q.focus(); },
    'ai-suggest': (el) => A.ask(el.dataset.q),
    // The app's click handler cancels the link's default action, so navigate here. Only in-app ids reach this point.
    'ai-go': (el) => { const id = (el.getAttribute('href') || '').slice(1); if (!/^[a-z0-9-]+$/.test(id)) return; if (window.matchMedia && window.matchMedia('(max-width: 720px)').matches) setOpen(false); location.hash = id; },
  });
  document.addEventListener('submit', (e) => {
    if (!e.target || e.target.id !== 'ai-form') return;
    e.preventDefault(); const q = document.getElementById('ai-q'); const v = q ? q.value : ''; if (q) q.value = ''; A.ask(v);
  });
  document.addEventListener('keydown', (e) => {
    const dlg = document.getElementById('dialog');
    if (e.key === 'Escape' && A.open && (!dlg || dlg.hidden)) { setOpen(false); return; }
    if (e.key === 'Enter' && !e.shiftKey && e.target && e.target.id === 'ai-q') { e.preventDefault(); const f = document.getElementById('ai-form'); if (f) f.requestSubmit(); }
  });
  A.sync = sync;
  setInterval(sync, 700);
  document.addEventListener('DOMContentLoaded', sync);
})();

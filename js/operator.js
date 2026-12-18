/* VoltFleet OS — charge point operator console (CSMS).
   Operators see only their own stations. Drivers appear as per-operator pseudonyms;
   battery % before arrival and live ETA appear only when the driver has agreed to share them. */
'use strict';
(function () {
  const { esc, clamp, sum, fmt, icon, pill } = VF;
  const MIN = VF.MIN, HOUR = VF.HOUR, DAY = VF.DAY;
  const ui = VF.ui.operator = { station: null, bookTab: 'upcoming', logStation: 'all', repDays: 30, seen: null, seenOp: null, more: {} };

  const me = () => VF.user(VF.session.userId);
  const opId = () => me().operatorId;
  const op = () => VF.operator(opId());
  const myStations = () => VF.state.stations.filter((s) => s.operatorId === opId());
  const mine = (stationId) => VF.station(stationId) && VF.station(stationId).operatorId === opId();
  const who = (driverId) => VF.pseudo(driverId, opId());

  function sessionSoc(c) {
    const se = c.session; if (!se) return '—';
    if (!VF.isDC(c.type)) return 'n/a (AC)';
    return Math.round(se.soc) + '%';
  }
  const elapsed = (se) => fmt.dur((VF.now() - se.start) / MIN);
  function bookingEta(b) { return VF.consent(b.driverId, 'shareEta') ? VF.fmtTime(b.eta) : 'Slot only'; }
  function bookingSoc(b) { return VF.consent(b.driverId, 'shareSoc') ? Math.round(Math.max(0, b.arrivalSoc)) + '%' : 'Not shared'; }
  function stationLoad(st) { return sum(st.connectors, (c) => (c.session && c.status === 'Charging' ? c.session.kw : 0)); }
  function upcoming(hours) {
    const now = VF.now();
    return VF.state.bookings.filter((b) => mine(b.stationId) && b.status === 'confirmed' && b.start < now + hours * HOUR).sort((a, b) => a.start - b.start);
  }

  // ---------------------------------------------------------------- connector rows with remote commands
  function actions(c) {
    const b = (act, label, cls) => `<button class="btn small ${cls || ''}" data-act="op-cmd" data-c="${c.id}" data-cmd="${act}">${label}</button>`;
    if (c.status === 'Charging') return b('stop', 'Stop') + b('unlock', 'Unlock', 'ghost');
    if (c.status === 'Faulted') return b('reset', 'Reset', 'primary');
    if (c.status === 'Unavailable' && !c.until) return b('enable', 'Enable');
    if (c.status === 'Available' || c.status === 'Reserved') return b('disable', 'Disable', 'ghost');
    return '';
  }
  function connRow(c) {
    const se = c.session; const nb = VF.nextBooking(c); const res = c.reservedFor && VF.booking(c.reservedFor);
    let detail = '';
    if (se) {
      const bk = se.bookingId && VF.booking(se.bookingId);
      detail = `<div class="small"><strong>${esc(se.model)}</strong> · ${esc(se.driverId ? who(se.driverId) : se.fleet ? `Fleet · ${se.fleet}` : 'Walk-in guest')}${bk ? ` · <span class="mono">${esc(bk.code)}</span>` : ''}</div>
        <div class="small num muted"><span data-live="${c.id}-soc">${sessionSoc(c)}</span> · <span data-live="${c.id}-kw">${fmt.kw(se.kw)}</span>${se.limited ? ' <span class="pill warn plain">limited</span>' : ''} · <span data-live="${c.id}-kwh">${fmt.kwh(se.kwh)}</span> · <span data-live="${c.id}-el">${elapsed(se)}</span></div>`;
    } else if (c.status === 'Faulted') detail = `<div class="small bad-text">${esc(c.error || 'Fault')}</div>`;
    else if (res) detail = `<div class="small">Held for <span class="mono">${esc(res.code)}</span> · ${esc(res.model)} · arrives ${bookingEta(res)}</div>`;
    else if (nb && nb.start - VF.now() < 60 * MIN) detail = `<div class="small"><span class="pill accent plain">Booked</span> <span class="mono">${esc(nb.code)}</span> · ${esc(nb.model)} · slot ${VF.fmtTime(nb.start)}, held from ${VF.fmtTime(nb.start - 15 * MIN)}</div>`;
    else if (nb) detail = `<div class="small muted">Next booking ${VF.fmtTime(nb.start)} · ${esc(nb.model)}</div>`;
    else detail = `<div class="small faint">${c.status === 'Finishing' ? 'Vehicle unplugging' : 'No booking in the next hours'}</div>`;
    return `<div class="conn-row${se && c.status === 'Charging' ? ' is-charging' : ''}"><div class="conn-id"><strong>${esc(c.label)}</strong><span class="faint small">${esc(c.type)} · ${c.kw} kW</span></div><div class="conn-status">${VF.connPill(c)}</div><div class="conn-detail">${detail}</div><div class="conn-act">${actions(c)}</div></div>`;
  }
  // A click on a station card (outside its buttons) opens Stations with that station selected.
  document.addEventListener('click', (e) => { const c = e.target.closest && e.target.closest('[data-op-station]'); if (c && mine(c.dataset.opStation)) ui.station = c.dataset.opStation; }, true);
  function stationCard(st) {
    const load = stationLoad(st);
    const samples = (VF.loadSamples[st.id] || []).map((x) => x.kw);
    return `<section class="panel st-card card-go"${VF.c.goPanel('#op-stations')} data-op-station="${st.id}">
      <div class="st-head"><div><button class="link-btn" data-act="op-open" data-id="${st.id}"><h3>${esc(st.name)}</h3></button><div class="faint small">${esc(VF.PLACES[st.node].name)} · ${st.lb === 'priority' ? 'Bookings first' : 'Equal share'} load balancing</div></div>
        <div class="st-load"><span class="num"><strong data-live="${st.id}-load" data-tween>${fmt.n(load)}</strong> / ${st.capKw} kW</span><span data-live="${st.id}-spark" class="spark-wrap">${VF.sparkline(samples, 120, 30, st.capKw)}</span></div></div>
      <div class="st-meter${load > 0 ? ' on' : ''}" title="Load ${fmt.n(load)} of ${st.capKw} kW"><i data-live="${st.id}-meter" style="width:${Math.min(100, load / st.capKw * 100).toFixed(1)}%"></i></div>
      <div class="conn-list">${st.connectors.map(connRow).join('')}</div>
    </section>`;
  }
  // ---------------------------------------------------------------- live tiles (numbers glide, graphics update in place)
  function kpiData() {
    const sts = myStations(); const conns = sts.flatMap((s) => s.connectors);
    const n = (st) => conns.filter((c) => c.status === st).length;
    const load = sum(sts, stationLoad); const cap = sum(sts, (st) => st.capKw);
    const books = VF.state.bookings.filter((b) => mine(b.stationId) && b.status === 'confirmed');
    const now = VF.now(); const perHour = [0, 1, 2, 3].map((h) => books.filter((b) => b.start >= now + h * HOUR && b.start < now + (h + 1) * HOUR).length);
    const bad = n('Faulted') + n('Unavailable');
    return [
      { href: '#op-stations', icon: 'plug', label: 'Available', value: String(n('Available')), unit: `/ ${conns.length}`, hint: 'connectors free now', viz: { dots: conns.map((c) => (c.status === 'Available' ? 'on' : c.status === 'Charging' ? 'chg' : c.status === 'Faulted' || c.status === 'Unavailable' ? 'bad' : c.status === 'Reserved' ? 'res' : '')) } },
      { href: '#op-stations', icon: 'bolt', label: 'Charging now', value: String(n('Charging')), hint: `${fmt.n(load)} kW of ${fmt.n(cap)} kW`, viz: { ring: conns.length ? n('Charging') / conns.length * 100 : 0, tone: 'mint' } },
      { href: '#op-bookings', icon: 'calendar', label: 'Upcoming bookings', value: String(books.length), hint: `${n('Reserved')} connector${n('Reserved') === 1 ? '' : 's'} held now`, viz: { bars: perHour } },
      { href: '#op-alerts', icon: 'warn', label: 'Need attention', value: String(bad), hint: n('Faulted') ? 'faulted or turned off' : 'all healthy', tone: n('Faulted') ? 'bad' : 'ok', viz: { ring: conns.length ? (conns.length - bad) / conns.length * 100 : 100, tone: bad ? 'warn' : 'teal' } },
    ];
  }
  const dotsHTML = (d) => d.map((c) => `<i class="${c}"></i>`).join('');
  const barsHTML = (b) => { const mx = Math.max(1, ...b); return b.map((x, i) => `<i style="height:${(12 + x / mx * 88).toFixed(0)}%" title="${x} in hour ${i + 1}"><span>${x}</span></i>`).join(''); };
  function vizHTML(z, i) {
    if (z.spark) return VF.c.spark(z.spark, z.tone);
    if (z.ring != null) return VF.c.ring(z.ring, z.tone, `okpi-${i}-ring`);
    if (z.dots) return `<div class="dots-tile wide" data-live="okpi-${i}-dots">${dotsHTML(z.dots)}</div>`;
    if (z.bars) return `<div class="bars-tile" data-live="okpi-${i}-bars">${barsHTML(z.bars)}</div>`;
    return '';
  }
  function kpis() {
    return kpiData().map((k, i) => `<a class="stat-card kpi go ${k.tone === 'bad' ? 'warn' : ''}" href="${k.href}">
      <div class="stat-top"><span class="stat-ic">${icon(k.icon)}</span><span class="stat-name">${esc(k.label)}</span></div>
      <div class="kpi-mid"><div class="stat-num"><span data-live="okpi-${i}" data-tween>${k.value}</span>${k.unit ? `<small>${esc(k.unit)}</small>` : ''}</div><div class="kpi-viz">${vizHTML(k.viz, i)}</div></div>
      <div class="stat-foot"><span class="stat-hint ${k.tone === 'bad' ? 'text-bad' : k.tone === 'ok' ? 'text-ok' : ''}" data-live="okpi-${i}-h">${esc(k.hint)}</span></div></a>`).join('');
  }
  function kpiLive(v) {
    kpiData().forEach((k, i) => {
      v[`okpi-${i}`] = k.value; v[`okpi-${i}-h`] = k.hint; const z = k.viz;
      if (z.ring != null) v[`okpi-${i}-ring`] = { attr: { 'stroke-dasharray': `${Math.max(0, Math.min(100, z.ring)).toFixed(1)} 100` } };
      if (z.dots) v[`okpi-${i}-dots`] = { html: dotsHTML(z.dots) };
      if (z.bars) v[`okpi-${i}-bars`] = { html: barsHTML(z.bars) };
    });
  }
  // Network live hero: energy flowing from the grid to each station, with live load per station.
  function heroNumbers() {
    const sts = myStations(); const t = VF.todayStats(mine);
    return { sts, load: sum(sts, stationLoad), cap: sum(sts, (st) => st.capKw), charging: sum(sts, (st) => st.connectors.filter((c) => c.status === 'Charging').length), kwh: t.kwh, revenue: t.revenue };
  }
  function heroLive() {
    const n = heroNumbers(); const still = VF.motion && VF.motion.reduced();
    const H = 40 + n.sts.length * 44, gx = 90, gy = H / 2, sx = 700;
    const paths = n.sts.map((st, i) => {
      const y = 30 + i * 44; const id = `on-p${i}`; const ch = st.connectors.filter((c) => c.status === 'Charging').length;
      const parts = still || !ch ? '' : Array.from({ length: Math.min(5, ch + 1) }, (_, k) => { const dur = 2.6 - Math.min(1.4, stationLoad(st) / Math.max(1, st.capKw) * 1.4); return `<circle class="fp" r="2.8"><animateMotion dur="${dur.toFixed(2)}s" begin="${(-k * dur / (ch + 1)).toFixed(2)}s" repeatCount="indefinite"><mpath href="#${id}"/></animateMotion></circle>`; }).join('');
      const pct = Math.min(100, stationLoad(st) / Math.max(1, st.capKw) * 100);
      return `<path id="${id}" class="fl-path ${ch ? '' : 'idle'}" d="M${gx + 26},${gy} C${gx + 260},${gy} ${sx - 260},${y} ${sx - 14},${y}"/>${parts}
        <g class="st-node${ch ? ' on' : ''}" transform="translate(${sx},${y})"><circle class="fn-halo" r="16"/><circle class="fn-core" r="11"/><circle class="sn-load" r="11" pathLength="100" stroke-dasharray="${pct.toFixed(1)} 100" data-live="${st.id}-ring" transform="rotate(-90)"/>
          <text x="22" y="-2" class="sn-name">${esc(st.name.length > 26 ? st.name.slice(0, 25) + '…' : st.name)}</text><text x="22" y="12" class="sn-kw"><tspan data-live="${st.id}-hkw">${fmt.n(stationLoad(st))}</tspan> kW · ${ch}/${st.connectors.length} charging</text></g>`;
    }).join('');
    return `<section class="hero-live op-hero beam">
      <div class="hl-grid" aria-hidden="true"></div>
      <div class="hl-head"><div><span class="hl-live"><i></i>Live · ${esc(op().name)}</span><h2>${liveHeadline()}</h2><p>${liveSub()}</p></div>
        <div class="op-util">${VF.c.ring(n.cap ? n.load / n.cap * 100 : 0, 'mint', 'op-util-ring', 'Network load')}<span><b data-live="op-util" data-tween>${Math.round(n.cap ? n.load / n.cap * 100 : 0)}%</b><small>of grid capacity</small></span></div></div>
      <svg class="flow op-flow" viewBox="0 0 1000 ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Energy flowing from the grid to each station">
        <defs><linearGradient id="fl-g" x1="0" x2="1"><stop offset="0" stop-color="#5EEAD4" stop-opacity=".15"/><stop offset=".5" stop-color="#5EEAD4" stop-opacity=".7"/><stop offset="1" stop-color="#A3E635" stop-opacity=".3"/></linearGradient></defs>
        ${paths}
        <g class="fn grid" transform="translate(${gx},${gy})"><circle class="fn-halo" r="34"/><circle class="fn-core" r="26"/><g transform="translate(-11,-11)" class="fn-ic">${icon('bolt').replace('<svg ', '<svg width="22" height="22" ')}</g></g>
      </svg>
      <div class="hl-stats">
        <a href="#op-pricing"><span>Load now</span><b><span data-live="op-hload" data-tween>${fmt.n(n.load)}</span> kW</b><small><span data-live="op-hchg">${n.charging}</span> connectors charging</small></a>
        <a href="#op-reports"><span>Energy today</span><b><span data-live="op-hkwh" data-tween>${fmt.n(n.kwh)}</span> kWh</b><small>across ${n.sts.length} stations</small></a>
        <a href="#op-reports"><span>Revenue today</span><b data-live="op-hrev" data-tween>${fmt.money(n.revenue, 0)}</b><small>incl. live sessions</small></a>
      </div>
    </section>`;
  }
  function liveHeadline() {
    const x = netSummary();
    if (x.off) return `${plural(x.off, 'station is', 'stations are')} offline`;
    if (x.faulted) return `${plural(x.faulted, 'charger needs', 'chargers need')} attention`;
    return x.charging ? `${x.charging} of ${x.conns.length} chargers in use` : `All ${x.conns.length} chargers are free`;
  }
  function liveSub() {
    const x = netSummary();
    return `${x.arriving ? `${plural(x.arriving, 'booking')} arriving in the next 4 hours` : 'No bookings in the next 4 hours'} · ${x.free} free now`;
  }
  function heroValues(v) {
    const n = heroNumbers();
    Object.assign(v, { 'op-hload': fmt.n(n.load), 'op-hchg': String(n.charging), 'op-hkwh': fmt.n(n.kwh), 'op-hrev': fmt.money(n.revenue, 0), 'op-util': Math.round(n.cap ? n.load / n.cap * 100 : 0) + '%', 'op-util-ring': { attr: { 'stroke-dasharray': `${(n.cap ? n.load / n.cap * 100 : 0).toFixed(1)} 100` } } });
    for (const st of n.sts) { const l = stationLoad(st); v[`${st.id}-hkw`] = fmt.n(l); v[`${st.id}-ring`] = { attr: { 'stroke-dasharray': `${Math.min(100, l / Math.max(1, st.capKw) * 100).toFixed(1)} 100` } }; v[`${st.id}-meter`] = { w: Math.min(100, l / Math.max(1, st.capKw) * 100) }; }
  }
  function tickerHTML() {
    const items = [];
    for (const b of upcoming(3).slice(0, 5)) items.push(['teal', 'calendar', `${b.code} · ${b.model} arriving ${bookingEta(b)} · ${VF.station(b.stationId).name.split(' ').slice(0, 2).join(' ')}`]);
    for (const st of myStations()) for (const c of st.connectors) if (c.session && c.status === 'Charging') items.push(['mint', 'bolt', `${st.name.split(' ').slice(0, 2).join(' ')} ${c.label} · ${c.session.model} · ${fmt.kw(c.session.kw)}`]);
    for (const a of VF.state.alerts.filter((x) => x.scope === opId() && !x.resolved).slice(0, 3)) items.push([a.sev === 'critical' ? 'bad' : 'warn', 'warn', a.title]);
    if (!items.length) return '';
    const row = items.slice(0, 14).map(([t, ic, txt]) => `<span class="tk ${t}">${icon(ic)}${esc(txt)}</span>`).join('');
    return `<div class="ticker" aria-label="Live activity"><span class="tk-label"><i></i>Live</span><div class="tk-viewport"><div class="tk-track" style="--dur:${Math.max(30, items.length * 6)}s">${row}<span class="tk-gap"></span>${row}</div></div></div>`;
  }
  function ocppList(filter, n) {
    const rows = VF.state.ocpp.filter((x) => mine(x.stationId) && (!filter || filter === 'all' || x.stationId === filter)).slice(0, n || 14);
    if (!rows.length) return '<div class="empty">No messages yet.</div>';
    return rows.map((x) => `<div class="log-row"><span class="t">${VF.fmtTime(x.t)}</span><span class="dir ${x.dir === '→' ? 'out' : 'in'}">${x.dir === '→' ? 'CSMS →' : '→ CSMS'}</span><span class="msg"><strong>${esc(x.action)}</strong> <span class="mono small">${esc((x.connId || '').replace(/^st-/, ''))}</span> <span class="muted">${esc(x.payload || '')}</span></span></div>`).join('');
  }
  function bookingItem(b) {
    const st = VF.station(b.stationId); const c = VF.connector(b.connectorId);
    return `<li><div><div><span class="mono strong">${esc(b.code)}</span> · ${esc(b.model)}</div><div class="small muted">${esc(st.name)} ${esc(c.label)} · ${esc(who(b.driverId))}</div></div>
      <div class="right"><div class="num strong">${VF.fmtTime(b.start)}</div><div class="small muted">ETA <span data-live="bk-${b.id}">${bookingEta(b)}</span> · ${bookingSoc(b)}</div></div></li>`;
  }


  // ---------------------------------------------------------------- simple first: one plain headline, a few numbers, the rest behind Show more
  function plainHero(eyebrow, headline, sub, warn) {
    return `<section class="card op-st-hero${warn ? ' is-warn' : ''}"><div class="op-st-top"><span class="eyebrow">${eyebrow}</span></div><h2>${headline}</h2>${sub ? `<p>${sub}</p>` : ''}</section>`;
  }
  function opMore(k, hint) {
    const open = !!ui.more[k];
    return `<div class="op-more"><button type="button" class="btn sc-details-btn" data-act="op-more" data-k="${k}" aria-controls="op-more-${k}" aria-expanded="${open}">${icon('sliders')}${open ? 'Hide details' : 'Show details'}</button>${open ? '' : `<span class="faint small">${hint}</span>`}</div>`;
  }
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
  function netSummary() {
    const sts = myStations(); const conns = sts.flatMap((st) => st.connectors);
    const charging = conns.filter((c) => c.session && c.status === 'Charging').length;
    const faulted = conns.filter((c) => c.status === 'Faulted').length;
    const off = sts.filter((st) => st.status !== 'online').length;
    const free = conns.filter((c) => c.status === 'Available').length;
    return { sts, conns, charging, faulted, off, free, arriving: upcoming(4).length };
  }
  function stationRow(st) {
    const cs = st.connectors; const ch = cs.filter((c) => c.session && c.status === 'Charging').length;
    const bad = cs.filter((c) => c.status === 'Faulted').length; const free = cs.filter((c) => c.status === 'Available').length;
    const load = stationLoad(st);
    const tag = st.status !== 'online' ? pill('warn', 'Offline') : bad ? pill('bad', `${bad} need${bad === 1 ? 's' : ''} attention`) : free ? pill('ok', `${free} free`) : pill('charge', 'All in use');
    return `<li class="op-strow card-go"${VF.c.goPanel('#op-stations')} data-op-station="${st.id}"><div class="op-strow-top"><button class="link-btn" data-act="op-open" data-id="${st.id}"><strong>${esc(st.name)}</strong></button>${tag}</div>
      <div class="small muted">${ch} of ${cs.length} chargers in use · <span data-live="${st.id}-load">${fmt.n(load)}</span> of ${st.capKw} kW</div>
      <div class="st-meter${load > 0 ? ' on' : ''}"><i data-live="${st.id}-meter" style="width:${Math.min(100, load / st.capKw * 100).toFixed(1)}%"></i></div></li>`;
  }
  function arrivingItem(b) {
    const st = VF.station(b.stationId); const c = VF.connector(b.connectorId);
    return `<li class="op-arr"><span class="op-arr-t num">${VF.fmtTime(b.start)}</span><div><strong>${esc(b.model)}</strong><span class="small muted">${esc(st.name)} ${esc(c.label)} · <span class="mono">${esc(b.code)}</span></span></div><span class="small muted op-arr-eta">${VF.consent(b.driverId, 'shareEta') ? `Arrives <span data-live="bk-${b.id}">${bookingEta(b)}</span>` : 'Arrival time not shared'}</span></li>`;
  }

  // Live, simple first: a plain headline, four numbers, each station on one line and who is arriving next.
  // The ticker, every charger with its commands and the OCPP messages sit behind "Show details".
  function pageLive() {
    const up = upcoming(4); const open = ui.more.live;
    return `<div class="aurora" aria-hidden="true"><i></i><i></i><i></i></div>
      ${heroLive()}
      <section class="stat-grid kpi-grid op-kpis">${kpis()}</section>
      <div class="grid g-main op-live-main">
        <section class="panel"><div class="panel-head"><div><h2>Your stations</h2><div class="sub">Tap one to see its chargers</div></div></div>
          <ul class="op-strows">${myStations().map(stationRow).join('')}</ul></section>
        <section class="panel card-go"${VF.c.goPanel('#op-bookings')}><div class="panel-head"><div><h2>${VF.c.goTitle('#op-bookings', 'Arriving in the next 4 hours')}</h2><div class="sub">Their chargers are held, so walk-ins can't take them</div></div></div>
          <div class="panel-body">${up.length ? `<ul class="op-arrs">${up.slice(0, 3).map(arrivingItem).join('')}</ul>${up.length > 3 ? `<a class="link-btn op-arr-more" href="#op-bookings">See all ${up.length}</a>` : ''}` : '<div class="empty">No bookings in the next 4 hours.</div>'}</div></section>
      </div>
      ${opMore('live', 'Live activity, every charger with its commands, and the OCPP messages')}
      ${open ? `<div id="op-more-live" class="stack">
        ${tickerHTML()}
        <div class="st-grid">${myStations().map(stationCard).join('')}</div>
        <section class="panel card-go"${VF.c.goPanel('#op-alerts')}><div class="panel-head"><div><h2>${VF.c.goTitle('#op-alerts', 'OCPP messages')}</h2><div class="sub">Live traffic between your chargers and VoltFleet</div></div></div>
          <div class="panel-body log" data-live="op-log">${ocppList('all')}</div></section>
      </div>` : ''}
      <p class="faint small">${icon('lock')} Drivers appear as IDs unique to ${esc(op().name)}. Battery % and arrival time show only when the driver shares them.</p>`;
  }

  // Stations, simple first: one plain line on how the site is doing, three numbers, and a tile per charger with the one
  // action that matters. The timeline, site details, every command and the session table sit behind "Show details".
  const PLAIN = { Available: ['ok', 'Free'], Charging: ['charge', 'Charging'], Preparing: ['charge', 'Plugging in'], Finishing: ['charge', 'Unplugging'], SuspendedEV: ['warn', 'Paused by car'], Reserved: ['accent', 'Held for a booking'], Faulted: ['bad', 'Needs attention'], Unavailable: ['warn', 'Turned off'] };
  function plainPill(c) { const [cls, label] = PLAIN[c.status] || ['', c.status]; return pill(cls, c.status === 'Unavailable' && c.until ? 'Restarting' : label); }
  function mainAction(c) {
    const b = (act, label, cls, ic) => `<button class="btn small ${cls || ''}" data-act="op-cmd" data-c="${c.id}" data-cmd="${act}">${ic ? icon(ic) : ''}${label}</button>`;
    if (c.status === 'Charging') return b('stop', 'Stop charging');
    if (c.status === 'Faulted') return b('reset', 'Restart charger', 'primary', 'refresh-cw');
    if (c.status === 'Unavailable' && !c.until) return b('enable', 'Turn on', 'primary');
    if (c.status === 'Available') return b('disable', 'Turn off');
    return '';
  }
  function connTile(c) {
    const se = c.session; const nb = VF.nextBooking(c); const res = c.reservedFor && VF.booking(c.reservedFor);
    let line;
    if (se) line = `<strong>${esc(se.model)}</strong> · ${VF.isDC(c.type) ? `<span data-live="${c.id}-soc">${sessionSoc(c)}</span> · ` : ''}<span data-live="${c.id}-kw">${fmt.kw(se.kw)}</span><br><span class="muted">About done at ${VF.fmtTime(VF.freeAt(c))}</span>`;
    else if (c.status === 'Faulted') line = `<span class="bad-text">${esc(c.error || 'The charger reported a fault')}</span><br><span class="muted">A restart fixes most faults.</span>`;
    else if (c.status === 'Unavailable') line = c.until ? 'Back in a minute or two' : '<span class="muted">Drivers can’t book or use it until you turn it on.</span>';
    else if (res) line = `For <span class="mono">${esc(res.code)}</span> · ${esc(res.model)}<br><span class="muted">Arriving ${bookingEta(res)}</span>`;
    else if (nb && nb.start - VF.now() < 3 * HOUR) line = `Next booking at <strong>${VF.fmtTime(nb.start)}</strong><br><span class="muted">${esc(nb.model)}</span>`;
    else line = '<span class="muted">No bookings soon. Walk-ins welcome.</span>';
    return `<article class="opc${se && c.status === 'Charging' ? ' is-charging' : ''}${c.status === 'Faulted' ? ' is-fault' : ''}">
      <div class="opc-head"><div><h3>${esc(c.label)}</h3><span class="faint small">${esc(c.type)} · ${c.kw} kW</span></div>${plainPill(c)}</div>
      <p class="opc-line">${line}</p>
      <div class="opc-act">${mainAction(c)}</div></article>`;
  }
  function pageStations() {
    const sts = myStations();
    if (!ui.station || !mine(ui.station)) ui.station = sts[0].id;
    const st = VF.station(ui.station); const now = VF.now();
    const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
    const doneToday = VF.state.sessions.filter((x) => x.stationId === st.id && x.end >= midnight.getTime());
    const cs = st.connectors; const n = cs.length;
    const charging = cs.filter((c) => c.session && c.status === 'Charging').length;
    const faulted = cs.filter((c) => c.status === 'Faulted');
    const free = cs.filter((c) => c.status === 'Available').length;
    const arriving = VF.state.bookings.filter((b) => b.stationId === st.id && b.status === 'confirmed' && b.start < now + 2 * HOUR).length;
    const load = stationLoad(st);
    const headline = st.status !== 'online' ? 'This station is offline'
      : faulted.length ? `${faulted.length} charger${faulted.length === 1 ? ' needs' : 's need'} attention`
        : charging ? `${charging} of ${n} chargers in use` : `All ${n} chargers are free`;
    const sub = [arriving ? `${arriving} booking${arriving === 1 ? '' : 's'} arriving in the next 2 hours` : 'No bookings in the next 2 hours', `${free} free now`, `using <span data-live="${st.id}-load">${fmt.n(load)}</span> of ${st.capKw} kW`];
    const kwh = sum(doneToday, (x) => x.kwh) + sum(cs, (c) => (c.session ? c.session.kwh : 0));
    const rev = sum(doneToday, (x) => x.cost);
    const picker = sts.length > 1 ? `<div class="seg op-st-pick" role="group" aria-label="Station">${sts.map((s) => `<button type="button" data-act="op-open" data-id="${s.id}" aria-pressed="${s.id === st.id}">${esc(s.name)}</button>`).join('')}</div>` : '';
    return `${picker}
      <section class="card op-st-hero${faulted.length || st.status !== 'online' ? ' is-warn' : ''}">
        <div class="op-st-top"><span class="eyebrow">${icon('pin')}${esc(st.name)} · ${esc(VF.PLACES[st.node].name)}</span>${pill(st.status === 'online' ? 'ok' : 'warn', st.status === 'online' ? 'Online' : 'Offline')}</div>
        <h2>${headline}</h2><p>${sub.join(' · ')}</p>
      </section>
      <section class="stat-grid sc-tiles">
        ${VF.kpi('Cars today', fmt.n(doneToday.length + charging), '', `${charging} charging now`)}
        ${VF.kpi('Energy today', fmt.n(kwh), ' kWh', 'delivered to cars')}
        ${VF.kpi('Earned today', fmt.money(rev, 0), '', 'finished sessions', '', '#op-reports')}
      </section>
      <section class="opc-grid" aria-label="Chargers">${cs.map(connTile).join('')}</section>
      <div class="op-more"><button type="button" class="btn sc-details-btn" data-act="op-details" aria-controls="op-st-details" aria-expanded="${!!ui.stDetails}">${icon('sliders')}${ui.stDetails ? 'Hide details' : 'Show details'}</button>
        ${ui.stDetails ? '' : '<span class="faint small">Timeline, site settings, every charger command and the session list</span>'}</div>
      ${ui.stDetails ? stationDetails(st) : ''}`;
  }
  function stationDetails(st) {
    const now = VF.now();
    const recent = VF.state.sessions.filter((x) => x.stationId === st.id).slice(0, 25);
    return `<div id="op-st-details" class="stack">
      <div class="grid g-main">
        <section class="panel"><div class="panel-head"><div><h2>Charger timeline</h2><div class="sub">Past 3 hours and next 5 hours: sessions, live charging and held booking slots</div></div>
          <div class="legend"><span><i style="background:var(--line-strong)"></i>Completed</span><span><i style="background:var(--charge)"></i>Charging (est. end)</span><span><i style="background:var(--accent)"></i>Booked slot</span></div></div>
          <div class="panel-body"><div class="chart-slot" data-chart="op-timeline"></div></div></section>
        <section class="panel"><div class="panel-head"><h2>Site</h2>${pill(st.status === 'online' ? 'ok' : 'warn', st.status === 'online' ? 'Online' : 'Offline')}</div>
          <div class="panel-body"><dl class="dl"><dt>Location</dt><dd>${esc(VF.PLACES[st.node].name)}</dd><dt>Grid connection limit</dt><dd class="num">${st.capKw} kW</dd><dt>Load now</dt><dd class="num" data-live="${st.id}-load">${fmt.n(stationLoad(st))}</dd><dt>Load balancing</dt><dd>${st.lb === 'priority' ? 'Bookings first' : 'Equal share'}</dd><dt>Chargers</dt><dd>${st.connectors.length}</dd><dt>Bookings next 8 h</dt><dd>${VF.state.bookings.filter((b) => b.stationId === st.id && b.status === 'confirmed' && b.start < now + 8 * HOUR).length}</dd></dl>
          <div class="spark-lg" data-live="${st.id}-spark">${VF.sparkline((VF.loadSamples[st.id] || []).map((x) => x.kw), 320, 60, st.capKw)}</div><div class="faint small">Site load, recent minutes. Dashed line: grid limit.</div></div></section>
      </div>
      <section class="panel"><div class="panel-head"><h2>All charger commands</h2><span class="faint small">Sent over OCPP and logged</span></div><div class="panel-body conn-list">${st.connectors.map(connRow).join('')}</div></section>
      <section class="panel"><div class="panel-head"><h2>Recent sessions</h2><button class="btn small" data-act="op-csv" data-scope="station">${icon('download')}CSV</button></div>
        <div class="table-wrap"><table class="t"><thead><tr><th>Ended</th><th>Charger</th><th>Vehicle</th><th>Driver</th><th>Booking</th><th class="r">Energy</th><th class="r">Revenue</th></tr></thead><tbody>
        ${recent.map((x) => `<tr><td class="num">${VF.fmtTime(x.end)}</td><td>${esc(VF.connector(x.connectorId).label)} · ${esc(x.type)}</td><td>${esc(x.model)}</td><td class="mono small">${esc(x.driverId ? who(x.driverId) : x.fleet ? `Fleet · ${x.fleet}` : 'Walk-in guest')}</td><td>${x.bookingId ? pill('accent plain', 'Booked') : '<span class="faint">Walk-in</span>'}</td><td class="r num">${fmt.kwh(x.kwh)}</td><td class="r num">${fmt.money(x.cost)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">No sessions yet today.</td></tr>'}
        </tbody></table></div></section></div>`;
  }
  function drawTimeline(slot) {
    const st = VF.station(ui.station); if (!st) return;
    const now = VF.now(); const t0 = now - 3 * HOUR, t1 = now + 5 * HOUR;
    const rows = st.connectors.map((c) => ({ label: `${c.label} ${c.type}` }));
    const items = [];
    st.connectors.forEach((c, i) => {
      for (const x of VF.state.sessions) if (x.connectorId === c.id && x.end > t0) items.push({ row: i, start: x.start, end: x.end, cls: 'done', label: x.model, title: `${x.model} · ${fmt.kwh(x.kwh)} · ${VF.fmtTime(x.start)}–${VF.fmtTime(x.end)}` });
      if (c.session) { const end = VF.freeAt(c); items.push({ row: i, start: c.session.start, end, cls: 'live', label: c.session.model, title: `${c.session.model} · charging, est. done ${VF.fmtTime(end)}` }); }
      if (c.status === 'Faulted') items.push({ row: i, start: now - 20 * MIN, end: t1, cls: 'fault', label: 'Faulted', title: c.error });
      for (const b of VF.state.bookings) if (b.connectorId === c.id && b.status === 'confirmed') items.push({ row: i, start: b.start, end: b.end, cls: 'booked', label: b.code, title: `${b.code} · ${b.model} · ${VF.fmtTime(b.start)}–${VF.fmtTime(b.end)}` });
    });
    slot.innerHTML = VF.timeline(rows, items, t0, t1, Math.max(320, slot.clientWidth || 640), now);
  }

  // Bookings, simple first: who is coming and when, with one Cancel button each.
  // The full table (driver IDs, estimates, sources) and the booking rules sit behind "Show details".
  function pageBookings() {
    const now = VF.now();
    const all = VF.state.bookings.filter((b) => mine(b.stationId));
    const tabs = { upcoming: (b) => b.status === 'confirmed', active: (b) => b.status === 'charging', past: (b) => !['confirmed', 'charging'].includes(b.status), all: () => true };
    const list = all.filter(tabs[ui.bookTab]).sort((a, b) => (ui.bookTab === 'past' ? b.start - a.start : a.start - b.start)).slice(0, 60);
    const p = op().pricing;
    const day0 = VF.startOfDay(now);
    const todays = all.filter((b) => b.start >= day0);
    const noShow = todays.filter((b) => b.status === 'no-show').length;
    const soon = upcoming(4).length; const charging = all.filter(tabs.active).length;
    const open = ui.more.bookings; const showAll = ui.more.bookAll; const short = list.slice(0, showAll ? 60 : 6);
    const row = (b) => { const st = VF.station(b.stationId); const c = VF.connector(b.connectorId); return `<li class="op-bk"><div class="op-bk-when"><strong class="num">${VF.fmtTime(b.start)}</strong><span class="small muted">${VF.fmtDate(b.start)}</span></div>
      <div class="op-bk-what"><strong>${esc(b.model)}</strong><span class="small muted">${esc(st.name)} ${esc(c.label)} · <span class="mono">${esc(b.code)}</span></span>${b.status === 'confirmed' ? `<span class="small muted">${VF.consent(b.driverId, 'shareEta') ? `Arrives ${bookingEta(b)}` : 'Arrival time not shared'}${VF.consent(b.driverId, 'shareSoc') ? ` · battery ${bookingSoc(b)} on arrival` : ''}</span>` : ''}</div>
      <div class="op-bk-end">${VF.bookingPill(b)}${b.status === 'confirmed' ? `<button class="btn small ghost danger" data-act="op-bcancel" data-id="${b.id}">Cancel</button>` : b.actualCost != null ? `<span class="num small">${fmt.money(b.actualCost)}</span>` : ''}</div></li>`; };
    const seg = (keys) => `<div class="seg" role="group" aria-label="Show">${keys.map(([k, l]) => `<button type="button" data-act="op-btab" data-k="${k}" aria-pressed="${ui.bookTab === k}">${l}</button>`).join('')}</div>`;
    return `${plainHero(`${icon('calendar')}Bookings`, soon ? `${plural(soon, 'car')} arriving in the next 4 hours` : 'No bookings in the next 4 hours', `${charging} booked car${charging === 1 ? '' : 's'} charging now · ${plural(todays.length, 'booking')} today`)}
    <section class="stat-grid sc-tiles">
      ${VF.kpi('Coming up', all.filter(tabs.upcoming).length, '', 'chargers held for them')}
      ${VF.kpi('Booked today', todays.length, '', `${todays.filter((b) => b.source === 'auto').length} with one tap`)}
      ${VF.kpi('No-shows today', noShow, '', noShow ? `${fmt.money(noShow * p.noShowFee, 0)} in fees` : 'everyone came', noShow ? 'bad' : '')}
    </section>
    <section class="panel"><div class="panel-head">${seg([['upcoming', 'Coming up'], ['active', 'Charging'], ['past', 'Past']])}</div>
      ${short.length ? `<ul class="op-bks">${short.map(row).join('')}</ul>${list.length > 6 ? `<div class="op-bk-all"><button type="button" class="link-btn" data-act="op-more" data-k="bookAll" aria-expanded="${!!showAll}">${showAll ? 'Show fewer' : `Show all ${list.length}`}</button></div>` : ''}` : '<div class="empty">No bookings here.</div>'}</section>
    ${opMore('bookings', 'Full table with driver IDs and estimates, and your booking rules')}
    ${open ? `<div id="op-more-bookings" class="stack">
    <section class="panel"><div class="panel-head">${seg([['upcoming', 'Upcoming'], ['active', 'Charging'], ['past', 'Past'], ['all', 'All']])}<span class="faint small">Driver IDs are unique to ${esc(op().name)}</span></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>Code</th><th>Driver</th><th>Vehicle</th><th>Station</th><th>Slot</th><th>ETA</th><th class="r">Battery on arrival</th><th class="r">Est. energy</th><th class="r">Est. revenue</th><th>Source</th><th>Status</th></tr></thead><tbody>
      ${list.map((b) => { const st = VF.station(b.stationId); const c = VF.connector(b.connectorId); return `<tr><td class="mono strong">${esc(b.code)}</td><td class="mono small">${esc(who(b.driverId))}</td><td>${esc(b.model)}</td><td>${esc(st.name)} <span class="faint">${esc(c.label)}</span></td><td class="num">${VF.fmtDayTime(b.start)}–${VF.fmtTime(b.end)}</td><td class="num">${b.status === 'confirmed' ? bookingEta(b) : '—'}</td><td class="r num">${b.status === 'confirmed' ? bookingSoc(b) : '—'}</td><td class="r num">${fmt.kwh(b.actualKwh != null ? b.actualKwh : b.estKwh)}</td><td class="r num">${fmt.money(b.actualCost != null ? b.actualCost : b.estCost)}</td><td>${b.source === 'auto' ? 'One-tap' : 'Manual'}</td><td>${VF.bookingPill(b)}</td></tr>`; }).join('') || '<tr><td colspan="11" class="empty">No bookings here.</td></tr>'}
      </tbody></table></div></section>
    <section class="panel"><div class="panel-head"><div><h2>Booking rules</h2><div class="sub">Apply to all ${esc(op().name)} stations</div></div></div>
      <div class="panel-body form-grid">
        ${[['graceMin', 'Hold after slot start (min)'], ['maxBookingMin', 'Longest slot (min)'], ['bookableShare', 'Bookable connectors (%)'], ['bookingFee', `Booking fee (${VF.state.settings.currency})`], ['noShowFee', `No-show fee (${VF.state.settings.currency})`]].map(([k, l]) => `<label class="field"><span>${l}</span><input class="input" id="p-${k}" type="number" min="0" step="${k.includes('Fee') ? '0.5' : '1'}" value="${p[k]}" data-chg="op-price" data-k="${k}"></label>`).join('')}
      </div></section></div>` : ''}`;
  }

  // Pricing, simple first: the price drivers pay right now, one price box per time of day, and how close each site is to
  // its grid limit. Band hours, the DC premium, idle fees and the smart-charging settings sit behind "Show details".
  function bandAt(t) { const h = new Date(t).getHours(); return op().pricing.bands.find((b) => (b.from <= b.to ? h >= b.from && h < b.to : h >= b.from || h < b.to)); }
  const hh = (h) => String(h % 24).padStart(2, '0') + ':00';
  function pagePricing() {
    const p = op().pricing; const now = VF.now(); const cur = bandAt(now); const open = ui.more.pricing;
    const strip = Array.from({ length: 24 }, (_, h) => { const i = p.bands.findIndex((b) => (b.from <= b.to ? h >= b.from && h < b.to : h >= b.from || h < b.to)); return `<i class="b${Math.max(0, i) % 4}${h === new Date(now).getHours() ? ' now' : ''}" title="${hh(h)}"></i>`; }).join('');
    return `${plainHero(`${icon('tag')}Price now${cur ? ` · ${esc(cur.name)}` : ''}`, `${fmt.money(VF.priceAt(opId(), now, 'Type 2'))} per kWh`, `DC fast charging ${fmt.money(VF.priceAt(opId(), now, 'CCS2'))} per kWh · drivers see the price before they book`)}
      <section class="panel"><div class="panel-head"><div><h2>Prices by time of day</h2><div class="sub">Per kWh in ${esc(VF.state.settings.currency)}. Changes apply to new bookings.</div></div></div>
        <div class="panel-body"><div class="op-day" aria-hidden="true">${strip}</div><div class="op-day-axis faint small"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
          <ul class="op-bands">${p.bands.map((b, i) => `<li><span class="op-band-dot b${i % 4}"></span><div><strong>${esc(b.name)}</strong><span class="small muted">${hh(b.from)}–${hh(b.to)}</span></div><label class="op-band-price"><span class="sr-only">${esc(b.name)} price per kWh</span><span class="cur" aria-hidden="true">${esc(VF.state.settings.currency)}</span><input class="input" id="bs-price-${i}" type="number" min="0" step="0.05" inputmode="decimal" value="${b.price}" data-chg="op-band" data-i="${i}" data-k="price"></label></li>`).join('')}</ul></div></section>
      <section class="panel"><div class="panel-head"><div><h2>Grid limits</h2><div class="sub">VoltFleet keeps each site under its limit by sharing power between cars</div></div></div>
        <ul class="op-strows">${myStations().map((st) => { const l = stationLoad(st); return `<li class="op-strow"><div class="op-strow-top"><strong>${esc(st.name)}</strong><span class="small muted num"><span data-live="${st.id}-load">${fmt.n(l)}</span> of ${st.capKw} kW</span></div><div class="st-meter${l > 0 ? ' on' : ''}"><i data-live="${st.id}-meter" style="width:${Math.min(100, l / st.capKw * 100).toFixed(1)}%"></i></div><div class="small muted">${st.lb === 'priority' ? 'Booked drivers get full power first' : 'Every car gets an equal share'}</div></li>`; }).join('')}</ul></section>
      ${opMore('pricing', 'Band names and hours, DC premium, idle fees, grid limits and how power is shared')}
      ${open ? `<div id="op-more-pricing" class="stack">
      <section class="panel"><div class="panel-head"><div><h2>Energy prices</h2><div class="sub">Per kWh, by time of day, in ${esc(VF.state.settings.currency)}. Drivers see the price before they book.</div></div></div>
      <div class="panel-body stack">${p.bands.map((b, i) => `<div class="tariff-row"><label class="field"><span>Band</span><input class="input" id="b-name-${i}" value="${esc(b.name)}" data-chg="op-band" data-i="${i}" data-k="name"></label><label class="field"><span>From (hour)</span><input class="input" id="b-from-${i}" type="number" min="0" max="23" value="${b.from}" data-chg="op-band" data-i="${i}" data-k="from"></label><label class="field"><span>To (hour)</span><input class="input" id="b-to-${i}" type="number" min="0" max="24" value="${b.to}" data-chg="op-band" data-i="${i}" data-k="to"></label><label class="field"><span>Price per kWh</span><input class="input" id="b-price-${i}" type="number" min="0" step="0.05" value="${b.price}" data-chg="op-band" data-i="${i}" data-k="price"></label></div>`).join('')}
        <div class="form-grid">${[['dcPremium', 'DC fast-charging premium per kWh'], ['idleFeePerMin', 'Idle fee per minute after charging'], ['idleGraceMin', 'Idle grace (min)']].map(([k, l]) => `<label class="field"><span>${l}</span><input class="input" id="p-${k}" type="number" min="0" step="0.05" value="${p[k]}" data-chg="op-price" data-k="${k}"></label>`).join('')}</div></div></section>
      <section class="panel"><div class="panel-head"><div><h2>Smart charging</h2><div class="sub">Keeps each site under its grid connection limit by adjusting power per session (OCPP SetChargingProfile)</div></div></div>
        <div class="table-wrap"><table class="t"><thead><tr><th>Station</th><th>Connectors</th><th class="r">Max possible</th><th>Grid limit (kW)</th><th>When over the limit</th><th class="r">Load now</th></tr></thead><tbody>
        ${myStations().map((st) => `<tr><td class="strong">${esc(st.name)}</td><td class="small">${st.connectors.map((c) => `${c.type} ${c.kw}`).join(' · ')}</td><td class="r num">${fmt.n(sum(st.connectors, (c) => c.kw))} kW</td><td><input class="input" style="width:96px" id="cap-${st.id}" type="number" min="10" step="10" value="${st.capKw}" data-chg="op-cap" data-id="${st.id}"></td>
          <td><select class="select" id="lb-${st.id}" data-chg="op-lb" data-id="${st.id}"><option value="priority" ${st.lb === 'priority' ? 'selected' : ''}>Booked sessions first</option><option value="equal" ${st.lb === 'equal' ? 'selected' : ''}>Share equally</option></select></td><td class="r num" data-live="${st.id}-load">${fmt.n(stationLoad(st))}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="panel-body faint small">"Booked sessions first" protects the no-queue promise: drivers who booked keep full power and walk-ins share what's left.</div></section></div>` : ''}`;
  }

  // Reports, simple first: what you earned, three numbers and each station's share.
  // The charts, the full table and vehicles by make sit behind "Show details".
  function pageReports() {
    const h = VF.history(); const days = ui.repDays;
    const rows = h.rows.filter((r) => r.operatorId === opId() && r.d >= h.days - days);
    const sts = myStations(); const tot = (fn) => sum(rows, fn);
    const bySt = sts.map((st) => { const r = rows.filter((x) => x.stationId === st.id); return { st, rev: sum(r, (x) => x.revenue), ses: sum(r, (x) => x.sessions), kwh: sum(r, (x) => x.kwh), util: r.length ? sum(r, (x) => x.util) / r.length : 0 }; }).sort((x, y) => y.rev - x.rev);
    const rev = tot((r) => r.revenue); const top = Math.max(1, ...bySt.map((x) => x.rev));
    return `<div class="row between op-rep-top"><div class="seg" role="group" aria-label="Period">${[7, 30].map((d) => `<button type="button" data-act="op-days" data-d="${d}" aria-pressed="${days === d}">Last ${d} days</button>`).join('')}</div><button class="btn" data-act="op-csv" data-scope="all">${icon('download')}Sessions CSV</button></div>
      ${plainHero(`${icon('chart')}Last ${days} days <span class="demo-badge">Demo history</span>`, `You earned ${fmt.money(rev, 0)}`, `from ${fmt.n(tot((r) => r.sessions))} charges${bySt[0] ? ` · busiest: ${esc(bySt[0].st.name)}` : ''}`)}
      <section class="stat-grid sc-tiles">
        ${VF.kpi('Charges', fmt.n(tot((r) => r.sessions)), '', `about ${fmt.n(tot((r) => r.sessions) / days)} a day`)}
        ${VF.kpi('Energy delivered', fmt.n(tot((r) => r.kwh)), ' kWh', 'to drivers’ cars')}
        ${VF.kpi('How busy', Math.round(sum(bySt, (x) => x.util) / Math.max(1, bySt.length)), '%', 'of the time chargers are in use')}
      </section>
      <section class="panel"><div class="panel-head"><div><h2>Earnings by station</h2></div></div>
        <ul class="op-strows">${bySt.map((x) => `<li class="op-strow"><div class="op-strow-top"><strong>${esc(x.st.name)}</strong><span class="num">${fmt.money(x.rev, 0)}</span></div><div class="st-meter on"><i style="width:${(x.rev / top * 100).toFixed(1)}%"></i></div><div class="small muted">${fmt.n(x.ses)} charges · ${fmt.n(x.kwh)} kWh · busy ${Math.round(x.util)}% of the time</div></li>`).join('')}</ul></section>
      ${opMore('reports', 'Charts per day, booked vs walk-in, no-shows, the full table and vehicles by make')}
      ${ui.more.reports ? reportDetails() : ''}`;
  }
  function reportDetails() {
    const h = VF.history(); const days = ui.repDays;
    const rows = h.rows.filter((r) => r.operatorId === opId() && r.d >= h.days - days);
    const sts = myStations();
    const daily = []; for (let d = h.days - days; d < h.days; d++) { const dr = rows.filter((r) => r.d === d); const v = {}; sts.forEach((st, i) => { v['s' + i] = sum(dr.filter((r) => r.stationId === st.id), (r) => r.kwh); }); daily.push({ label: VF.fmtDate(h.day0 + d * DAY), values: v, booked: sum(dr, (r) => r.booked), walk: sum(dr, (r) => r.sessions - r.booked) }); }
    const tot = (f) => sum(rows, f);
    const bySt = sts.map((st) => { const r = rows.filter((x) => x.stationId === st.id); return { st, kwh: sum(r, (x) => x.kwh), rev: sum(r, (x) => x.revenue), ses: sum(r, (x) => x.sessions), booked: sum(r, (x) => x.booked), ns: sum(r, (x) => x.noShows), util: r.length ? sum(r, (x) => x.util) / r.length : 0 }; });
    const oem = {}; for (const x of VF.state.sessions) if (mine(x.stationId)) oem[x.oem] = (oem[x.oem] || 0) + 1;
    const oemMax = Math.max(1, ...Object.values(oem));
    return `<div id="op-more-reports" class="stack"><section class="kpis">${[
        VF.kpi('Energy delivered', fmt.n(tot((r) => r.kwh)), 'kWh', `${fmt.n(tot((r) => r.sessions))} sessions`),
        VF.kpi('Revenue', fmt.money(tot((r) => r.revenue), 0), '', 'energy + booking fees'),
        VF.kpi('Utilization', Math.round(sum(bySt, (x) => x.util) / Math.max(1, bySt.length)), '%', 'average across stations'),
        VF.kpi('Booked sessions', Math.round(tot((r) => r.booked) / Math.max(1, tot((r) => r.sessions)) * 100), '%', 'of all sessions'),
        VF.kpi('No-show rate', (tot((r) => r.noShows) / Math.max(1, tot((r) => r.booked)) * 100).toFixed(1), '%', 'of bookings'),
      ].join('')}</section>
      <div class="grid g-2">
        <section class="panel"><div class="panel-head"><div><h2>Energy by station</h2><div class="sub">kWh per day</div></div><div class="legend">${sts.map((st, i) => `<span><i class="s${i}"></i>${esc(st.name.split(' ')[0])}</span>`).join('')}</div></div><div class="panel-body"><div class="chart-slot" data-chart="op-energy"></div></div></section>
        <section class="panel"><div class="panel-head"><div><h2>Booked vs walk-in sessions</h2><div class="sub">Sessions per day</div></div><div class="legend"><span><i class="s1"></i>Booked</span><span><i style="background:var(--line-strong)"></i>Walk-in</span></div></div><div class="panel-body"><div class="chart-slot" data-chart="op-booked"></div></div></section>
      </div>
      <div class="grid g-main">
        <section class="panel"><div class="panel-head"><h2>Stations</h2></div><div class="table-wrap"><table class="t"><thead><tr><th>Station</th><th class="r">Sessions</th><th class="r">Energy</th><th class="r">Revenue</th><th class="r">Utilization</th><th class="r">Booked</th><th class="r">No-shows</th></tr></thead><tbody>
          ${bySt.map((x) => `<tr><td class="strong">${esc(x.st.name)}</td><td class="r num">${fmt.n(x.ses)}</td><td class="r num">${fmt.n(x.kwh)} kWh</td><td class="r num">${fmt.money(x.rev, 0)}</td><td class="r num">${Math.round(x.util)}%</td><td class="r num">${Math.round(x.booked / Math.max(1, x.ses) * 100)}%</td><td class="r num">${x.ns}</td></tr>`).join('')}</tbody></table></div></section>
        <section class="panel"><div class="panel-head"><div><h2>Vehicles by make</h2><div class="sub">Sessions today, from vehicle data shared at plug-in</div></div></div><div class="panel-body stack">${Object.entries(oem).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<div class="hbar"><span>${esc(k)}</span><div class="meter"><i style="width:${n / oemMax * 100}%"></i></div><span class="num">${n}</span></div>`).join('') || '<div class="empty">No sessions yet today.</div>'}</div></section>
      </div></div>`;
  }
  function drawReports(slot, kind) {
    const h = VF.history(); const days = ui.repDays; const sts = myStations();
    const rows = h.rows.filter((r) => r.operatorId === opId() && r.d >= h.days - days);
    const data = [];
    for (let d = h.days - days; d < h.days; d++) {
      const dr = rows.filter((r) => r.d === d); const label = VF.fmtDate(h.day0 + d * DAY);
      if (kind === 'op-energy') { const v = {}; sts.forEach((st, i) => { v['s' + i] = sum(dr.filter((r) => r.stationId === st.id), (r) => r.kwh); }); data.push({ label, values: v }); }
      else data.push({ label, values: { b: sum(dr, (r) => r.booked), w: sum(dr, (r) => r.sessions - r.booked) } });
    }
    const w = Math.max(300, slot.clientWidth || 600);
    slot.innerHTML = kind === 'op-energy'
      ? VF.barChart(data, sts.map((st, i) => ({ key: 's' + i, label: st.name, cls: 'bar s' + i })), w, { label: 'Energy by station', vFmt: (v) => fmt.kwh(v) })
      : VF.barChart(data, [{ key: 'b', label: 'Booked', cls: 'bar s1' }, { key: 'w', label: 'Walk-in', cls: 'bar muted-bar' }], w, { label: 'Booked vs walk-in sessions' });
  }

  // Alerts, simple first: what still needs you. Resolved alerts and the OCPP log sit behind "Show details".
  function pageAlerts() {
    const list = VF.state.alerts.filter((a) => a.scope === opId());
    const openA = list.filter((a) => !a.resolved); const done = list.filter((a) => a.resolved);
    const urgent = openA.filter((a) => a.sev === 'critical').length;
    return `${plainHero(`${icon('bell')}Alerts`, openA.length ? `${plural(openA.length, 'alert needs', 'alerts need')} you` : 'Nothing needs you right now', openA.length ? `${urgent ? `${urgent} urgent · ` : ''}Acknowledge to tell your team you’re on it; resolve when it’s fixed.` : 'New alerts show up here when a charger faults or a booking changes.', urgent)}
      <section class="panel"><div class="panel-head"><h2>Open</h2><span class="faint small">${openA.length} open</span></div>
        <div>${openA.length ? openA.map((a) => VF.alertItem(a, 'op')).join('') : `<div class="empty">${icon('check')} All clear.</div>`}</div></section>
      ${opMore('alerts', `Resolved alerts (${done.length}) and the OCPP message log`)}
      ${ui.more.alerts ? `<div id="op-more-alerts" class="grid g-main">
      <section class="panel"><div class="panel-head"><h2>Resolved</h2><span class="faint small">${done.length}</span></div>
        <div>${done.length ? done.map((a) => VF.alertItem(a, 'op')).join('') : '<div class="empty">No resolved alerts.</div>'}</div></section>
      <section class="panel"><div class="panel-head"><h2>OCPP message log</h2><select class="select" id="log-st" data-chg="op-logst" aria-label="Station"><option value="all">All stations</option>${myStations().map((x) => `<option value="${x.id}" ${ui.logStation === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
        <div class="panel-body log" data-live="op-log2" style="max-height:640px;overflow:auto">${ocppList(ui.logStation, 80)}</div></section>
    </div>` : ''}`;
  }
  VF.alertItem = (a, ns) => `<div class="alert-item ${a.sev}${a.resolved ? ' done' : ''}"><span class="sev"></span><div class="stack" style="gap:3px"><div class="row" style="gap:8px"><strong>${esc(a.title)}</strong>${pill(a.sev === 'critical' ? 'bad plain' : a.sev === 'warning' ? 'warn plain' : 'accent plain', a.kind)}</div><div class="small">${esc(a.body)}</div><div class="faint small">${VF.relTime(a.t)}${a.resolved ? ' · resolved' : a.acked ? ' · acknowledged' : ''}</div></div>
    <div class="row" style="gap:6px;justify-content:flex-end">${!a.acked && !a.resolved ? `<button class="btn small" data-act="al-ack" data-id="${a.id}">Acknowledge</button>` : ''}${!a.resolved ? `<button class="btn small ghost" data-act="al-resolve" data-id="${a.id}">Resolve</button>` : ''}</div></div>`;

  // ---------------------------------------------------------------- live
  function structKey(page) {
    const sts = page === 'op-stations' ? [VF.station(ui.station)].filter(Boolean) : myStations();
    let k = page + '|' + sts.map((st) => st.connectors.map((c) => c.status[0] + (c.session ? c.session.id + (c.session.limited ? 'L' : '') : '') + (c.reservedFor || '')).join(',')).join(';');
    if (page === 'op-live' || page === 'op-bookings') k += '|' + VF.state.bookings.filter((b) => mine(b.stationId) && ['confirmed', 'charging'].includes(b.status)).map((b) => b.id + b.status[0]).join();
    if (page === 'op-alerts') k += '|' + VF.state.alerts.filter((a) => a.scope === opId()).map((a) => a.id + a.acked + a.resolved).join();
    if (page === 'op-stations') k += '|' + Math.floor(VF.now() / (5 * MIN));
    k += '|' + JSON.stringify(ui.more);
    return k;
  }
  function live(page) {
    const v = {};
    const sts = page === 'op-stations' ? [VF.station(ui.station)].filter(Boolean) : myStations();
    for (const st of sts) {
      v[st.id + '-load'] = fmt.n(stationLoad(st)); v[st.id + '-meter'] = { w: Math.min(100, stationLoad(st) / Math.max(1, st.capKw) * 100) };
      const samples = (VF.loadSamples[st.id] || []).map((x) => x.kw);
      v[st.id + '-spark'] = { html: page === 'op-stations' ? VF.sparkline(samples, 320, 60, st.capKw) : VF.sparkline(samples, 120, 30, st.capKw) };
      for (const c of st.connectors) if (c.session) Object.assign(v, { [c.id + '-soc']: sessionSoc(c), [c.id + '-kw']: fmt.kw(c.session.kw), [c.id + '-kwh']: fmt.kwh(c.session.kwh), [c.id + '-el']: elapsed(c.session) });
    }
    if (page === 'op-live') { kpiLive(v); heroValues(v); v['op-log'] = { html: ocppList('all') }; }
    if (page === 'op-alerts') v['op-log2'] = { html: ocppList(ui.logStation, 80) };
    for (const b of upcoming(4)) v['bk-' + b.id] = bookingEta(b);
    return v;
  }

  VF.apps.operator = {
    home: 'op-live',
    roleLabel: () => op().name,
    nav: [
      { id: 'op-live', label: 'Live', icon: 'grid', title: 'Live', eyebrow: 'Charge point operator' },
      { id: 'op-stations', label: 'Stations', icon: 'plug', title: 'Stations', eyebrow: 'Charge point operator' },
      { id: 'op-bookings', label: 'Bookings', icon: 'calendar', title: 'Bookings', eyebrow: 'Charge point operator' },
      { id: 'op-pricing', label: 'Prices', icon: 'tag', title: 'Prices', eyebrow: 'Charge point operator' },
      { id: 'op-reports', label: 'Reports', icon: 'chart', title: 'Reports', eyebrow: 'Charge point operator' },
      { id: 'op-alerts', label: 'Alerts', icon: 'bell', title: 'Alerts', eyebrow: 'Charge point operator' },
    ],
    badge: (id) => (id === 'op-alerts' ? VF.state.alerts.filter((a) => a.scope === opId() && !a.acked && !a.resolved).length : 0),
    pages: { 'op-live': pageLive, 'op-stations': pageStations, 'op-bookings': pageBookings, 'op-pricing': pagePricing, 'op-reports': pageReports, 'op-alerts': pageAlerts },
    charts: { 'op-timeline': drawTimeline, 'op-energy': drawReports, 'op-booked': drawReports },
    structKey, live,
    // Called every second: tell the operator about bookings made in the driver app since they last looked.
    poll() {
      const mineNew = VF.state.alerts.filter((a) => a.scope === opId() && a.kind === 'New booking');
      if (!ui.seen || ui.seenOp !== opId()) { ui.seen = new Set(mineNew.map((a) => a.id)); ui.seenOp = opId(); return; }
      for (const a of mineNew) if (!ui.seen.has(a.id)) { ui.seen.add(a.id); VF.toast(a.title); }
    },
    leave() {},
  };

  // ---------------------------------------------------------------- actions
  function command(c, action) {
    const st = VF.stationOf(c.id); if (!mine(st.id)) return;
    const now = VF.now(); const names = { stop: 'RemoteStopTransaction', unlock: 'UnlockConnector', reset: 'Reset (Soft)', disable: 'ChangeAvailability Inoperative', enable: 'ChangeAvailability Operative' };
    VF.ocpp(st.id, c.id, '→', names[action], `by ${me().name.split(' ')[0]}`);
    let note = '';
    if (action === 'stop' && c.session) { VF.endSession(st, c, 'stopped'); c.status = 'Finishing'; c.until = now + 2 * MIN; }
    if (action === 'reset') { c.status = 'Unavailable'; c.until = now + 2 * MIN; c.error = null; VF.state.alerts.filter((a) => a.key === 'fault-' + c.id || (a.stationId === st.id && a.kind === 'Charger fault' && a.title.includes(c.label))).forEach((a) => { a.resolved = true; a.acked = true; }); }
    if (action === 'disable') { if (c.session) VF.endSession(st, c, 'stopped'); c.status = 'Unavailable'; c.until = null; c.reservedFor = null; const r = VF.moveBookings(st, c); if (r.moved || r.cancelled) note = ` ${r.moved} booking(s) moved, ${r.cancelled} cancelled.`; }
    if (action === 'enable') { c.status = 'Available'; }
    VF.ocpp(st.id, c.id, '←', names[action].split(' ')[0] + '.conf', 'Accepted');
    VF.audit(me().id, 'remote-command', `${st.name} ${c.label}: ${names[action]}`);
    VF.save(); VF.rerender();
    const said = { stop: 'Charging stopped', unlock: 'Cable unlocked', reset: 'Restarting, back in a minute or two', disable: 'Turned off', enable: 'Turned on, drivers can use it again' };
    VF.toast(`${c.label} at ${st.name}: ${said[action]}.${note}`);
  }
  Object.assign(VF.ACT, {
    'op-cmd': (el) => command(VF.connector(el.dataset.c), el.dataset.cmd),
    'op-details': () => { ui.stDetails = !ui.stDetails; VF.rerender(); if (ui.stDetails) requestAnimationFrame(() => { const d = document.getElementById('op-st-details'); if (d && d.scrollIntoView) d.scrollIntoView({ block: 'start', behavior: 'smooth' }); }); },
    'op-open': (el) => { ui.station = el.dataset.id; if (VF.route() !== 'op-stations') location.hash = 'op-stations'; else VF.rerender(); },
    'op-more': (el) => { const k = el.dataset.k; if (!['live', 'bookings', 'bookAll', 'pricing', 'reports', 'alerts'].includes(k)) return; ui.more[k] = !ui.more[k]; VF.rerender(); if (ui.more[k] && k !== 'bookAll') requestAnimationFrame(() => { const d = document.getElementById('op-more-' + k); if (d && d.scrollIntoView) d.scrollIntoView({ block: 'start', behavior: 'smooth' }); }); },
    'op-btab': (el) => { ui.bookTab = el.dataset.k; VF.rerender(); },
    'op-days': (el) => { ui.repDays = +el.dataset.d; VF.rerender(); },
    'op-bcancel': (el) => {
      const b = VF.booking(el.dataset.id); if (!b || !mine(b.stationId)) return;
      VF.undoable(`${b.code} cancelled. The driver was notified.`, () => {
        VF.cancelBooking(b.id, me().id, 'Cancelled by operator');
        if (!b.sim) VF.notify(b.driverId, 'Booking cancelled by the station', `${VF.station(b.stationId).name} cancelled ${b.code}. No fee. Tap "Book on my route" for another slot.`);
        VF.audit(me().id, 'booking-cancel', b.code); VF.save(); VF.rerender();
      }, { undone: `${b.code} restored`, onUndo: () => { if (!b.sim) VF.notify(b.driverId, 'Booking restored', `${VF.station(b.stationId).name} restored ${b.code}. Your slot is held as before.`); } });
    },
    'op-csv': (el) => {
      const rows = VF.state.sessions.filter((x) => (el.dataset.scope === 'station' ? x.stationId === ui.station : mine(x.stationId)));
      const csv = VF.csv([['session_id', 'station', 'connector', 'type', 'vehicle_make', 'vehicle_model', 'driver_pseudonym', 'booked', 'start', 'end', 'kwh', 'revenue_' + VF.state.settings.currency.toLowerCase()]]
        .concat(rows.map((x) => [x.id, VF.station(x.stationId).name, VF.connector(x.connectorId).label, x.type, x.oem, x.model, x.driverId ? who(x.driverId) : 'walk-in', x.bookingId ? 'yes' : 'no', new Date(x.start).toISOString(), new Date(x.end).toISOString(), x.kwh.toFixed(2), x.cost.toFixed(2)])));
      VF.audit(me().id, 'export', `Sessions CSV, ${rows.length} rows (pseudonymous)`);
      VF.downloadText('voltfleet-sessions.csv', csv);
    },
    'al-ack': (el) => { const a = VF.state.alerts.find((x) => x.id === el.dataset.id); if (a) { a.acked = true; VF.save(); VF.rerender(); } },
    'al-resolve': (el) => { const a = VF.state.alerts.find((x) => x.id === el.dataset.id); if (a) { a.resolved = true; a.acked = true; VF.save(); VF.rerender(); } },
  });
  Object.assign(VF.CHG, {
    // QA R3-08: an emptied field used to save 0 (Number('') is 0): free charging for everyone at the operator's sites.
    'op-price': (el) => {
      const raw = String(el.value).trim(); const v = raw === '' ? NaN : Number(raw);
      if (!Object.prototype.hasOwnProperty.call(op().pricing, el.dataset.k) || typeof op().pricing[el.dataset.k] !== 'number') return;
      if (!Number.isFinite(v) || v < 0 || v > 1000) { VF.toast('Enter a price from 0 to 1000'); VF.rerender(); return; }
      op().pricing[el.dataset.k] = v; VF.audit(me().id, 'pricing-change', `${el.dataset.k} = ${v}`); VF.save(); VF.toast('Saved');
    },
    'op-band': (el) => {
      const b = op().pricing.bands[+el.dataset.i]; const k = el.dataset.k;
      if (!b) return;
      if (k === 'name') b.name = el.value.replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 40) || b.name;
      else { const raw = String(el.value).trim(); const v = raw === '' ? NaN : Number(raw); if (!Number.isFinite(v)) { VF.rerender(); return; } b[k] = k === 'price' ? clamp(v, 0, 1000) : clamp(Math.round(v), 0, 24); }
      VF.audit(me().id, 'pricing-change', `band ${+el.dataset.i + 1} ${k}`); VF.save(); VF.rerender();
    },
    'op-cap': (el) => { const st = VF.station(el.dataset.id); const v = Number(el.value); if (st && mine(st.id) && Number.isFinite(v) && v >= 10 && v <= 10000) { st.capKw = v; VF.save(); VF.toast(`${st.name} limit set to ${v} kW`); } else { VF.toast('Enter a limit from 10 to 10,000 kW'); VF.rerender(); } },
    'op-lb': (el) => { const st = VF.station(el.dataset.id); if (mine(st.id)) { st.lb = el.value; VF.save(); VF.toast('Saved'); } },
    'op-logst': (el) => { ui.logStation = el.value; VF.rerender(); },
  });
})();

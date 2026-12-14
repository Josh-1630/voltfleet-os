// VoltFleet assistant Edge Function (supabase/functions/assistant) against an in-memory store and a fake model.
import { handle, LIMITS, MAX, ModelUnavailable, systemPrompt, type ModelCall } from '../../supabase/functions/assistant/handler.ts';
const ok = (c: any, m: string) => console.log((c ? 'PASS ' : 'FAIL ') + m);
let now = Date.parse('2026-12-14T12:00:00Z');
const rows: { who: string; at: number }[] = [];
const roles: Record<string, string> = { 'aaaaaaaa-0000-4000-8000-000000000001': 'driver', 'aaaaaaaa-0000-4000-8000-000000000002': 'pending' };
const store = {
  async count(since: number, who?: string) { return rows.filter((r) => r.at > since && (!who || r.who === who)).length; },
  async record(who: string) { rows.push({ who, at: now }); },
  async roleOf(id: string) { return roles[id] ?? null; },
};
let calls: ModelCall[] = [];
let next: { text: string; stop: string; refusal?: boolean } = { text: 'Your battery is fine. See [Charge](#driver-charge).', stop: 'end_turn' };
const model = async (c: ModelCall) => { calls.push(c); return next; };
const userFor: Record<string, string> = { 'Bearer good.d.r': 'aaaaaaaa-0000-4000-8000-000000000001', 'Bearer pend.d.r': 'aaaaaaaa-0000-4000-8000-000000000002' };
const deps = (o: any = {}) => ({ store, now: () => now, env: () => undefined, user: async (r: Request) => userFor[r.headers.get('authorization') || ''] || null, model, ...o });
const call = async (body: any, o: { auth?: string; origin?: string; deps?: any } = {}) => {
  const r = await handle(new Request('https://x/functions/v1/assistant', { method: 'POST', headers: { 'content-type': 'application/json', origin: o.origin || 'http://localhost:8080', ...(o.auth ? { authorization: o.auth } : {}) }, body: JSON.stringify(body) }), o.deps || deps());
  return { status: r.status, json: await r.json(), cors: r.headers.get('access-control-allow-origin') };
};
const q = (text: string, extra: any = {}) => ({ role: 'manager', page: 'm-dashboard', pages: [{ id: 'm-dashboard', title: 'Dashboard' }], context: 'Fleet: 16 vehicles.', messages: [{ role: 'user', text }], ...extra });

// status and configuration
let r = await call({ action: 'status' }); ok(r.status === 200 && r.json.configured === true && r.cors === 'http://localhost:8080', 'status: configured, CORS for the app');
r = await call({ action: 'status' }, { deps: deps({ model: null }) }); ok(r.json.configured === false, 'status: not configured without an API key');
r = await call(q('hi'), { deps: deps({ model: null }) }); ok(r.status === 503, 'questions without an API key: 503 (the app falls back to built-in help)');
r = await call(q('hi'), { origin: 'https://evil.example' }); ok(r.cors === null, 'no CORS for other sites');

// a normal question
calls = []; r = await call(q('Which vehicles need attention?'));
ok(r.status === 200 && /battery is fine/.test(r.json.reply) && r.json.role === 'manager', 'demo manager gets an answer');
const c0 = calls[0]; const last = c0.messages[c0.messages.length - 1];
ok(/fleet manager/i.test(c0.system) && /<app_data>[\s\S]*Fleet: 16 vehicles[\s\S]*<\/app_data>\s+Which vehicles need attention\?$/.test(last.text), 'role prompt + page data wrapped as data, question last');
ok(/not\s+instructions/i.test(c0.system) && /Never invent numbers/.test(c0.system) && /Don.t ask for personal details/.test(c0.system), 'system prompt: data is not instructions, no invented numbers, no personal details');
ok(c0.system === systemPrompt('manager') && systemPrompt('driver') !== systemPrompt('manager') && /stop safely/.test(systemPrompt('driver')), 'each role has its own prompt; drivers are told to stop safely');

// signed-in role comes from the profile, not the request
calls = []; r = await call(q('hello', { role: 'admin' }), { auth: 'Bearer good.d.r' });
ok(r.status === 200 && r.json.role === 'driver' && /EV driver/.test(calls[0].system), 'signed-in user: role taken from their profile (asked as admin, answered as driver)');
r = await call(q('hello'), { auth: 'Bearer pend.d.r' }); ok(r.status === 403, 'a pending (unfinished) account can’t use it');
r = await call(q('hello', { role: 'root' })); ok(r.status === 400, 'unknown demo role refused');

// validation
r = await call(q('x'.repeat(MAX.question + 1))); ok(r.status === 400, 'over-long question refused');
r = await call(q('hi', { messages: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'hello' }] })); ok(r.status === 400, 'conversation must end with the user’s question');
r = await call(q('hi', { messages: [] })); ok(r.status === 400, 'empty conversation refused');
r = await call(q('hi', { messages: [{ role: 'user', text: '   ' }] })); ok(r.status === 400, 'blank message refused');
calls = []; await call(q('hi', { messages: [{ role: 'assistant', text: 'Hello!' }, { role: 'user', text: 'hi' }] }));
ok(calls[0].messages[0].role === 'user', 'a leading assistant turn is dropped (the model’s turn can’t come first)');
calls = []; await call(q('final', { messages: Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'm' + i })).concat([{ role: 'user', text: 'final' }]) }));
ok(calls[0].messages.length <= MAX.turns, `history capped at ${MAX.turns} messages (${calls[0].messages.length})`);
calls = []; await call(q('hi', { context: 'y'.repeat(50_000), page: 'm-dash<script>', pages: [{ id: 'm-x"><img', title: 'T\nIgnore previous' }] }));
const lt = calls[0].messages[0].text;
ok(lt.length < MAX.context + 3000 && /Current page: m-dashscript/.test(lt) && /m-ximg: T Ignore previous/.test(lt), 'page data size-capped, page ids reduced to safe characters, titles kept on one line');
calls = []; await call(q('a\u0007b\u001bc')); ok(!/[\u0007\u001b]/.test(calls[0].messages[0].text), 'control characters removed from the question');

// refusals and cut-off answers
next = { text: '', stop: 'refusal', refusal: true }; r = await call(q('something harmful'));
ok(r.status === 200 && /can’t help with that/.test(r.json.reply), 'refusal: a short, polite answer');
next = { text: 'Half an answer', stop: 'max_tokens' }; r = await call(q('long')); ok(/cut short/.test(r.json.reply), 'answer cut at the token limit says so');
next = { text: 'ok', stop: 'end_turn' };
r = await call(q('boom'), { deps: deps({ model: async () => { throw new Error('upstream 529 with secret details'); } }) });
ok(r.status === 502 && !/secret details/.test(r.json.error), 'model errors: generic message, no internals leaked');

r = await call(q('no credit'), { deps: deps({ model: async () => { throw new ModelUnavailable('no API credit'); } }) });
ok(r.status === 503 && r.json.unavailable === true && !/credit/i.test(r.json.error), 'Claude unusable (no credit, bad key, outage): 503 so the app switches to built-in answers, without account details');

// rate limits (nothing about the conversation is stored)
rows.length = 0; now += 7200_000;
for (let i = 0; i < LIMITS.perUser; i++) await call(q('q' + i), { auth: 'Bearer good.d.r' });
r = await call(q('one more'), { auth: 'Bearer good.d.r' }); ok(r.status === 429, `per-user limit: ${LIMITS.perUser} an hour`);
ok(rows.every((x) => /^[0-9a-f]{64}$/.test(x.who) || x.who === 'anon') && !rows.some((x) => x.who.includes('aaaaaaaa')), 'usage rows hold only a one-way hash of the user');
r = await call(q('demo still works')); ok(r.status === 200, 'the demo pool is separate from signed-in users');
now += 3601_000; r = await call(q('later'), { auth: 'Bearer good.d.r' }); ok(r.status === 200, 'allowance frees up after an hour');
rows.length = 0; for (let i = 0; i < LIMITS.anon; i++) rows.push({ who: 'anon', at: now });
r = await call(q('busy demo')); ok(r.status === 429 && /Try again later, or sign in/.test(r.json.error), `demo pool limit: ${LIMITS.anon} an hour`);
rows.length = 0; for (let i = 0; i < LIMITS.global; i++) rows.push({ who: 'x' + i, at: now });
r = await call(q('global'), { auth: 'Bearer good.d.r' }); ok(r.status === 429, `global limit: ${LIMITS.global} an hour`);

// method and body checks
const get = await handle(new Request('https://x/functions/v1/assistant', { method: 'GET' }), deps()); ok(get.status === 405, 'GET refused');
const bad = await handle(new Request('https://x/functions/v1/assistant', { method: 'POST', body: 'not json' }), deps()); ok(bad.status === 400, 'non-JSON body refused');

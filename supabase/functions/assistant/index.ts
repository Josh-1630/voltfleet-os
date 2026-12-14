// Supabase Edge Function entry point for the VoltFleet assistant (deploy with verify_jwt off: the demo is public, and
// signed-in users are checked below with Supabase Auth).
// Secret (Supabase -> Edge Functions -> Secrets): ANTHROPIC_API_KEY. Without it the function answers 503 and the app
// falls back to its built-in offline help.
// Optional settings: ASSISTANT_MODEL (default claude-haiku-5-5: fast and low-cost for short chat answers; e.g.
// claude-sonnet-5-5 or claude-opus-5-5 for harder questions), ASSISTANT_EFFORT (default low),
// ALLOWED_ORIGINS.
import postgres from 'npm:postgres@3.4.5';
import Anthropic from 'npm:@anthropic-ai/sdk@1.15.0';
import { handle, ModelUnavailable, type ModelCall, type ModelResult, type Store } from './handler.ts';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 3, idle_timeout: 20 });
let tidyAt = 0;

const store: Store = {
  async count(sinceMs, who) {
    const [r] = who
      ? await sql`select count(*)::int as n from private.assistant_usage where at > ${new Date(sinceMs)} and who = ${who}`
      : await sql`select count(*)::int as n from private.assistant_usage where at > ${new Date(sinceMs)}`;
    return r.n;
  },
  async record(who) {
    await sql`insert into private.assistant_usage (who) values (${who})`;
    const t = Date.now(); if (t - tidyAt > 3_600_000) { tidyAt = t; sql`delete from private.assistant_usage where at < now() - interval '2 days'`.then(() => {}, () => {}); }
  },
  async roleOf(userId) { const [r] = await sql`select role from public.profiles where id = ${userId}`; return r ? r.role : null; },
};

// The Supabase user behind "Authorization: Bearer <access token>", checked with the project's own Auth server
// (same check as the smartcar and ocpp functions). Anything else is the anonymous demo.
async function sessionUser(req: Request): Promise<string | null> {
  const m = /^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(req.headers.get('authorization') || '');
  const base = Deno.env.get('SUPABASE_URL'); const key = Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || '';
  if (!m || !base || !key) return null;
  try { const p = JSON.parse(atob(m[1].split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); if (!p || p.role !== 'authenticated' || typeof p.sub !== 'string') return null; } catch { return null; }
  try {
    const r = await fetch(base.replace(/\/$/, '') + '/auth/v1/user', { headers: { Authorization: 'Bearer ' + m[1], apikey: key } });
    if (!r.ok) return null; const u = await r.json();
    return u && typeof u.id === 'string' && /^[0-9a-f-]{36}$/i.test(u.id) ? u.id : null;
  } catch { return null; }
}

// The key is read on every request, so adding or changing the secret takes effect without a redeploy (a running
// worker keeps the environment it started with only for values read once at start-up).
let client: Anthropic | null = null; let clientKey = '';
function getClient(): Anthropic | null {
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY') || '';
  if (!apiKey) { client = null; clientKey = ''; return null; }
  if (!client || apiKey !== clientKey) { client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 }); clientKey = apiKey; }
  return client;
}
const MODEL = Deno.env.get('ASSISTANT_MODEL') || 'claude-haiku-5-5';
// Server-side refusal fallback exists for Opus, Sonnet 5.5 and Fable models, not for Haiku.
const FALLBACK = !/haiku/i.test(MODEL);
const EFFORT = (Deno.env.get('ASSISTANT_EFFORT') || 'low') as 'low' | 'medium' | 'high';

async function callModel(call: ModelCall): Promise<ModelResult> {
  const params: any = {
    model: MODEL,
    max_tokens: 8000,
    output_config: { effort: EFFORT },
    system: call.system,
    messages: call.messages.map((m) => ({ role: m.role, content: m.text })),
  };
  let res: any;
  try {
    // On models that support it, a server-side fallback re-runs a request declined by a safety classifier on a suitable
    // fallback model inside the same call. Haiku has none: a refusal comes back as stop_reason "refusal" (handled).
    res = FALLBACK
      ? await getClient()!.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
      : await getClient()!.messages.create(params);
  } catch (e) {
    // Account-level problems (no credit, bad or revoked key, permission) and provider outages: switch the app to its
    // built-in answers. Other errors (bad request from us, rate limit) stay ordinary errors.
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new ModelUnavailable(`${e.status} ${e.message}`);
    if (e instanceof Anthropic.BadRequestError && /credit balance|billing|plans & billing/i.test(e.message)) throw new ModelUnavailable('no API credit');
    if (e instanceof Anthropic.InternalServerError || e instanceof Anthropic.APIConnectionError) throw new ModelUnavailable(e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : 'connection');
    throw e;
  }
  const text = res.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n');
  return { text, stop: String(res.stop_reason), refusal: res.stop_reason === 'refusal' };
}

Deno.serve((req) => handle(req, {
  store, now: Date.now, env: (k) => Deno.env.get(k), user: sessionUser,
  model: getClient() ? callModel : null,
}));

-- VoltFleet assistant (supabase/functions/assistant): rate-limit counter only. Conversations are never stored.
-- `who` is a one-way hash of the signed-in user ('anon' for the public demo); rows older than 2 days are deleted by the
-- function. Private schema: not reachable through the public API. Safe to re-run.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.assistant_usage (
  id bigserial primary key,
  who text not null,
  at timestamptz not null default now()
);
create index if not exists assistant_usage_at_idx on private.assistant_usage (at);
create index if not exists assistant_usage_who_at_idx on private.assistant_usage (who, at);
revoke all on private.assistant_usage from public, anon, authenticated;

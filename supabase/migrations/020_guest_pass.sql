-- ═══════════════════════════════════════════════════════════════
-- 020 — Guest pass (KEY-G1, owner-approved 2026-11-05; BUDGET MODEL,
-- owner change 2026-11-05 18:50 — supersedes the original daily-cap draft)
--
-- A DELIBERATE, NARROW exception to BYOK: a small set of StoryTown-created
-- guest test accounts (guest1@storytown.us…, made by Axon with the admin
-- API) use StoryTown-PROVIDED AI keys instead of bringing their own. Every
-- other user is completely unaffected — BYOK stays exactly as-is for real
-- accounts.
--
-- guest_passes      one row per guest user. `active=false` turns a guest
--                   off without deleting history. `budget_cents` is a
--                   running allowance that lasts until the owner tops it
--                   up (NOT a daily reset) — `spent_cents` is the running
--                   total against it.
-- guest_spend_log   append-only history of every change to spent_cents:
--                   one row per AI call (`kind='usage'`) and per admin
--                   top-up/toggle (`kind='admin'`). Never deleted.
-- guest_keys        the StoryTown-OWNED AI provider keys guests use,
--                   entered by the owner in the admin API (NOT a Vercel
--                   env var). `key_cipher` is AES-256-GCM ciphertext —
--                   see src/lib/studio-bridge/guest-pass.ts for the only
--                   code that reads/writes it. NO client policies at all;
--                   only the service role (server-side) ever touches it.
--
-- RLS: a guest user may SELECT only their OWN guest_passes/guest_spend_log
-- rows (so /api/guest-pass can show "X of Y used"). guest_keys has RLS
-- enabled with NO policies — effectively service-role-only, since Supabase
-- RLS denies everything with no matching policy.
--
-- Safe to run twice. NOT applied by the app — Axon hands this to the owner
-- to run in the Supabase SQL editor.
-- ═══════════════════════════════════════════════════════════════

create table if not exists guest_passes (
    user_id       uuid primary key references auth.users(id) on delete cascade,
    label         text not null default 'Guest',
    active        boolean not null default true,
    budget_cents  int not null default 2000,
    spent_cents   int not null default 0,
    created_at    timestamptz not null default now()
);

alter table guest_passes enable row level security;

drop policy if exists "guest passes: read own" on guest_passes;
create policy "guest passes: read own"
    on guest_passes for select
    using (auth.uid() = user_id);

-- No insert/update/delete policy — owner/admin only (service role bypasses RLS).

create table if not exists guest_spend_log (
    id        bigint generated always as identity primary key,
    user_id   uuid references auth.users(id) on delete cascade,
    at        timestamptz not null default now(),
    cents     int not null,
    kind      text not null check (kind in ('usage', 'admin')),
    -- KEY-G1b: admin events not tied to one guest (setKey/removeKey touch the
    -- shared guest_keys table, not a user row) carry the provider name instead.
    provider  text
);

-- KEY-G1b: user_id is NULL for a global key-admin event (setKey/removeKey).
alter table guest_spend_log alter column user_id drop not null;
alter table guest_spend_log add column if not exists provider text;

create index if not exists idx_guest_spend_log_user on guest_spend_log(user_id, at desc);

alter table guest_spend_log enable row level security;

drop policy if exists "guest spend log: read own" on guest_spend_log;
create policy "guest spend log: read own"
    on guest_spend_log for select
    using (auth.uid() = user_id);

-- No insert/update/delete policy — only the server's service-role client writes this table.

create table if not exists guest_keys (
    provider    text primary key,
    key_cipher  text not null,
    -- KEY-G1b: last 4 of the REAL key (the admin API used to mask the CIPHERTEXT's
    -- last 4, which has nothing to do with the real key — fixed here).
    key_last4   text,
    updated_at  timestamptz not null default now()
);

alter table guest_keys add column if not exists key_last4 text;

alter table guest_keys enable row level security;
-- Deliberately NO policies at all — RLS denies every row to every non-service-role
-- caller, including SELECT. Only src/lib/studio-bridge/guest-pass.ts (service role,
-- after decrypting with GUEST_KEYS_SECRET) and the owner-only admin API ever touch it.

-- ─── KEY-G1b: atomic spend accounting ───────────────────────────────────────
-- meterGuestCost() (guest-pass.ts) calls this via .rpc() instead of a
-- read-then-write SELECT+UPDATE — one update, one log insert, no race.
create or replace function guest_add_spend(p_user uuid, p_cents int)
returns void language plpgsql security definer set search_path = public as $$
begin
    update guest_passes set spent_cents = spent_cents + p_cents where user_id = p_user;
    insert into guest_spend_log (user_id, cents, kind) values (p_user, p_cents, 'usage');
end $$;

revoke all on function guest_add_spend(uuid, int) from public, anon, authenticated;
grant execute on function guest_add_spend(uuid, int) to service_role;

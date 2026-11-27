-- ═══════════════════════════════════════════════════════════════
-- 017: AD metrics — NUMBERS about every AD model call and job, every user
--
-- AD-O1a (owner-approved 2026-11-05), step 0 of the memory plan
-- (internal/ad-memory-design-2026-11-05.md §10). Read by the owner-only
-- report page (AD-O1b): prompt size by part and page, cost before/after
-- the provider's cache, job length/outcome, honesty catches, verdicts,
-- "I already told you" repeats, and (later) memory.
--
-- PRIVACY (hard rule): numbers, ids and fixed words only. NEVER any text —
-- no messages, replies, notes, tool arguments or titles. The app checks every
-- payload key against an allow-list (src/lib/assistant-director/ad-metrics.ts)
-- before it is written.
--
-- Rows:
--   model-call    one per AD model call (written by /api/chat/open-thought)
--   job-end       one per AD job (a director message's whole run)
--   honesty-catch one per honesty-check catch (the rule id only)
--   verdict       Good / Not right on a reply ({good: bool})
--   repeat        the director's message looked like a repeat (rule id only)
--   memory        reserved for the memory work (not written yet)
--
-- Append-only: each user inserts and reads only their own rows (RLS).
-- Run in: Supabase Dashboard → SQL Editor → New query → paste → Run.
-- Safe to run twice.
-- ═══════════════════════════════════════════════════════════════

create table if not exists ad_metrics (
    id          uuid primary key default gen_random_uuid(),
    user_id     uuid not null references auth.users(id) on delete cascade,
    created_at  timestamptz not null default now(),
    project_id  text,
    job_id      text,
    kind        text not null check (kind in (
                    'model-call', 'job-end', 'honesty-catch', 'verdict', 'repeat', 'memory')),
    page        text,
    payload     jsonb not null default '{}'
);

create index if not exists idx_ad_metrics_created      on ad_metrics(created_at desc);
create index if not exists idx_ad_metrics_user_created on ad_metrics(user_id, created_at desc);
create index if not exists idx_ad_metrics_kind_created on ad_metrics(kind, created_at desc);

alter table ad_metrics enable row level security;

drop policy if exists "ad metrics: insert own" on ad_metrics;
create policy "ad metrics: insert own"
    on ad_metrics for insert
    with check (auth.uid() = user_id);

drop policy if exists "ad metrics: read own" on ad_metrics;
create policy "ad metrics: read own"
    on ad_metrics for select
    using (auth.uid() = user_id);

-- No update / delete policies: append-only from the app.

-- ═══════════════════════════════════════════════════════════════
-- 005: AD sessions — the AD's experience record (research zone)
--
-- docs/research/environment-spec.md §6 + §9.1, docs/design/ad-recorder-and-reading.md.
-- One row per event in an AD session: the director's messages, the AD's
-- replies (with the exact model + tokens used), every tool step (what the
-- AD did, what actually landed, the ids it made), approvals, the
-- director's verdicts (Good / Wrong + why), and later edits the director
-- made anywhere in the app to something the AD made (linked by id).
--
-- NOT the old `directing_signals` table (a shot-list watcher that can't
-- tell who changed what or why).
--
-- Append-only: rows are never updated or deleted by the app.
-- Each user reads/writes only their own rows (RLS).
--
-- Run in: Supabase Dashboard → SQL Editor → New query → paste → Run.
-- Safe to run twice.
-- ═══════════════════════════════════════════════════════════════

create table if not exists ad_session_events (
    id          uuid primary key,
    user_id     uuid not null references auth.users(id) on delete cascade,
    session_id  uuid not null,
    project_id  text,
    seq         int  not null,
    kind        text not null check (kind in (
                    'session-start', 'director-message', 'document-dropped', 'ad-reply',
                    'tool-step', 'approval', 'verdict', 'director-edit')),
    source      text not null check (source in (
                    'director-chat', 'axon-mcp-live', 'axon-mcp-offline', 'test')),
    payload     jsonb not null default '{}',
    client_at   timestamptz not null,
    created_at  timestamptz not null default now(),
    unique (session_id, seq)
);

create index if not exists idx_ad_events_user    on ad_session_events(user_id, created_at desc);
create index if not exists idx_ad_events_session on ad_session_events(session_id, seq);
create index if not exists idx_ad_events_kind    on ad_session_events(kind);

alter table ad_session_events enable row level security;

drop policy if exists "ad events: insert own" on ad_session_events;
create policy "ad events: insert own"
    on ad_session_events for insert
    with check (auth.uid() = user_id);

drop policy if exists "ad events: read own" on ad_session_events;
create policy "ad events: read own"
    on ad_session_events for select
    using (auth.uid() = user_id);

-- No update / delete policies: append-only from the app.

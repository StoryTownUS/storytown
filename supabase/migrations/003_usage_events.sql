-- ═══════════════════════════════════════════════════════════════
-- 003: Usage Events — Per-User AI Spend Tracking
--
-- Source of truth for all AI generation costs. Written server-side
-- by respondWithUsage / recordAICall after each generation completes.
-- Read by the client Usage tab via RLS-scoped queries.
--
-- Run in Supabase SQL Editor (Dashboard > SQL Editor)
-- ═══════════════════════════════════════════════════════════════

create table if not exists usage_events (
    id          uuid primary key default gen_random_uuid(),
    user_id     uuid references auth.users(id) on delete cascade not null,
    created_at  timestamptz not null default now(),

    -- What kind of generation: text | image | video | audio
    channel     text not null check (channel in ('text', 'image', 'video', 'audio')),

    -- Product-level intent (e.g. 'storyboard-image', 'hero-image', 'video-generation')
    task        text not null default 'general',

    -- Provider & model identifiers
    provider    text not null,
    model       text,

    -- Performance
    latency_ms  integer default 0,

    -- Quantity (images per batch, tokens, seconds of video, etc.)
    units       integer default 1,

    -- Estimated cost in USD (label as "Est." in UI)
    est_cost    numeric(12,6) default 0,

    -- Result
    success     boolean default true,
    error       text,

    -- Optional: which project triggered this call
    project_id  text
);

-- ── RLS: users can only read/insert/update/delete their own rows ──
alter table usage_events enable row level security;

create policy "Users manage own usage" on usage_events
    for all using (auth.uid() = user_id);

-- ── Indexes for dashboard performance ──
-- Primary: fetch recent events for a user (Usage tab timeline)
create index if not exists idx_usage_user_created
    on usage_events(user_id, created_at desc);

-- Secondary: filter by channel (tab switching)
create index if not exists idx_usage_user_channel
    on usage_events(user_id, channel);

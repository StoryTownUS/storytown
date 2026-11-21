-- ═══════════════════════════════════════════════════════════════
-- Story Town — Database Schema for Companion App
-- Run this in Supabase SQL Editor (Dashboard > SQL Editor)
-- ═══════════════════════════════════════════════════════════════

-- ── Projects ──────────────────────────────────────────────────
-- Synced between desktop and mobile
create table if not exists projects (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references auth.users(id) on delete cascade not null,
    title text not null default 'Untitled Project',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    metadata jsonb default '{}'::jsonb,
    -- Wizard/pipeline state snapshot for desktop restore
    wizard_state jsonb default null,
    -- Bible data snapshot
    bible_data jsonb default null
);

-- RLS: users can only see their own projects
alter table projects enable row level security;
create policy "Users see own projects" on projects
    for all using (auth.uid() = user_id);

-- Auto-update updated_at
create or replace function update_updated_at()
returns trigger as $$
begin
    new.updated_at = now();
    return new;
end;
$$ language plpgsql;

create trigger projects_updated_at
    before update on projects
    for each row execute function update_updated_at();

-- ── Commits ───────────────────────────────────────────────────
-- Idempotent thought captures from mobile or desktop
create table if not exists commits (
    id uuid primary key,  -- client-generated uuid for idempotency
    project_id uuid references projects(id) on delete cascade not null,
    user_id uuid references auth.users(id) on delete cascade not null,
    created_at timestamptz not null default now(),
    source text not null check (source in ('mobile', 'desktop')),
    type text not null check (type in ('beat', 'character', 'location', 'prop', 'note')),
    payload jsonb not null,
    conversation_ref uuid default null
);

-- RLS
alter table commits enable row level security;
create policy "Users see own commits" on commits
    for all using (auth.uid() = user_id);

-- Index for fast project-scoped queries
create index if not exists idx_commits_project on commits(project_id, created_at desc);

-- ── Messages ──────────────────────────────────────────────────
-- Open Thought conversation history (append-only)
create table if not exists ot_messages (
    id uuid primary key default gen_random_uuid(),
    project_id uuid references projects(id) on delete cascade not null,
    user_id uuid references auth.users(id) on delete cascade not null,
    role text not null check (role in ('user', 'assistant')),
    content text not null,
    created_at timestamptz not null default now(),
    source text not null default 'desktop' check (source in ('mobile', 'desktop')),
    detected_structure jsonb default null
);

-- RLS
alter table ot_messages enable row level security;
create policy "Users see own messages" on ot_messages
    for all using (auth.uid() = user_id);

-- Index for conversation retrieval
create index if not exists idx_messages_project on ot_messages(project_id, created_at asc);

-- ── User Tiers (already exists, but ensure it's here) ────────
create table if not exists user_tiers (
    id uuid primary key references auth.users(id) on delete cascade,
    tier text not null default 'free' check (tier in ('free', 'pro', 'solo', 'studio')),
    created_at timestamptz not null default now()
);

alter table user_tiers enable row level security;
create policy "Users see own tier" on user_tiers
    for select using (auth.uid() = id);

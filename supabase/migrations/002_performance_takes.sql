-- ═══════════════════════════════════════════════════════════════
-- Performance Capture — Tables for takes + context sync
-- ═══════════════════════════════════════════════════════════════

-- ─── Performance Takes ────────────────────────────────────────
-- Each row = one recorded performance from the phone camera.

create table if not exists palace_takes (
    id uuid default gen_random_uuid() primary key,
    user_id uuid references auth.users(id) on delete cascade not null,
    project_id text not null,
    scene_id text,
    shot_id text,
    take_number int not null default 1,
    video_url text not null,                    -- Supabase Storage URL
    duration_sec float,
    is_selected boolean default false,
    status text default 'captured',             -- captured | uploading | uploaded | selected | transferred
    metadata jsonb default '{}',                -- extensible: poseAnchor, facialState, etc.
    created_at timestamptz default now()
);

create index if not exists idx_takes_user_project on palace_takes(user_id, project_id);
create index if not exists idx_takes_project_shot on palace_takes(project_id, shot_id);
create index if not exists idx_takes_selected on palace_takes(project_id, shot_id, is_selected) where is_selected = true;

-- ─── Active Context (Desktop → Phone sync) ───────────────────
-- One row per user+project. Upserted by desktop, read by phone.
-- Expires after 10 minutes (phone checks updated_at).

create table if not exists palace_context (
    id uuid default gen_random_uuid() primary key,
    user_id uuid references auth.users(id) on delete cascade not null,
    project_id text not null,
    scene_id text,
    shot_id text,
    scene_name text,
    shot_label text,
    updated_at timestamptz default now(),
    unique(user_id, project_id)
);

create index if not exists idx_context_user_project on palace_context(user_id, project_id);

-- ─── Row Level Security ───────────────────────────────────────

alter table palace_takes enable row level security;
alter table palace_context enable row level security;

create policy "Users manage own takes"
    on palace_takes for all
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

create policy "Users manage own context"
    on palace_context for all
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

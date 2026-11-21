-- ═══════════════════════════════════════════════════════════════
-- MemPalace — Supabase pgvector migration
-- Story Town Directing Intelligence persistence layer
-- ═══════════════════════════════════════════════════════════════

-- Enable pgvector extension
create extension if not exists vector with schema extensions;

-- ─── Palace Memories ───────────────────────────────────────────
-- Every meaningful creative decision, structured and embedded.

create table if not exists palace_memories (
    id uuid default gen_random_uuid() primary key,
    user_id uuid references auth.users(id) on delete cascade not null,
    project_id text not null,
    event_type text not null,              -- 'shot_accept', 'shot_reject', etc.
    hall text not null default 'hall_decisions',  -- 'hall_decisions', 'hall_rejections', 'hall_style'
    room text,                              -- 'scene-abc123', 'framing-choice'
    content text not null,                  -- structured, human-readable decision text
    embedding vector(768),                  -- Google text-embedding-004 (nullable: stored without if no key)
    metadata jsonb default '{}',            -- scene_id, shot_id, character_id, phase, etc.
    created_at timestamptz default now()
);

-- Performance indexes
create index if not exists idx_palace_user_project on palace_memories(user_id, project_id);
create index if not exists idx_palace_hall on palace_memories(hall);
create index if not exists idx_palace_created on palace_memories(created_at desc);
create index if not exists idx_palace_embedding on palace_memories
    using ivfflat (embedding vector_cosine_ops) with (lists = 50);

-- ─── Palace Triples (Knowledge Graph) ─────────────────────────
-- Entity relationships: "Character A → antagonist_of → Character B"

create table if not exists palace_triples (
    id uuid default gen_random_uuid() primary key,
    user_id uuid references auth.users(id) on delete cascade not null,
    subject text not null,
    predicate text not null,
    obj text not null,
    valid_from timestamptz,
    valid_until timestamptz,
    created_at timestamptz default now()
);

create index if not exists idx_triples_subject on palace_triples(subject);
create index if not exists idx_triples_user on palace_triples(user_id);

-- ─── Row Level Security ───────────────────────────────────────

alter table palace_memories enable row level security;
alter table palace_triples enable row level security;

-- Users can only see/write their own memories
create policy "Users manage own memories"
    on palace_memories for all
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

-- Users can only see/write their own triples
create policy "Users manage own triples"
    on palace_triples for all
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

-- ─── Semantic Search RPC ──────────────────────────────────────
-- Called from /api/palace/search for pgvector cosine similarity

create or replace function match_palace_memories(
    query_embedding vector(768),
    match_count int default 5,
    p_user_id uuid default null,
    p_project_id text default null,
    p_hall text default null
)
returns table (
    id uuid,
    content text,
    metadata jsonb,
    similarity float
)
language plpgsql
as $$
begin
    return query
    select
        pm.id,
        pm.content,
        pm.metadata,
        1 - (pm.embedding <=> query_embedding) as similarity
    from palace_memories pm
    where pm.embedding is not null
        and (p_user_id is null or pm.user_id = p_user_id)
        and (p_project_id is null or pm.project_id = p_project_id)
        and (p_hall is null or pm.hall = p_hall)
    order by pm.embedding <=> query_embedding
    limit match_count;
end;
$$;

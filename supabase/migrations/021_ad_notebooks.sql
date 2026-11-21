-- ═══════════════════════════════════════════════════════════════
-- 021 — The AD's notebooks (AD-M2a, owner GO 2026-11-05)
-- internal/ad-memory-design-2026-11-05.md §1, §3, §10.
-- (020 is the guest pass migration from another branch, so this is 021.)
--
-- ad_notebook_lines  one saved line of one notebook:
--   notebook 'director'     the director sheet: the director's standing preferences,
--                           seen by every AD personality (no project, no persona).
--   notebook 'personality'  one AD personality's own notes, across all projects
--                           (persona_id set, no project).
--   notebook 'production'   the production book of one project, kept when the
--                           personality switches (project_id set, no persona).
--   author  'ad'        the AD saved it on its own (production book, its notes)
--           'director'  the director saved it, or said Yes to the AD's proposal
--                       (every director-sheet line the AD proposed lands as 'director')
--           'tidy'      written by the tidy pass (M3, later)
--   archived_at null = live (sent to the AD, counts toward the size limit);
--   set = moved to the archive (Undo, forgetLine). Never deleted by the app.
--
-- The size limits (director 4,000 · personality 3,000 · production 8,000 chars of
-- live lines) are enforced by the app (ad-notebooks.ts NOTEBOOK_LIMITS), which
-- refuses a save that would overflow, loudly. The text check below is only a
-- backstop against a runaway row.
--
-- RLS: each user reads/writes only their own rows (select / insert / update).
-- No delete policy yet: delete-all comes with the Settings → Memory panel (M2b).
--
-- Safe to run twice. NOT applied by the app — run it in the Supabase SQL editor.
-- ═══════════════════════════════════════════════════════════════

create table if not exists ad_notebook_lines (
    id           uuid primary key default gen_random_uuid(),
    user_id      uuid not null references auth.users(id) on delete cascade,
    notebook     text not null check (notebook in ('director', 'personality', 'production')),
    project_id   text null,
    persona_id   text null,
    text         text not null check (char_length(text) between 1 and 8000),
    author       text not null check (author in ('director', 'ad', 'tidy')),
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    archived_at  timestamptz null,
    -- Each notebook keys on exactly its own owner: production → project, personality → persona.
    constraint ad_notebook_lines_scope check (
        (notebook = 'director' and project_id is null and persona_id is null)
        or (notebook = 'personality' and project_id is null and persona_id is not null)
        or (notebook = 'production' and project_id is not null and persona_id is null)
    )
);

create index if not exists idx_ad_notebook_lines_director
    on ad_notebook_lines(user_id, notebook, archived_at);
create index if not exists idx_ad_notebook_lines_production
    on ad_notebook_lines(user_id, notebook, project_id, archived_at);
create index if not exists idx_ad_notebook_lines_personality
    on ad_notebook_lines(user_id, notebook, persona_id, archived_at);

alter table ad_notebook_lines enable row level security;

drop policy if exists "ad notebook lines: read own" on ad_notebook_lines;
create policy "ad notebook lines: read own"
    on ad_notebook_lines for select
    using (auth.uid() = user_id);

drop policy if exists "ad notebook lines: insert own" on ad_notebook_lines;
create policy "ad notebook lines: insert own"
    on ad_notebook_lines for insert
    with check (auth.uid() = user_id);

drop policy if exists "ad notebook lines: update own" on ad_notebook_lines;
create policy "ad notebook lines: update own"
    on ad_notebook_lines for update
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

-- updated_at follows every change (an archive, a later edit from the Settings panel).
create or replace function ad_notebook_lines_touch()
returns trigger
language plpgsql
as $$
begin
    new.updated_at := now();
    return new;
end;
$$;

drop trigger if exists ad_notebook_lines_touch on ad_notebook_lines;
create trigger ad_notebook_lines_touch
    before update on ad_notebook_lines
    for each row execute function ad_notebook_lines_touch();

-- No delete policy on ad_notebook_lines (see header).

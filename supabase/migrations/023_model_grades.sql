-- 023 · model_grades — the owner's score / note / ★ Recommended per tool (BRIDGE-S10 · 10a).
-- The Models tab on /observability writes these through /api/observability/models (owner check
-- first, then the service-role client). Studio-wide: the ★ is the owner's pick for everyone.
-- The OWNER runs this migration (never a bot). Until it runs, the tab shows the grid without scores.

create table if not exists public.model_grades (
    tool         text        not null,               -- a Bridge capability ('text-to-video')
    model_key    text        not null,               -- the grid's identity slug ('veo-3-1-standard')
    score        smallint    null check (score between 1 and 5),
    note         text        null,
    recommended  boolean     not null default false,
    updated_by   uuid        null,
    updated_at   timestamptz not null default now(),
    primary key (tool, model_key)
);

-- One ★ Recommended per tool.
create unique index if not exists model_grades_one_recommended_per_tool
    on public.model_grades (tool) where recommended;

alter table public.model_grades enable row level security;

-- Signed-in users may read (menus + the AD will order by ★ / score later).
drop policy if exists model_grades_select_authenticated on public.model_grades;
create policy model_grades_select_authenticated on public.model_grades
    for select to authenticated using (true);

-- No insert / update / delete policies: only the server (service role, after the owner check) writes.

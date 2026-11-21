-- ═══════════════════════════════════════════════════════════════
-- 019 — AD chat in the cloud (AD-M1, owner-approved 2026-11-05)
-- internal/ad-memory-design-2026-11-05.md §2.
--
-- ad_chat_turns      every message of the Assistant Director chat, one row each,
--                    per user + project, numbered by `seq` (its place in the chat).
--                    `turn` = the whole chat entry as the app keeps it (jsonb).
--                    archived_at null = in the current panel; set = moved to the
--                    archive by "Clear conversation" (nothing is deleted).
-- ad_chat_summaries  the app-written summary of the older part of the chat
--                    (what the AD is sent instead of the old messages).
--
-- RLS: each user reads/writes only their own rows. Turns: select / insert /
-- update (update may ONLY change archived_at — enforced by a trigger).
-- No delete policy: a real delete comes with the Settings → Memory panel later.
--
-- Safe to run twice. NOT applied by the app — run it in the Supabase SQL editor.
-- ═══════════════════════════════════════════════════════════════

create table if not exists ad_chat_turns (
    id           uuid primary key default gen_random_uuid(),
    user_id      uuid not null references auth.users(id) on delete cascade,
    project_id   text not null,
    seq          bigint not null,
    created_at   timestamptz not null default now(),
    role         text not null check (role in ('user', 'assistant')),
    hidden       boolean not null default false,
    turn         jsonb not null,
    archived_at  timestamptz null,
    constraint ad_chat_turns_user_project_seq unique (user_id, project_id, seq)
);

create index if not exists idx_ad_chat_turns_panel
    on ad_chat_turns(user_id, project_id, archived_at, seq desc);

alter table ad_chat_turns enable row level security;

drop policy if exists "ad chat turns: read own" on ad_chat_turns;
create policy "ad chat turns: read own"
    on ad_chat_turns for select
    using (auth.uid() = user_id);

drop policy if exists "ad chat turns: insert own" on ad_chat_turns;
create policy "ad chat turns: insert own"
    on ad_chat_turns for insert
    with check (auth.uid() = user_id);

drop policy if exists "ad chat turns: archive own" on ad_chat_turns;
create policy "ad chat turns: archive own"
    on ad_chat_turns for update
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

-- An update may only set archived_at (the "Clear conversation" archive). Every other
-- column keeps its value — a message, once saved, is never rewritten by the app.
create or replace function ad_chat_turns_archive_only()
returns trigger
language plpgsql
as $$
begin
    if new.id is distinct from old.id
        or new.user_id is distinct from old.user_id
        or new.project_id is distinct from old.project_id
        or new.seq is distinct from old.seq
        or new.created_at is distinct from old.created_at
        or new.role is distinct from old.role
        or new.hidden is distinct from old.hidden
        or new.turn is distinct from old.turn then
        raise exception 'ad_chat_turns: only archived_at can be changed';
    end if;
    return new;
end;
$$;

drop trigger if exists ad_chat_turns_archive_only on ad_chat_turns;
create trigger ad_chat_turns_archive_only
    before update on ad_chat_turns
    for each row execute function ad_chat_turns_archive_only();

-- No delete policy on ad_chat_turns (see header).

create table if not exists ad_chat_summaries (
    user_id             uuid not null references auth.users(id) on delete cascade,
    project_id          text not null,
    text                text not null,
    covers_through_seq  bigint not null,
    words               int not null default 0,
    updated_at          timestamptz not null default now(),
    primary key (user_id, project_id)
);

alter table ad_chat_summaries enable row level security;

drop policy if exists "ad chat summaries: read own" on ad_chat_summaries;
create policy "ad chat summaries: read own"
    on ad_chat_summaries for select
    using (auth.uid() = user_id);

drop policy if exists "ad chat summaries: insert own" on ad_chat_summaries;
create policy "ad chat summaries: insert own"
    on ad_chat_summaries for insert
    with check (auth.uid() = user_id);

drop policy if exists "ad chat summaries: update own" on ad_chat_summaries;
create policy "ad chat summaries: update own"
    on ad_chat_summaries for update
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

-- No delete policy on ad_chat_summaries (the Settings → Memory panel brings the real delete).

-- ═══════════════════════════════════════════════════════════════
-- 022 · AD memory: delete-all + the proposal answer on a saved chat turn (AD-M2b)
--
-- 1. Settings → Assistant Director → Memory → "Delete all memory" (typed DELETE):
--    a delete-own policy on ad_notebook_lines AND ad_chat_summaries.
--    Without it Supabase deletes nothing and returns no error; the app looks
--    again afterwards and says plainly what is still there.
-- 2. A director-sheet proposal's answer (Added / Not added) is kept with its
--    chat turn, so a reload never shows "Yes · No" again. 019's trigger lets an
--    update change ONLY archived_at; this lets it also change the turn when the
--    ONLY difference is turn.notebookMemo.answer. Every other part of a saved
--    message still can never be rewritten.
--
-- Needs 019_ad_chat.sql and 021_ad_notebooks.sql first.
-- Safe to run twice. NOT applied by the app — run it in the Supabase SQL editor.
-- ═══════════════════════════════════════════════════════════════

drop policy if exists "ad notebook lines: delete own" on ad_notebook_lines;
create policy "ad notebook lines: delete own"
    on ad_notebook_lines for delete
    using (auth.uid() = user_id);

drop policy if exists "ad chat summaries: delete own" on ad_chat_summaries;
create policy "ad chat summaries: delete own"
    on ad_chat_summaries for delete
    using (auth.uid() = user_id);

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
        -- the turn may differ ONLY in its proposal answer ('added' | 'not-added')
        or (new.turn #- '{notebookMemo,answer}') is distinct from (old.turn #- '{notebookMemo,answer}')
        or ((new.turn #> '{notebookMemo,answer}') is not null
            and (new.turn #>> '{notebookMemo,answer}') not in ('added', 'not-added')) then
        raise exception 'ad_chat_turns: only archived_at (or a proposal answer) can be changed';
    end if;
    return new;
end;
$$;

-- (the trigger from 019 already calls this function; recreated for a fresh database)
drop trigger if exists ad_chat_turns_archive_only on ad_chat_turns;
create trigger ad_chat_turns_archive_only
    before update on ad_chat_turns
    for each row execute function ad_chat_turns_archive_only();

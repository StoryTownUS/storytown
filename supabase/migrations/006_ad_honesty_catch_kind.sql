-- 006: allow the AD honesty check's own event kind (2026-10-25).
-- Paste into Supabase → SQL Editor → Run. Safe to run twice.
-- Ran on the cloud DB 2026-10-25 (the owner).
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.ad_session_events'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%kind%'
  loop
    execute format('alter table public.ad_session_events drop constraint %I', c);
  end loop;
end $$;

alter table public.ad_session_events add constraint ad_session_events_kind_check check (kind in (
    'session-start', 'director-message', 'document-dropped', 'ad-reply',
    'tool-step', 'approval', 'verdict', 'director-edit', 'honesty-catch'));

-- Check: the line shown should end with 'honesty-catch'.
select pg_get_constraintdef(oid) as allowed_kinds from pg_constraint
where conrelid = 'public.ad_session_events'::regclass and conname = 'ad_session_events_kind_check';

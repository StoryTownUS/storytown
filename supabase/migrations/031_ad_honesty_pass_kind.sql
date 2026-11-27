-- 031: allow the AD record's 'honesty-pass' kind (2026-11-25, run-map-1): the honesty check PASSING is recorded as its
-- own event (the run map's green box). Until this runs, /api/ad-record stores those rows as 'verdict' with
-- payload.recordKind = 'honesty-pass' (the director's thumbs are counted from ad_metrics, not these rows).
alter table public.ad_session_events drop constraint if exists ad_session_events_kind_check;
alter table public.ad_session_events add constraint ad_session_events_kind_check check (kind in (
    'session-start', 'director-message', 'document-dropped', 'ad-reply',
    'tool-step', 'approval', 'verdict', 'director-edit', 'honesty-catch', 'system-edit', 'honesty-pass'));

-- Check: the line shown should end with 'honesty-pass'.
select pg_get_constraintdef(oid) as allowed_kinds from pg_constraint
where conrelid = 'public.ad_session_events'::regclass and conname = 'ad_session_events_kind_check';

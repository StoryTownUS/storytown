-- 028: allow the AD record's 'system-edit' kind (2026-11-17, G3/KR3-11): a background script read's Bible fill is
-- logged as the system ("script read"), never as a director-edit. Until this runs, /api/ad-record stores those rows as
-- 'director-edit' with payload.recordKind = 'system-edit'.
alter table public.ad_session_events drop constraint if exists ad_session_events_kind_check;
alter table public.ad_session_events add constraint ad_session_events_kind_check check (kind in (
    'session-start', 'director-message', 'document-dropped', 'ad-reply',
    'tool-step', 'approval', 'verdict', 'director-edit', 'honesty-catch', 'system-edit'));

-- Check: the line shown should end with 'system-edit'.
select pg_get_constraintdef(oid) as allowed_kinds from pg_constraint
where conrelid = 'public.ad_session_events'::regclass and conname = 'ad_session_events_kind_check';

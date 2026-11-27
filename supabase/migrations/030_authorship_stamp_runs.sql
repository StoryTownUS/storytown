-- Story Town · server-ots-upgrade (owner GO 2026-11-21): one row per run of the server's Bitcoin check
-- (/api/authorship/upgrade-stamps, Vercel Cron once a day or the owner by hand). Counts + plain error lines only:
-- no seal, proof, project or story content. Service role only (no grants to anon/authenticated). Re-runnable.

CREATE TABLE IF NOT EXISTS public.authorship_stamp_runs (
    id         bigserial   PRIMARY KEY,
    ran_at     timestamptz NOT NULL DEFAULT now(),
    by         text        NOT NULL CHECK (by IN ('cron', 'owner')),
    chains     integer     NOT NULL DEFAULT 0,
    checked    integer     NOT NULL DEFAULT 0,
    confirmed  integer     NOT NULL DEFAULT 0,
    waiting    integer     NOT NULL DEFAULT 0,
    errors     integer     NOT NULL DEFAULT 0,
    left_over  integer     NOT NULL DEFAULT 0,  -- waiting stamps not reached this run (batch / time limit)
    error_notes text[]     NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS authorship_stamp_runs_ran_at ON public.authorship_stamp_runs (ran_at DESC);
ALTER TABLE public.authorship_stamp_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.authorship_stamp_runs FROM anon, authenticated;

-- 037_fal_drift_checks.sql — grid-locks (owner GO 2026-12-08): the weekly fal check.
-- One row per check of every fal endpoint the app sends (Vercel Cron Mondays 07:00 UTC, or the owner's "Check fal now").
-- report = the whole plain-word report (lib/studio-bridge/catalog/fal-drift.ts FalDriftReport): gone / retiring /
-- deprecated endpoints, sizes & formats fal offers that the app doesn't, values fal stopped taking, price changes.
-- ok = false means fal could not be asked; error says why (the page shows "couldn't check fal (…)", never "all good").
-- No keys, no user data. Written ONLY by the server (service role): RLS on, no policies, no grants. Safe to run twice.

CREATE TABLE IF NOT EXISTS public.fal_drift_checks (
    id          bigserial   PRIMARY KEY,
    checked_at  timestamptz NOT NULL DEFAULT now(),
    by          text        NOT NULL CHECK (by IN ('cron', 'owner')),
    ok          boolean     NOT NULL,
    error       text,
    report      jsonb       NOT NULL CHECK (octet_length(report::text) <= 1048576)
);
CREATE INDEX IF NOT EXISTS fal_drift_checks_checked_at ON public.fal_drift_checks (checked_at DESC);
ALTER TABLE public.fal_drift_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fal_drift_checks FROM anon, authenticated;

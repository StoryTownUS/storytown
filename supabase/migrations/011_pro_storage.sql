-- ═══════════════════════════════════════════════════════════════
-- Story Town — Pro storage stops (Job 53)
--
-- ONE plan, Pro; the user picks how much space: 10, 50 or 100 GB.
--
-- 1. user_tiers.pro_storage_gb  int, default 10 (the minimum), only 10/50/100.
--    Users can READ their own row ("Users see own tier", schema.sql) and can NOT
--    write this column — the payment webhook sets it later (service role).
--    010 already revoked table-level INSERT/UPDATE/DELETE and granted users
--    UPDATE on research_consent ONLY; this file grants nothing.
-- 2. public.pro_storage: stop GB → media bytes. Seed GENERATED from
--    src/lib/plans.ts (proStorageSeedSql in src/lib/plan-limits.ts);
--    __tests__/plan-limits.test.ts fails if it drifts. No number typed elsewhere.
-- 3. user_quota_bytes(uid) (Job 51, 009) now reads the user's stop for Pro
--    (and legacy solo/studio). Missing / unknown stop → the tier's plan_limits
--    row (the 10 GB default). Free is unchanged. media_quota() and the storage
--    policies call user_quota_bytes, so they follow automatically.
--
-- WRITE ONLY — Axon applies (after 010). Idempotent: safe to run twice.
-- ═══════════════════════════════════════════════════════════════

-- 1. The column ---------------------------------------------------------------
ALTER TABLE public.user_tiers
    ADD COLUMN IF NOT EXISTS pro_storage_gb integer NOT NULL DEFAULT 10;

ALTER TABLE public.user_tiers DROP CONSTRAINT IF EXISTS user_tiers_pro_storage_gb_check;
ALTER TABLE public.user_tiers
    ADD CONSTRAINT user_tiers_pro_storage_gb_check CHECK (pro_storage_gb IN (10, 50, 100));

-- Users never write it (belt and braces on top of 010's REVOKE).
REVOKE UPDATE (pro_storage_gb) ON public.user_tiers FROM anon, authenticated;
REVOKE INSERT (pro_storage_gb) ON public.user_tiers FROM anon, authenticated;

-- 2. Stop → bytes ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pro_storage (
    gb          integer PRIMARY KEY,
    media_bytes bigint NOT NULL
);

ALTER TABLE public.pro_storage ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Pro storage stops are public to signed-in users" ON public.pro_storage;
CREATE POLICY "Pro storage stops are public to signed-in users" ON public.pro_storage
    FOR SELECT TO authenticated USING (true);

-- BEGIN GENERATED from src/lib/plans.ts (proStorageSeedSql) — do not hand-edit
INSERT INTO public.pro_storage (gb, media_bytes) VALUES
    (10, 10737418240),
    (50, 53687091200),
    (100, 107374182400)
ON CONFLICT (gb) DO UPDATE SET media_bytes = EXCLUDED.media_bytes;
-- END GENERATED

-- 3. The quota follows the stop -------------------------------------------------
-- Free (and unknown tiers, which my_plan_limits maps to 'free') → plan_limits as before.
-- Unlimited (NULL) stays unlimited. Paid tiers → the user's stop, else the tier's own row.
CREATE OR REPLACE FUNCTION public.user_quota_bytes(p_uid uuid)
RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
    SELECT CASE
        WHEN l.media_bytes IS NULL OR l.tier = 'free' THEN l.media_bytes
        ELSE coalesce(
            (SELECT s.media_bytes
               FROM public.user_tiers t
               JOIN public.pro_storage s ON s.gb = t.pro_storage_gb
              WHERE t.id = p_uid),
            l.media_bytes)
    END
    FROM public.my_plan_limits(p_uid) l;
$$;
REVOKE ALL ON FUNCTION public.user_quota_bytes(uuid) FROM public;

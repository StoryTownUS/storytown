-- ═══════════════════════════════════════════════════════════════
-- Story Town — Plans (Job 50): Free / Pro
--
-- Widens the user_tiers.tier check so the new 'pro' tier is allowed.
-- Legacy 'solo' / 'studio' rows stay valid (the app maps them to Pro —
-- src/lib/plans.ts planFor). Nothing else changes: no storage policies,
-- no quotas enforced here, no payments.
--
-- WRITE ONLY — Axon applies (npx supabase db push, or run manually).
-- ═══════════════════════════════════════════════════════════════

-- The table predates schema.sql ("already exists"), so the old check may not be
-- named user_tiers_tier_check: drop EVERY check constraint on user_tiers that
-- mentions the tier column, then add the one we want.
DO $$
DECLARE c record;
BEGIN
    FOR c IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'public.user_tiers'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%tier%'
    LOOP
        EXECUTE format('ALTER TABLE public.user_tiers DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE public.user_tiers
    ADD CONSTRAINT user_tiers_tier_check
    CHECK (tier IN ('free', 'pro', 'solo', 'studio'));

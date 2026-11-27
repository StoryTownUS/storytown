-- ═══════════════════════════════════════════════════════════════
-- Story Town — Stripe billing columns (Job 54)
--
-- user_tiers.stripe_customer_id      text — the user's Stripe customer (cus_…)
-- user_tiers.stripe_subscription_id  text — the Pro subscription on file (sub_…)
--
-- Written ONLY by the server with the service role:
--   /api/billing/checkout (customer id) and /api/billing/webhook (tier, pro_storage_gb,
--   subscription id). Users can READ their own row ("Users see own tier", schema.sql) and can
--   NOT write these columns: 010 revoked table-level INSERT/UPDATE/DELETE from anon/authenticated
--   and granted UPDATE (research_consent) only; the column REVOKEs below are belt and braces.
-- Going back to Free never deletes anything (the webhook only changes `tier`).
--
-- WRITE ONLY — Axon applies (after 011). Idempotent: safe to run twice.
-- ═══════════════════════════════════════════════════════════════

ALTER TABLE public.user_tiers ADD COLUMN IF NOT EXISTS stripe_customer_id text;
ALTER TABLE public.user_tiers ADD COLUMN IF NOT EXISTS stripe_subscription_id text;

-- One StoryTown user per Stripe customer (the webhook finds the user by customer id).
CREATE UNIQUE INDEX IF NOT EXISTS user_tiers_stripe_customer_id_key
    ON public.user_tiers (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;

REVOKE INSERT (stripe_customer_id, stripe_subscription_id) ON public.user_tiers FROM anon, authenticated;
REVOKE UPDATE (stripe_customer_id, stripe_subscription_id) ON public.user_tiers FROM anon, authenticated;
-- Table-level write stays revoked (010). Re-state it so this file alone is safe:
REVOKE INSERT, UPDATE, DELETE ON public.user_tiers FROM anon, authenticated;
GRANT SELECT ON public.user_tiers TO authenticated;
-- The one thing users may write on their own row (Job 52) — unchanged:
GRANT UPDATE (research_consent) ON public.user_tiers TO authenticated;

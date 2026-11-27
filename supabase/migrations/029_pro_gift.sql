-- ═══════════════════════════════════════════════════════════════
-- Story Town — GIVE PRO (owner 2026-11-18)
--
-- The owner gifts Pro 10 GB until a date he picks (/observability → Guests, by hand only).
--   user_tiers.pro_gift_until      end of the gift (23:59:59 New York on the picked day); null = no live gift
--   user_tiers.pro_gift_given_at   when it was given (null = never gifted)
--   user_tiers.pro_gift_seen_at    when the user pressed OK on the one-time notice
--   user_tiers.pro_gift_ended_at   when it ended
--   user_tiers.pro_gift_end_reason owner | date | study_off | paid
-- Users can only READ these (their own row). The owner's route writes them with the service role.
--
-- A gift ends → tier = 'free' + the gift columns. NOTHING else: no project, file, Stripe column or
-- research_consent is touched here (lock: src/__tests__/pro-gift-lock.test.ts scans this file).
--
-- Study off ends the gift: done in a BEFORE UPDATE OF research_consent trigger, so BOTH ways a user can turn
-- the study off (set_research_consent, the Plan tab's RPC — its upsert's UPDATE fires the trigger — and a
-- direct column UPDATE, which 010 grants) end it. set_research_consent itself is unchanged (same return value).
--
-- pg_cron: if it isn't enabled on the project, enable it first under Database → Extensions (pg_cron),
-- then run this file.
--
-- WRITE ONLY — the owner pastes it (after 028). Re-runnable.
-- ═══════════════════════════════════════════════════════════════

BEGIN;

-- 1. The columns -------------------------------------------------------------------
ALTER TABLE public.user_tiers ADD COLUMN IF NOT EXISTS pro_gift_until timestamptz;
ALTER TABLE public.user_tiers ADD COLUMN IF NOT EXISTS pro_gift_given_at timestamptz;
ALTER TABLE public.user_tiers ADD COLUMN IF NOT EXISTS pro_gift_seen_at timestamptz;
ALTER TABLE public.user_tiers ADD COLUMN IF NOT EXISTS pro_gift_ended_at timestamptz;
ALTER TABLE public.user_tiers ADD COLUMN IF NOT EXISTS pro_gift_end_reason text;

ALTER TABLE public.user_tiers DROP CONSTRAINT IF EXISTS user_tiers_pro_gift_end_reason_check;
ALTER TABLE public.user_tiers
    ADD CONSTRAINT user_tiers_pro_gift_end_reason_check
    CHECK (pro_gift_end_reason IS NULL OR pro_gift_end_reason IN ('owner', 'date', 'study_off', 'paid'));

-- Users read their own row ("Users see own tier"); they never write these (belt and braces on 010's REVOKE).
REVOKE INSERT (pro_gift_until, pro_gift_given_at, pro_gift_seen_at, pro_gift_ended_at, pro_gift_end_reason)
    ON public.user_tiers FROM anon, authenticated;
REVOKE UPDATE (pro_gift_until, pro_gift_given_at, pro_gift_seen_at, pro_gift_ended_at, pro_gift_end_reason)
    ON public.user_tiers FROM anon, authenticated;

-- 2. Study off ends a live gift (every path) -----------------------------------------
-- Live gift = a date still ahead. A payment clears pro_gift_until (webhook), so a set date is never a payer;
-- an ex-subscriber's old stripe_subscription_id stays on file and must NOT block the end.
CREATE OR REPLACE FUNCTION public.end_pro_gift_on_study_off()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF OLD.research_consent AND NOT NEW.research_consent
       AND NEW.pro_gift_until IS NOT NULL AND NEW.pro_gift_until > now() THEN
        NEW.tier := 'free';
        NEW.pro_gift_until := NULL;
        NEW.pro_gift_ended_at := now();
        NEW.pro_gift_end_reason := 'study_off';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_end_pro_gift_on_study_off ON public.user_tiers;
CREATE TRIGGER trg_end_pro_gift_on_study_off
    BEFORE UPDATE OF research_consent ON public.user_tiers
    FOR EACH ROW EXECUTE FUNCTION public.end_pro_gift_on_study_off();
REVOKE ALL ON FUNCTION public.end_pro_gift_on_study_off() FROM PUBLIC, anon, authenticated;

-- 3. The hourly sweep: gifts whose date passed → Free ---------------------------------
CREATE OR REPLACE FUNCTION public.end_expired_pro_gifts()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    n integer;
BEGIN
    UPDATE public.user_tiers
       SET tier = 'free',
           pro_gift_until = NULL,
           pro_gift_ended_at = now(),
           pro_gift_end_reason = 'date'
     WHERE pro_gift_until IS NOT NULL
       AND pro_gift_until <= now();
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.end_expired_pro_gifts() FROM PUBLIC, anon, authenticated;

CREATE EXTENSION IF NOT EXISTS pg_cron;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'end-expired-pro-gifts') THEN
        PERFORM cron.unschedule('end-expired-pro-gifts');
    END IF;
    PERFORM cron.schedule('end-expired-pro-gifts', '0 * * * *', 'SELECT public.end_expired_pro_gifts()');
END $$;

-- 4. The one-time notice: "OK" marks it seen (own row only) ----------------------------
CREATE OR REPLACE FUNCTION public.mark_pro_gift_seen()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    uid uuid := auth.uid();
    n integer;
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'Sign in first';
    END IF;
    UPDATE public.user_tiers SET pro_gift_seen_at = now()
     WHERE id = uid AND pro_gift_given_at IS NOT NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.mark_pro_gift_seen() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_pro_gift_seen() TO authenticated;

COMMIT;

-- Check: the sweep job is listed once.
SELECT jobname, schedule, command FROM cron.job WHERE jobname = 'end-expired-pro-gifts';

-- ═══════════════════════════════════════════════════════════════
-- Story Town — Research consent (Job 52, spec §6)
--
-- Directing signals are the creator's OWN authorship record (directing_signals,
-- always captured, readable only by its author). Use beyond that record is
-- opt-in research, OFF by default:
--
--   user_tiers.research_consent  boolean, default false. The user may update
--                                ONLY this column, ONLY on their own row.
--   research_signals             the CONTRIBUTED copies. Filled only while the
--                                author's consent is on. No user can read it.
--   research_signals_export      the anonymized view any research export reads.
--
-- Turning consent off (direct UPDATE or the RPC) deletes every contributed row
-- for that user — a trigger does it, so no path can skip it. The authorship
-- record in directing_signals is never touched.
--
-- WRITE ONLY — Axon applies (after 009). Idempotent: safe to run twice.
-- ═══════════════════════════════════════════════════════════════

-- 1. The consent column ------------------------------------------------------
ALTER TABLE public.user_tiers
    ADD COLUMN IF NOT EXISTS research_consent boolean NOT NULL DEFAULT false;

-- Column-level: the signed-in user can UPDATE research_consent and nothing else
-- (tier stays server-owned). No INSERT/DELETE for users at all.
REVOKE INSERT, UPDATE, DELETE ON public.user_tiers FROM anon, authenticated;
GRANT SELECT ON public.user_tiers TO authenticated;
GRANT UPDATE (research_consent) ON public.user_tiers TO authenticated;

ALTER TABLE public.user_tiers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users update own research consent" ON public.user_tiers;
CREATE POLICY "Users update own research consent" ON public.user_tiers
    FOR UPDATE TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

-- 2. Authorship record: author-only (spec §6.2). Re-asserted here because the
--    original directing_signals.sql was run by hand and may not be in place.
ALTER TABLE public.directing_signals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can insert own signals" ON public.directing_signals;
CREATE POLICY "Users can insert own signals" ON public.directing_signals
    FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users can read own signals" ON public.directing_signals;
CREATE POLICY "Users can read own signals" ON public.directing_signals
    FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- 3. Contributed rows --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.research_signals (
    signal_id    uuid PRIMARY KEY REFERENCES public.directing_signals(id) ON DELETE CASCADE,
    user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, -- only for deletion on withdrawal; never exported
    intent       text NOT NULL,
    snapshot     jsonb NOT NULL DEFAULT '{}',
    delta        jsonb,
    alternatives jsonb,
    timing       jsonb NOT NULL DEFAULT '{}',
    contributed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_research_signals_user ON public.research_signals(user_id);

-- RLS on, no user policies, no grants: users can neither read nor write it.
ALTER TABLE public.research_signals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.research_signals FROM anon, authenticated;

-- Anonymized export: no user, project, scene or shot ids; day-level time only.
CREATE OR REPLACE VIEW public.research_signals_export AS
    SELECT md5(r.signal_id::text) AS row_key,
           r.intent, r.snapshot, r.delta, r.alternatives, r.timing,
           date_trunc('day', r.contributed_at) AS contributed_day
    FROM public.research_signals r
    JOIN public.user_tiers t ON t.id = r.user_id
    WHERE t.research_consent = true;
REVOKE ALL ON public.research_signals_export FROM anon, authenticated;

-- 4. Contribute while consent is on -------------------------------------------
CREATE OR REPLACE FUNCTION public.contribute_research_signal()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.user_tiers WHERE id = NEW.user_id AND research_consent) THEN
        INSERT INTO public.research_signals (signal_id, user_id, intent, snapshot, delta, alternatives, timing)
        VALUES (NEW.id, NEW.user_id, NEW.intent, NEW.snapshot, NEW.delta, NEW.alternatives, NEW.timing)
        ON CONFLICT (signal_id) DO NOTHING;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_contribute_research_signal ON public.directing_signals;
CREATE TRIGGER trg_contribute_research_signal
    AFTER INSERT ON public.directing_signals
    FOR EACH ROW EXECUTE FUNCTION public.contribute_research_signal();

-- 5. Withdrawal deletes contributed rows (every path: direct UPDATE or RPC) ----
CREATE OR REPLACE FUNCTION public.withdraw_research_signals()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF OLD.research_consent AND NOT NEW.research_consent THEN
        DELETE FROM public.research_signals WHERE user_id = NEW.id;
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_withdraw_research_signals ON public.user_tiers;
CREATE TRIGGER trg_withdraw_research_signals
    AFTER UPDATE OF research_consent ON public.user_tiers
    FOR EACH ROW EXECUTE FUNCTION public.withdraw_research_signals();

-- 6. The one call the Plan tab makes ------------------------------------------
-- Users without a user_tiers row (never assigned a tier) can't UPDATE a row
-- that doesn't exist, and must not INSERT (they'd pick their own tier). This
-- RPC creates the row as 'free' when missing and sets ONLY research_consent.
-- Off also deletes contributed rows (the trigger above). Returns the count deleted.
CREATE OR REPLACE FUNCTION public.set_research_consent(p_on boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    uid uuid := auth.uid();
    removed integer := 0;
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'Sign in to change your research choice';
    END IF;
    IF NOT p_on THEN
        SELECT count(*) INTO removed FROM public.research_signals WHERE user_id = uid;
    END IF;
    INSERT INTO public.user_tiers (id, research_consent) VALUES (uid, p_on)
    ON CONFLICT (id) DO UPDATE SET research_consent = EXCLUDED.research_consent;
    IF NOT p_on THEN
        -- Belt and braces: a row that was already false never fires the trigger.
        DELETE FROM public.research_signals WHERE user_id = uid;
    END IF;
    RETURN removed;
END $$;

REVOKE ALL ON FUNCTION public.set_research_consent(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_research_consent(boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.contribute_research_signal() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.withdraw_research_signals() FROM PUBLIC, anon, authenticated;

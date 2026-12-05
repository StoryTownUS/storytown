-- ═══════════════════════════════════════════════════════════════
-- 036: a guest account cannot turn the research switch off (owner decision 2026-12-02).
--
-- A guest = any row in guest_passes, switched on or off (same rule as 035).
--   · set_research_consent(false) (the Plan tab's call) is refused for a guest, in plain words.
--   · A direct UPDATE of user_tiers.research_consent (010 lets users do that) is refused too.
-- Turning it ON still works. Normal accounts: nothing changes. The owner's own tools (service
-- role, End Pro) still work: there is no signed-in user on that path (auth.uid() is null).
-- It changes no stored choice: a guest whose research is off today stays off.
--
-- NOTE FOR THE OWNER: the app never runs this. Needs 018 + 020 first. Safe to run twice.
-- Run in: Supabase Dashboard → SQL Editor → New query → paste → Run.
-- ═══════════════════════════════════════════════════════════════

BEGIN;

-- Same as 018, plus the guest refusal (before anything is deleted).
CREATE OR REPLACE FUNCTION public.set_research_consent(p_on boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    uid uuid := auth.uid();
    removed integer := 0;
    removed_ad integer := 0;
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'Sign in to change your research choice';
    END IF;
    IF p_on IS NOT TRUE AND EXISTS (SELECT 1 FROM public.guest_passes g WHERE g.user_id = uid) THEN
        RAISE EXCEPTION 'A guest account cannot turn research off';
    END IF;
    IF NOT p_on THEN
        SELECT count(*) INTO removed FROM public.research_signals WHERE user_id = uid;
    END IF;
    INSERT INTO public.user_tiers (id, research_consent) VALUES (uid, p_on)
    ON CONFLICT (id) DO UPDATE SET research_consent = EXCLUDED.research_consent;
    IF NOT p_on THEN
        -- Belt and braces: a row that was already false never fires the trigger.
        DELETE FROM public.research_signals WHERE user_id = uid;
        removed_ad := public.delete_ad_full_record(uid);
    END IF;
    RETURN removed + removed_ad;
END $$;
REVOKE ALL ON FUNCTION public.set_research_consent(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_research_consent(boolean) TO authenticated;

-- The direct UPDATE path.
CREATE OR REPLACE FUNCTION public.refuse_guest_research_off()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF OLD.research_consent AND NOT NEW.research_consent AND auth.uid() = OLD.id
       AND EXISTS (SELECT 1 FROM public.guest_passes g WHERE g.user_id = OLD.id) THEN
        RAISE EXCEPTION 'A guest account cannot turn research off';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.refuse_guest_research_off() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_refuse_guest_research_off ON public.user_tiers;
CREATE TRIGGER trg_refuse_guest_research_off
    BEFORE UPDATE OF research_consent ON public.user_tiers
    FOR EACH ROW EXECUTE FUNCTION public.refuse_guest_research_off();

COMMIT;

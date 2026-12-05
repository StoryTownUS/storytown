-- ═══════════════════════════════════════════════════════════════
-- 035: the AD record also keeps every GUEST account (owner decision 2026-12-01:
-- "not all accounts, but just guest accounts … and my account").
--
-- Recorded = the owner OR a guest (any row in guest_passes, switched on or off) OR the
-- research switch is on. Normal accounts keep today's rule (their research switch).
-- The app decides the same way: src/lib/assistant-director/ad-full-record-server.ts
-- fullRecordFor (a test pins that this file and the app use the same rule).
--
-- The database gates on the AD record tables, all changed here:
--   · ad_full_record_on(p_uid)   — the one rule; record_ad_model_call (ad_model_calls +
--                                  ad_prompt_parts) and the ad_session_events insert policy
--                                  both call it, so they follow without being re-made.
--   · delete_ad_full_record(p_uid) — the research switch turning OFF deleted the AD record;
--                                  a guest's record is kept (they are recorded as a guest,
--                                  not by the switch), the same as the owner's.
-- ad_metrics (017), ad_chat_turns / ad_chat_summaries (019), ad_notebook_lines (021) only
-- check "your own row" — every signed-in account already writes them; nothing to change.
--
-- WRITE ONLY — the app never runs this. Needs 018 + 020 first. Safe to run twice.
-- Run in: Supabase Dashboard → SQL Editor → New query → paste → Run.
-- ═══════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.ad_full_record_on(p_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p_uid IS NOT NULL AND (
        public.ad_record_owner(p_uid)
        OR EXISTS (SELECT 1 FROM public.guest_passes g WHERE g.user_id = p_uid)
        OR EXISTS (SELECT 1 FROM public.user_tiers t WHERE t.id = p_uid AND t.research_consent)
    );
$$;

REVOKE ALL ON FUNCTION public.ad_full_record_on(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ad_full_record_on(uuid) TO authenticated;

-- Same as 018, plus: a guest's record is not deleted by the research switch.
CREATE OR REPLACE FUNCTION public.delete_ad_full_record(p_uid uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    gone_hashes text[];
    n_events integer := 0;
    n_calls integer := 0;
BEGIN
    IF p_uid IS NULL OR public.ad_record_owner(p_uid)
       OR EXISTS (SELECT 1 FROM public.guest_passes g WHERE g.user_id = p_uid) THEN
        RETURN 0;
    END IF;
    SELECT COALESCE(array_agg(DISTINCT h), '{}') INTO gone_hashes
        FROM public.ad_model_calls c, unnest(c.part_hashes) AS h
        WHERE c.user_id = p_uid;
    DELETE FROM public.ad_session_events WHERE user_id = p_uid;
    GET DIAGNOSTICS n_events = ROW_COUNT;
    DELETE FROM public.ad_model_calls WHERE user_id = p_uid;
    GET DIAGNOSTICS n_calls = ROW_COUNT;
    DELETE FROM public.ad_prompt_parts p
        WHERE p.hash = ANY (gone_hashes)
          AND NOT EXISTS (SELECT 1 FROM public.ad_model_calls c WHERE c.part_hashes @> ARRAY[p.hash]);
    RETURN n_events + n_calls;
END $$;
REVOKE ALL ON FUNCTION public.delete_ad_full_record(uuid) FROM PUBLIC, anon, authenticated;

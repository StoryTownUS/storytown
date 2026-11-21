-- ═══════════════════════════════════════════════════════════════
-- 018: AD full record (AD-O1c) — the exact words, for the owner + opted-in users
--
-- Owner-approved 2026-11-05: "for my account we can see the words, the prompt,
-- everything; for anybody that opts in, everything they send".
--
-- WHO is fully recorded (decided HERE, on the server, never by the browser):
--   · the owner account (ad_record_owner) ALWAYS, and
--   · any user whose research switch is ON (user_tiers.research_consent, migration 010 —
--     the SAME switch on Settings → Plan; no new column, no new switch).
--   Everyone else: numbers only (ad_metrics, migration 017), unchanged.
--
--   ad_prompt_parts   each distinct prompt text ONCE, keyed by its sha256 (the voice, the
--                     rules + tools, every chat message…). The hash is CHECKED against the
--                     text, so nobody can plant a wrong text under a real hash.
--   ad_model_calls    one row per model call: what was sent (hashes + sizes of each part,
--                     the messages, the tool list) and what came back (text, tool calls,
--                     usage). Linked to ad_metrics by job_id + step_index.
--   record_ad_model_call(p_call, p_parts)  the ONE write path (re-checks who is recorded).
--
-- Texts are scrubbed of keys / tokens / card-like numbers by the app BEFORE they get here
-- (src/lib/assistant-director/ad-full-record.ts scrubForRecord).
--
-- Turning research OFF (Plan tab RPC or a direct UPDATE) now ALSO deletes that user's
-- recorded AD conversation (ad_session_events + ad_model_calls) and every prompt text no
-- other call still uses. The owner's own record is never deleted by the switch (it is his).
--
-- No user can read these tables: the owner's Observability page reads them with the
-- service key after its owner check. RLS on, no read policies.
--
-- WRITE ONLY — Axon applies (after 017). Idempotent: safe to run twice.
-- Run in: Supabase Dashboard → SQL Editor → New query → paste → Run.
-- ═══════════════════════════════════════════════════════════════

-- 1. Who is recorded --------------------------------------------------------------
-- Mirrors RECORDED_ACCOUNTS in src/lib/assistant-director/ad-full-record.ts (a test pins it).
CREATE OR REPLACE FUNCTION public.ad_record_owner(p_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
        SELECT 1 FROM auth.users u
        WHERE u.id = p_uid AND lower(u.email) IN ('ale@thinkingmonkeys.us')
    );
$$;

CREATE OR REPLACE FUNCTION public.ad_full_record_on(p_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p_uid IS NOT NULL AND (
        public.ad_record_owner(p_uid)
        OR EXISTS (SELECT 1 FROM public.user_tiers t WHERE t.id = p_uid AND t.research_consent)
    );
$$;

REVOKE ALL ON FUNCTION public.ad_record_owner(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ad_full_record_on(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ad_full_record_on(uuid) TO authenticated;

-- 2. The texts, once each --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ad_prompt_parts (
    hash        text PRIMARY KEY CHECK (hash ~ '^[0-9a-f]{64}$'),
    text        text NOT NULL,
    chars       integer NOT NULL DEFAULT 0,
    first_seen  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ad_prompt_parts_hash_is_text CHECK (hash = encode(sha256(convert_to(text, 'UTF8')), 'hex'))
);
ALTER TABLE public.ad_prompt_parts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ad_prompt_parts FROM anon, authenticated;

-- 3. One row per model call ------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ad_model_calls (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    session_id  uuid,
    job_id      text,
    step_index  integer,
    project_id  text,
    page        text,
    cost        numeric,
    sent        jsonb NOT NULL DEFAULT '{}',
    came_back   jsonb NOT NULL DEFAULT '{}',
    part_hashes text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_ad_model_calls_session ON public.ad_model_calls(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ad_model_calls_job     ON public.ad_model_calls(job_id, step_index);
CREATE INDEX IF NOT EXISTS idx_ad_model_calls_user    ON public.ad_model_calls(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ad_model_calls_parts   ON public.ad_model_calls USING gin (part_hashes);
ALTER TABLE public.ad_model_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ad_model_calls FROM anon, authenticated;

-- 4. The one write path ----------------------------------------------------------
-- p_parts: [{hash, text, chars}], p_call: the call row (ad-full-record.ts ModelCallRow).
-- Not recorded → stores NOTHING and returns false. A part whose hash is not its text → the
-- CHECK above refuses the whole call (loud), never a silent wrong text.
CREATE OR REPLACE FUNCTION public.record_ad_model_call(p_call jsonb, p_parts jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    uid uuid := auth.uid();
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'Sign in first: the AD record is only kept for a signed-in account';
    END IF;
    IF NOT public.ad_full_record_on(uid) THEN
        RETURN false;
    END IF;
    INSERT INTO public.ad_prompt_parts (hash, text, chars)
        SELECT p->>'hash', p->>'text', COALESCE((p->>'chars')::integer, length(p->>'text'))
        FROM jsonb_array_elements(COALESCE(p_parts, '[]'::jsonb)) AS p
    ON CONFLICT (hash) DO NOTHING;
    INSERT INTO public.ad_model_calls
        (user_id, session_id, job_id, step_index, project_id, page, cost, sent, came_back, part_hashes)
    VALUES (
        uid,
        NULLIF(p_call->>'session_id', '')::uuid,
        p_call->>'job_id',
        (p_call->>'step_index')::integer,
        p_call->>'project_id',
        p_call->>'page',
        (p_call->>'cost')::numeric,
        COALESCE(p_call->'sent', '{}'::jsonb),
        COALESCE(p_call->'came_back', '{}'::jsonb),
        COALESCE(ARRAY(SELECT jsonb_array_elements_text(p_call->'part_hashes')), '{}')
    );
    RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.record_ad_model_call(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_ad_model_call(jsonb, jsonb) TO authenticated;

-- 5. The chat record (ad_session_events, 005): only recorded accounts may add to it ----
DROP POLICY IF EXISTS "ad events: insert own" ON public.ad_session_events;
CREATE POLICY "ad events: insert own"
    ON public.ad_session_events FOR INSERT
    WITH CHECK (auth.uid() = user_id AND public.ad_full_record_on(auth.uid()));

-- 6. Withdrawal: the contributed AD conversation goes too -------------------------
-- Deletes the user's recorded AD conversation + calls, then every text no remaining call
-- points to. Returns how many rows went (events + calls). The owner's record is his.
CREATE OR REPLACE FUNCTION public.delete_ad_full_record(p_uid uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    gone_hashes text[];
    n_events integer := 0;
    n_calls integer := 0;
BEGIN
    IF p_uid IS NULL OR public.ad_record_owner(p_uid) THEN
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

-- Same trigger function as 010 (same name, so the trigger keeps pointing at it), plus the AD record.
CREATE OR REPLACE FUNCTION public.withdraw_research_signals()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF OLD.research_consent AND NOT NEW.research_consent THEN
        DELETE FROM public.research_signals WHERE user_id = NEW.id;
        PERFORM public.delete_ad_full_record(NEW.id);
    END IF;
    RETURN NEW;
END $$;

-- Same RPC as 010 (the Plan tab's one call), plus the AD record. Returns the count deleted.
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
REVOKE ALL ON FUNCTION public.withdraw_research_signals() FROM PUBLIC, anon, authenticated;

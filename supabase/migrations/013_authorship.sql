-- ═══════════════════════════════════════════════════════════════
-- Story Town — Authorship record: server fingerprint log + cloud copy of the chains
-- Spec: docs/design/authorship-ledger-v1.md (authorship/v1). Owner OK 2026-11-04.
--
--   authorship_fingerprints  one row per decision: its fingerprint (sha256 of the line) and the SERVER's time.
--                            Proves "this decision existed by then" without holding any content. Rows can be
--                            added, never changed or deleted; a decision already logged can't be swapped.
--   authorship_chains        the cloud copy of each device's record (lines + seals). A chain may only GROW:
--                            the database refuses any update that isn't the old text plus new lines.
--
-- Both: author-only (RLS). No content, only fingerprints, ids and signatures (salts never leave the device).
-- New tables only; nothing existing is changed. Idempotent: safe to run twice.
-- the owner pastes this into Supabase → SQL Editor → Run.
-- ═══════════════════════════════════════════════════════════════

-- 1. Fingerprint log ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.authorship_fingerprints (
    chain        text        NOT NULL CHECK (char_length(chain) BETWEEN 16 AND 64),
    seq          integer     NOT NULL CHECK (seq >= 0),
    hash         text        NOT NULL CHECK (hash ~ '^sha256:[0-9a-f]{64}$'),
    project_id   text        NOT NULL CHECK (char_length(project_id) <= 128),
    user_id      uuid        NOT NULL DEFAULT auth.uid(),
    received_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (chain, seq)
);
CREATE INDEX IF NOT EXISTS authorship_fingerprints_user_project
    ON public.authorship_fingerprints (user_id, project_id);

-- The server, not the browser, sets who and when.
CREATE OR REPLACE FUNCTION public.authorship_fingerprint_stamp() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
    NEW.user_id := auth.uid();
    NEW.received_at := now();
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS authorship_fingerprint_stamp ON public.authorship_fingerprints;
CREATE TRIGGER authorship_fingerprint_stamp BEFORE INSERT ON public.authorship_fingerprints
    FOR EACH ROW EXECUTE FUNCTION public.authorship_fingerprint_stamp();

ALTER TABLE public.authorship_fingerprints ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.authorship_fingerprints FROM anon, authenticated;
GRANT SELECT, INSERT ON public.authorship_fingerprints TO authenticated;
DROP POLICY IF EXISTS "Authors add own fingerprints" ON public.authorship_fingerprints;
CREATE POLICY "Authors add own fingerprints" ON public.authorship_fingerprints
    FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "Authors read own fingerprints" ON public.authorship_fingerprints;
CREATE POLICY "Authors read own fingerprints" ON public.authorship_fingerprints
    FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- 2. Cloud copy of the chains ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.authorship_chains (
    chain        text        PRIMARY KEY CHECK (char_length(chain) BETWEEN 16 AND 64),
    project_id   text        NOT NULL CHECK (char_length(project_id) <= 128),
    user_id      uuid        NOT NULL DEFAULT auth.uid(),
    last_seq     integer     NOT NULL CHECK (last_seq >= 0),
    lines        text        NOT NULL,           -- the chain file (JCS lines, each ending in a line break)
    seals        text        NOT NULL DEFAULT '', -- this chain's seal lines
    key_records  text        NOT NULL DEFAULT '', -- the public key records this chain needs (JCS lines)
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS authorship_chains_user_project ON public.authorship_chains (user_id, project_id);

CREATE OR REPLACE FUNCTION public.authorship_chain_grow_only() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.user_id := auth.uid();
        NEW.created_at := now();
        NEW.updated_at := now();
        RETURN NEW;
    END IF;
    IF NEW.chain <> OLD.chain OR NEW.user_id <> OLD.user_id OR NEW.project_id <> OLD.project_id
       OR NEW.created_at <> OLD.created_at THEN
        RAISE EXCEPTION 'authorship: a chain''s identity can''t change' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.last_seq < OLD.last_seq
       OR left(NEW.lines, char_length(OLD.lines)) <> OLD.lines
       OR left(NEW.seals, char_length(OLD.seals)) <> OLD.seals
       OR left(NEW.key_records, char_length(OLD.key_records)) <> OLD.key_records THEN
        RAISE EXCEPTION 'authorship: a chain may only grow' USING ERRCODE = 'check_violation';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS authorship_chain_grow_only ON public.authorship_chains;
CREATE TRIGGER authorship_chain_grow_only BEFORE INSERT OR UPDATE ON public.authorship_chains
    FOR EACH ROW EXECUTE FUNCTION public.authorship_chain_grow_only();

ALTER TABLE public.authorship_chains ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.authorship_chains FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.authorship_chains TO authenticated;
DROP POLICY IF EXISTS "Authors add own chains" ON public.authorship_chains;
CREATE POLICY "Authors add own chains" ON public.authorship_chains
    FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS "Authors grow own chains" ON public.authorship_chains;
CREATE POLICY "Authors grow own chains" ON public.authorship_chains
    FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "Authors read own chains" ON public.authorship_chains;
CREATE POLICY "Authors read own chains" ON public.authorship_chains
    FOR SELECT TO authenticated USING (auth.uid() = user_id);

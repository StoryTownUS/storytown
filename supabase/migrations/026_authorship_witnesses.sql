-- ═══════════════════════════════════════════════════════════════
-- Story Town — Authorship: ONE witness per seal, forever (owner OK 2026-11-13).
--
-- The witness route (src/app/api/authorship/witness/route.ts) signs with the server's clock and a random ECDSA
-- nonce, so asking twice for the same seal gave two DIFFERENT valid witnesses. Two tabs/browsers holding the same
-- chain each got one; when their copies met, the frozen v1 rule "a witness once set never changes" refused one.
--
--   authorship_witnesses   the FIRST witness the server gave for (account, chain, seal). The route reads it first and
--                          returns it to every later ask; two asks at once both insert-if-absent and read back the
--                          same row (primary key). Add-only: SELECT + INSERT, never UPDATE or DELETE.
--
-- Why a new table: the cloud seal copy (authorship_chains.seals, 013/014) only holds a seal AFTER a device pushes
-- it, which happens after the witness is asked for — so it can't settle a race between two asks. The route still
-- reads that copy too, so a witness a device already pushed (old data) stays the one that wins.
--
-- No content: chain id, seal number, the witness signature + time. The v1 record format is unchanged.
-- Author-only (RLS). New table only; nothing existing is changed. Idempotent: safe to run twice.
-- the owner pastes this into Supabase → SQL Editor → Run. Until it runs, the route answers 503 (the app waits quietly).
-- ═══════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.authorship_witnesses (
    user_id     uuid        NOT NULL DEFAULT auth.uid(),
    chain       text        NOT NULL CHECK (char_length(chain) BETWEEN 16 AND 64),
    seal        integer     NOT NULL CHECK (seal >= 0),
    witness     jsonb       NOT NULL CHECK (jsonb_typeof(witness) = 'object' AND char_length(witness::text) <= 512),
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, chain, seal)
);

-- The server, not the browser, sets who and when.
CREATE OR REPLACE FUNCTION public.authorship_witness_stamp() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
    NEW.user_id := auth.uid();
    NEW.created_at := now();
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS authorship_witness_stamp ON public.authorship_witnesses;
CREATE TRIGGER authorship_witness_stamp BEFORE INSERT ON public.authorship_witnesses
    FOR EACH ROW EXECUTE FUNCTION public.authorship_witness_stamp();

ALTER TABLE public.authorship_witnesses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.authorship_witnesses FROM anon, authenticated;
GRANT SELECT, INSERT ON public.authorship_witnesses TO authenticated;
DROP POLICY IF EXISTS "Authors add own witnesses" ON public.authorship_witnesses;
CREATE POLICY "Authors add own witnesses" ON public.authorship_witnesses
    FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);
DROP POLICY IF EXISTS "Authors read own witnesses" ON public.authorship_witnesses;
CREATE POLICY "Authors read own witnesses" ON public.authorship_witnesses
    FOR SELECT TO authenticated USING (auth.uid() = user_id);

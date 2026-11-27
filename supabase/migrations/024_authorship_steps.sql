-- ═══════════════════════════════════════════════════════════════
-- Story Town — ONE RECORD step 2: the STEP LIST on our server (owner decision 2026-11-08, option A)
-- Plan: ~/StoryTown/handoffs/one-record-plan-2026-11-08.md
--
-- Every decision's fingerprint row (authorship_fingerprints, migration 013) also carries WHAT was done:
--   step       the step's name            e.g. 'muybridge.clip_trimmed'
--   by_actor   'you' or 'ad'
--   step_refs  WHICH things, by id only    e.g. [{"role":"clip","id":"clip-1794…"}]
--   device_at  the device's time (the server's own time stays in received_at)
--   provider / model   the AI maker + model name, when the step is an AI result
-- NEVER words, prompts or pictures: step_refs may hold ONLY {role, id} pairs (the database refuses anything
-- else), and the step name must look like 'page.step'.
--
-- Add-only: new optional columns on an existing table, nothing removed or changed. Rows stay add-only
-- (013's grants: SELECT + INSERT only, so a step can never be edited or deleted). Safe to run twice.
-- the owner pastes this into Supabase → SQL Editor → Run.
-- ═══════════════════════════════════════════════════════════════

-- A ref list is safe when it is a small array of objects with ONLY "role" and "id" (short strings).
CREATE OR REPLACE FUNCTION public.authorship_step_refs_ok(r jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
    SELECT r IS NULL OR (
        jsonb_typeof(r) = 'array'
        AND jsonb_array_length(r) <= 16
        AND NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(r) AS e(v)
            WHERE jsonb_typeof(e.v) <> 'object'
               OR EXISTS (SELECT 1 FROM jsonb_object_keys(e.v) AS k(key) WHERE k.key NOT IN ('role', 'id'))
               OR (e.v ? 'role' AND (jsonb_typeof(e.v->'role') <> 'string' OR char_length(e.v->>'role') > 32))
               OR (e.v ? 'id'   AND (jsonb_typeof(e.v->'id')   <> 'string' OR char_length(e.v->>'id')   > 128))
        )
    )
$$;

ALTER TABLE public.authorship_fingerprints
    ADD COLUMN IF NOT EXISTS step      text        CHECK (step IS NULL OR (char_length(step) <= 64 AND step ~ '^[a-z]+\.[a-z_]+$')),
    ADD COLUMN IF NOT EXISTS by_actor  text        CHECK (by_actor IS NULL OR by_actor IN ('you', 'ad')),
    ADD COLUMN IF NOT EXISTS step_refs jsonb       CHECK (public.authorship_step_refs_ok(step_refs)),
    ADD COLUMN IF NOT EXISTS device_at timestamptz,
    ADD COLUMN IF NOT EXISTS provider  text        CHECK (provider IS NULL OR char_length(provider) <= 64),
    ADD COLUMN IF NOT EXISTS model     text        CHECK (model IS NULL OR char_length(model) <= 128);

-- The developer page reads a person's steps in time order.
CREATE INDEX IF NOT EXISTS authorship_fingerprints_user_time
    ON public.authorship_fingerprints (user_id, received_at);

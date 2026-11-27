-- Story Town · Authorship Phase 2 step 3: Bitcoin proofs (.ots) in the cloud copy.
--
-- Each chain row gets `ots`: file name (`ots/<chain>-<seal>.ots`) → base64 of the proof bytes. A proof is upgraded
-- in place when Bitcoin confirms it (the app joins proofs, and joining only adds), so the bytes change; the rule
-- here is the one the database can check cheaply:
--   * a proof, once stored, is never removed;
--   * names must belong to this chain; each proof is at most 64 KB.
-- The app checks every proof against its seal before using it (src/lib/authorship/ots/receipts.ts), so a damaged
-- proof can't make a seal look more confirmed than it is. Re-runnable. Needs 013 + 014.

ALTER TABLE public.authorship_chains ADD COLUMN IF NOT EXISTS ots jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION public.authorship_ots_ok(chain text, old_ots jsonb, new_ots jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    k text;
    v jsonb;
BEGIN
    IF jsonb_typeof(new_ots) <> 'object' THEN RETURN false; END IF;
    FOR k IN SELECT jsonb_object_keys(COALESCE(old_ots, '{}'::jsonb)) LOOP
        IF NOT (new_ots ? k) THEN RETURN false; END IF;
    END LOOP;
    FOR k, v IN SELECT * FROM jsonb_each(new_ots) LOOP
        IF left(k, char_length('ots/' || chain || '-')) <> 'ots/' || chain || '-' OR right(k, 4) <> '.ots' THEN RETURN false; END IF;
        IF jsonb_typeof(v) <> 'string' OR char_length(v #>> '{}') > 87400 THEN RETURN false; END IF;
    END LOOP;
    RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.authorship_chain_grow_only() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NOT public.authorship_ots_ok(NEW.chain, '{}'::jsonb, NEW.ots) THEN
            RAISE EXCEPTION 'authorship: bad Bitcoin receipt files' USING ERRCODE = 'check_violation';
        END IF;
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
       OR left(NEW.key_records, char_length(OLD.key_records)) <> OLD.key_records THEN
        RAISE EXCEPTION 'authorship: a chain may only grow' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT public.authorship_seals_upgrade_ok(OLD.seals, NEW.seals) THEN
        RAISE EXCEPTION 'authorship: a seal may only gain receipts' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT public.authorship_ots_ok(NEW.chain, OLD.ots, NEW.ots) THEN
        RAISE EXCEPTION 'authorship: a Bitcoin receipt can''t be removed' USING ERRCODE = 'check_violation';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END $$;

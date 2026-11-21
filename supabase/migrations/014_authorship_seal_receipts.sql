-- Story Town · Authorship Phase 2 step 1: seals may gain receipts, never change.
--
-- 013 let a cloud chain only GROW: every column's new text had to start with the old text. Seals now get receipts
-- AFTER they are made (our witness co-signature, Bitcoin receipts that go pending → anchored hours later), which
-- rewrites a seal's line. This replaces only the seals part of the rule with the app's own rule
-- (src/lib/authorship/upgrade.ts):
--   * every seal already stored stays, at the same position, with the SAME statement and signature;
--   * its witness may go from null to set, and never changes after that;
--   * each Bitcoin receipt stays (same calendar + file); pending may become anchored; anchored never changes;
--   * new receipts and new seals may be added after.
-- Entries (lines) and keys keep the strict grow-only rule. Re-runnable.

CREATE OR REPLACE FUNCTION public.authorship_seals_upgrade_ok(old_text text, new_text text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    old_lines text[] := CASE WHEN old_text = '' THEN ARRAY[]::text[] ELSE string_to_array(left(old_text, -1), E'\n') END;
    new_lines text[];
    o jsonb; n jsonb; ot jsonb; nt jsonb;
    i int;
BEGIN
    IF old_text = '' THEN RETURN true; END IF;
    IF new_text = '' OR right(new_text, 1) <> E'\n' OR right(old_text, 1) <> E'\n' THEN RETURN false; END IF;
    new_lines := string_to_array(left(new_text, -1), E'\n');
    IF array_length(new_lines, 1) < array_length(old_lines, 1) THEN RETURN false; END IF;
    FOR i IN 1 .. array_length(old_lines, 1) LOOP
        IF old_lines[i] = new_lines[i] THEN CONTINUE; END IF;
        BEGIN
            o := old_lines[i]::jsonb;
            n := new_lines[i]::jsonb;
        EXCEPTION WHEN others THEN
            RETURN false;
        END;
        IF (o -> 'statement') IS DISTINCT FROM (n -> 'statement') OR (o ->> 'sig') IS DISTINCT FROM (n ->> 'sig') THEN
            RETURN false;
        END IF;
        IF jsonb_typeof(o -> 'witness') <> 'null' AND (o -> 'witness') IS DISTINCT FROM (n -> 'witness') THEN
            RETURN false;
        END IF;
        FOR ot IN SELECT * FROM jsonb_array_elements(COALESCE(o -> 'ots', '[]'::jsonb)) LOOP
            SELECT x INTO nt FROM jsonb_array_elements(COALESCE(n -> 'ots', '[]'::jsonb)) AS x
             WHERE x ->> 'calendar' = ot ->> 'calendar' AND x ->> 'file' = ot ->> 'file' LIMIT 1;
            IF nt IS NULL THEN RETURN false; END IF;
            IF ot ->> 'state' = 'anchored' AND nt IS DISTINCT FROM ot THEN RETURN false; END IF;
            nt := NULL;
        END LOOP;
    END LOOP;
    RETURN true;
END $$;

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
       OR left(NEW.key_records, char_length(OLD.key_records)) <> OLD.key_records THEN
        RAISE EXCEPTION 'authorship: a chain may only grow' USING ERRCODE = 'check_violation';
    END IF;
    IF NOT public.authorship_seals_upgrade_ok(OLD.seals, NEW.seals) THEN
        RAISE EXCEPTION 'authorship: a seal may only gain receipts' USING ERRCODE = 'check_violation';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END $$;
-- The trigger from 013 already calls this function by name; no trigger change needed.

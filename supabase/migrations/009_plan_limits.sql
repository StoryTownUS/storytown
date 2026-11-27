-- ═══════════════════════════════════════════════════════════════
-- Story Town — Free plan limits, enforced on the server (Job 51)
--
-- 1. public.plan_limits: tier → cloud projects + media bytes. NULL = unlimited.
--    The seed rows are GENERATED from src/lib/plans.ts (planLimitsSeedSql in
--    src/lib/plan-limits.ts); __tests__/plan-limits.test.ts fails if they drift.
--    No quota number is typed anywhere else in this file.
-- 2. projects.is_real: set by the app from isRealProject (src/lib/project-has-work.ts).
--    Empty "Untitled" rows never count toward the cloud project limit.
-- 3. Trigger: a save that would make one project too many is REFUSED
--    ("plan_limit_cloud_projects limit=N used=M"). Nothing is deleted; the app keeps the
--    local copy and says so in the bell.
-- 4. RPCs for the app: cloud_project_quota(), media_quota().
-- 5. Storage: a RESTRICTIVE insert/update policy on storage.objects (bucket 'media') —
--    refused once the user is at or over their media quota. RESTRICTIVE = ANDed with the
--    existing per-user policies, never loosens them.
--
-- WRITE ONLY — Axon applies (npx supabase db push, or run manually). Needs 008 first.
-- ═══════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.plan_limits (
    tier            text PRIMARY KEY,
    cloud_projects  integer,   -- NULL = unlimited
    media_bytes     bigint     -- NULL = unlimited
);

ALTER TABLE public.plan_limits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Plan limits are public to signed-in users" ON public.plan_limits;
CREATE POLICY "Plan limits are public to signed-in users" ON public.plan_limits
    FOR SELECT TO authenticated USING (true);

-- BEGIN GENERATED from src/lib/plans.ts (planLimitsSeedSql) — do not hand-edit
INSERT INTO public.plan_limits (tier, cloud_projects, media_bytes) VALUES
    ('free', 3, 524288000),
    ('pro', NULL, 10737418240),
    ('solo', NULL, 10737418240),
    ('studio', NULL, 10737418240)
ON CONFLICT (tier) DO UPDATE SET cloud_projects = EXCLUDED.cloud_projects, media_bytes = EXCLUDED.media_bytes;
-- END GENERATED

-- ── The user's limits (unknown / missing tier → the 'free' row, like planFor) ──
CREATE OR REPLACE FUNCTION public.my_plan_limits(p_uid uuid)
RETURNS public.plan_limits
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
    SELECT l.* FROM public.plan_limits l
    WHERE l.tier IN (coalesce((SELECT t.tier FROM public.user_tiers t WHERE t.id = p_uid), 'free'), 'free')
    ORDER BY (l.tier = 'free')   -- the user's own row first; 'free' only as the fallback
    LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.my_plan_limits(uuid) FROM public;

-- ── Cloud projects ──
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS is_real boolean NOT NULL DEFAULT true;
-- DEFAULT true: rows saved before 009 count (we can't prove they're empty).
-- The app sends is_real on every save from now on.

CREATE OR REPLACE FUNCTION public.enforce_cloud_project_limit()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    lim  integer;
    used integer;
BEGIN
    IF NOT NEW.is_real THEN RETURN NEW; END IF;
    -- A project that already counts never trips the limit: re-saves of it always go through,
    -- even on an account already over (legacy rows). Upserts fire BEFORE INSERT even when they
    -- end as an UPDATE, so look the row up instead of trusting TG_OP.
    IF EXISTS (SELECT 1 FROM public.projects p WHERE p.id = NEW.id AND p.is_real) THEN RETURN NEW; END IF;

    SELECT cloud_projects INTO lim FROM public.my_plan_limits(NEW.user_id);
    IF lim IS NULL THEN RETURN NEW; END IF;

    SELECT count(*) INTO used FROM public.projects
    WHERE user_id = NEW.user_id AND is_real AND id <> NEW.id;

    IF used >= lim THEN
        RAISE EXCEPTION 'plan_limit_cloud_projects limit=% used=%', lim, used
            USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS projects_cloud_project_limit ON public.projects;
CREATE TRIGGER projects_cloud_project_limit
    BEFORE INSERT OR UPDATE OF is_real ON public.projects
    FOR EACH ROW EXECUTE FUNCTION public.enforce_cloud_project_limit();

CREATE OR REPLACE FUNCTION public.cloud_project_quota()
RETURNS TABLE(used bigint, "limit" integer)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
    SELECT (SELECT count(*) FROM public.projects WHERE user_id = auth.uid() AND is_real),
           (SELECT cloud_projects FROM public.my_plan_limits(auth.uid()));
$$;
REVOKE ALL ON FUNCTION public.cloud_project_quota() FROM public;
GRANT EXECUTE ON FUNCTION public.cloud_project_quota() TO authenticated;

-- ── Media quota ──
CREATE OR REPLACE FUNCTION public.media_bytes_used(p_uid uuid)
RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, storage
AS $$
    SELECT coalesce(sum((o.metadata->>'size')::bigint), 0)
    FROM storage.objects o
    WHERE o.bucket_id = 'media'
      AND split_part(o.name, '/', 1) = p_uid::text;
$$;
REVOKE ALL ON FUNCTION public.media_bytes_used(uuid) FROM public;

-- Spec name (Job 51 §1): the user's media quota in bytes. NULL = unlimited.
CREATE OR REPLACE FUNCTION public.user_quota_bytes(p_uid uuid)
RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
    SELECT media_bytes FROM public.my_plan_limits(p_uid);
$$;
REVOKE ALL ON FUNCTION public.user_quota_bytes(uuid) FROM public;

CREATE OR REPLACE FUNCTION public.media_quota()
RETURNS TABLE(used bigint, "limit" bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, storage
AS $$
    SELECT public.media_bytes_used(auth.uid()), public.user_quota_bytes(auth.uid());
$$;
REVOKE ALL ON FUNCTION public.media_quota() FROM public;
GRANT EXECUTE ON FUNCTION public.media_quota() TO authenticated;

-- current bytes + the new object's size <= quota. Storage doesn't always carry the size on the
-- row at policy time (p_new_bytes NULL): then refuse once the account is AT or OVER quota, and the
-- app's pre-check (media_quota + file size, src/lib/media-cloud.ts) refuses the file that would cross it.
-- An UPDATE (upsert of the same path) is checked the same way — conservative, never loosens.
CREATE OR REPLACE FUNCTION public.media_upload_allowed(p_new_bytes bigint)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, storage
AS $$
    SELECT CASE
        WHEN public.user_quota_bytes(auth.uid()) IS NULL THEN true            -- unlimited
        WHEN p_new_bytes IS NULL
            THEN public.media_bytes_used(auth.uid()) <  public.user_quota_bytes(auth.uid())
        ELSE      public.media_bytes_used(auth.uid()) + p_new_bytes <= public.user_quota_bytes(auth.uid())
    END;
$$;
REVOKE ALL ON FUNCTION public.media_upload_allowed(bigint) FROM public;
GRANT EXECUTE ON FUNCTION public.media_upload_allowed(bigint) TO authenticated;

DROP POLICY IF EXISTS "media: plan quota (insert)" ON storage.objects;
CREATE POLICY "media: plan quota (insert)" ON storage.objects
    AS RESTRICTIVE FOR INSERT TO authenticated
    WITH CHECK (bucket_id <> 'media' OR public.media_upload_allowed((metadata->>'size')::bigint));

DROP POLICY IF EXISTS "media: plan quota (update)" ON storage.objects;
CREATE POLICY "media: plan quota (update)" ON storage.objects
    AS RESTRICTIVE FOR UPDATE TO authenticated
    USING (true)
    WITH CHECK (bucket_id <> 'media' OR public.media_upload_allowed((metadata->>'size')::bigint));

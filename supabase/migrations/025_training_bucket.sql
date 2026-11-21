-- Training Studio (paid plans only): private bucket for training clips and trained versions (LoRAs).
-- Paths: {auth.uid()}/{datasetId}/clips/<name> · {auth.uid()}/{datasetId}/versions/step_<N>.safetensors
-- Locked in the DATABASE, not just the page: each user reaches only their own folder, and only a paid plan
-- (user_tiers.tier pro / legacy solo / studio — the same set as src/lib/plans.ts planFor) can upload.
-- Reading your own folder stays allowed after a plan ends, so nothing already paid for is lost.
-- The GPU pod gets short-lived signed URLs (made by the signed-in paid user), never credentials.
-- NOTE (owner): the project-wide upload limit (Dashboard → Storage → Settings) must be ≥ 5 GB for camera takes.

create or replace function public.has_paid_plan(p_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_tiers t where t.id = p_uid and t.tier in ('pro', 'solo', 'studio'));
$$;

insert into storage.buckets (id, name, public, file_size_limit)
values ('training', 'training', false, 5368709120)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create policy "training: own folder read" on storage.objects for select to authenticated
  using (bucket_id = 'training' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "training: paid, own folder write" on storage.objects for insert to authenticated
  with check (bucket_id = 'training' and (storage.foldername(name))[1] = auth.uid()::text and public.has_paid_plan(auth.uid()));
create policy "training: paid, own folder update" on storage.objects for update to authenticated
  using (bucket_id = 'training' and (storage.foldername(name))[1] = auth.uid()::text and public.has_paid_plan(auth.uid()));
create policy "training: own folder delete" on storage.objects for delete to authenticated
  using (bucket_id = 'training' and (storage.foldername(name))[1] = auth.uid()::text);

-- ── Training files COUNT toward the user's Pro storage (owner 2026-11-12) ──
-- One quota for everything: media_bytes_used (009) now sums the 'media' AND 'training' buckets, so Settings →
-- Storage, the app's pre-check (media_quota) and the database refusal all include training clips and versions.
CREATE OR REPLACE FUNCTION public.media_bytes_used(p_uid uuid)
RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, storage
AS $$
    SELECT coalesce(sum((o.metadata->>'size')::bigint), 0)
    FROM storage.objects o
    WHERE o.bucket_id IN ('media', 'training')
      AND split_part(o.name, '/', 1) = p_uid::text;
$$;
REVOKE ALL ON FUNCTION public.media_bytes_used(uuid) FROM public;

-- The same restrictive quota policies as 'media' (009), now for 'training' too.
DROP POLICY IF EXISTS "media: plan quota (insert)" ON storage.objects;
CREATE POLICY "media: plan quota (insert)" ON storage.objects
    AS RESTRICTIVE FOR INSERT TO authenticated
    WITH CHECK (bucket_id NOT IN ('media', 'training') OR public.media_upload_allowed((metadata->>'size')::bigint));
DROP POLICY IF EXISTS "media: plan quota (update)" ON storage.objects;
CREATE POLICY "media: plan quota (update)" ON storage.objects
    AS RESTRICTIVE FOR UPDATE TO authenticated
    USING (true)
    WITH CHECK (bucket_id NOT IN ('media', 'training') OR public.media_upload_allowed((metadata->>'size')::bigint));
-- NOTE: a signed upload link is checked when it is MADE, so the app refuses before asking for one
-- (training-storage.ts: the clip's size against media_quota; versions once the account is at or over quota).

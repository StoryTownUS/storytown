-- 032: media bucket = each user's own folder only (security check 2026-11-27).
-- Locks the 'media' bucket to each user's own folder, whatever older dashboard-made policies said.
-- The app only needs:
--   * the browser reads/writes only <userId>/... (src/lib/media-cloud.ts getCloudPath)
--   * the server's temp-frames/ and temp-videos/ uploads use the service role key (bypasses RLS; src/lib/ai/host-frame.ts)
-- Kept untouched: the RESTRICTIVE plan-quota policies (009) and the training-bucket policies (025).
-- After applying: anon POST /storage/v1/object/list/media must return []; saving a picture and an AI run that
-- sends a frame must still work on the live site.

-- 1. Drop every loose PERMISSIVE policy on storage.objects that could open 'media': ones that mention media, and
--    ones that name no bucket at all (those open every bucket). Keeps the quota (restrictive) and training ones.
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and permissive = 'PERMISSIVE'
      and policyname not like 'media: own folder%'
      and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) not ilike '%training%'
      and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) not ilike '%gpu-kit%'
      and (
        (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ilike '%media%'
        or (coalesce(qual, '') || ' ' || coalesce(with_check, '')) not ilike '%bucket_id%'
      )
  loop
    raise notice 'dropping storage policy: %', p.policyname;
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;
end $$;

update storage.buckets set public = false where id = 'media';

-- 2. Own folder only, signed-in users only.
drop policy if exists "media: own folder read" on storage.objects;
drop policy if exists "media: own folder insert" on storage.objects;
drop policy if exists "media: own folder update" on storage.objects;
drop policy if exists "media: own folder delete" on storage.objects;

create policy "media: own folder read" on storage.objects for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media: own folder insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media: own folder update" on storage.objects for update to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "media: own folder delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- 3. Helpers that take ANY user id. Their callers (cloud_project_quota, media_quota, media_upload_allowed, the
--    project-limit trigger) are SECURITY DEFINER and keep working. has_paid_plan stays callable by signed-in users
--    because the training-bucket policy (025) calls it directly; only the not-signed-in door closes.
revoke execute on function public.my_plan_limits(uuid), public.user_quota_bytes(uuid),
  public.media_bytes_used(uuid) from public, anon, authenticated;
revoke execute on function public.has_paid_plan(uuid) from public, anon;
revoke execute on function public.media_upload_allowed(bigint) from public, anon;

-- 4. Empty public bucket nobody uses: make it private.
update storage.buckets set public = false where id = 'performance-takes';

-- 5. What's left (this is the table you see after Run).
select policyname, permissive, cmd, roles::text, left(coalesce(qual, with_check), 90) as rule
from pg_policies where schemaname = 'storage' and tablename = 'objects' order by policyname;

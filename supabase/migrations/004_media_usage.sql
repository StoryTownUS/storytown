-- Cloud storage meter: per-project media usage for the signed-in user.
-- Called from the app via supabase.rpc('media_usage').
-- Run this in the Supabase SQL Editor (or supabase db push).

create or replace function public.media_usage()
returns table(project_id text, title text, files bigint, bytes bigint)
language sql
security definer
set search_path = public, storage
as $$
    select
        split_part(o.name, '/', 3)                as project_id,
        p.title                                   as title,   -- null = orphaned (project deleted, files left behind)
        count(*)                                  as files,
        sum((o.metadata->>'size')::bigint)        as bytes
    from storage.objects o
    left join public.projects p on p.id::text = split_part(o.name, '/', 3)
    where o.bucket_id = 'media'
      and split_part(o.name, '/', 1) = auth.uid()::text
    group by 1, 2
    order by 4 desc;
$$;

revoke all on function public.media_usage() from public;
grant execute on function public.media_usage() to authenticated;

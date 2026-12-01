-- IM 비서 5단계: 할 일에 파일 붙이기 (비공개 버킷)
-- 경로: u/<내 user id>/<파일>  또는  s/<함께 쓰는 목록 id>/<파일>
insert into storage.buckets (id, name, public, file_size_limit)
values ('biseo-files', 'biseo-files', false, 26214400)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create or replace function public.biseo_file_ok(p text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case split_part(p, '/', 1)
    when 'u' then split_part(p, '/', 2) = (select auth.uid())::text
    when 's' then split_part(p, '/', 2) ~ '^[0-9a-f-]{36}$' and public.biseo_is_member(split_part(p, '/', 2)::uuid)
    else false end;
$$;
revoke all on function public.biseo_file_ok(text) from public, anon;
grant execute on function public.biseo_file_ok(text) to authenticated;

drop policy if exists "biseo files read" on storage.objects;
create policy "biseo files read" on storage.objects for select to authenticated
  using (bucket_id = 'biseo-files' and public.biseo_file_ok(name));
drop policy if exists "biseo files add" on storage.objects;
create policy "biseo files add" on storage.objects for insert to authenticated
  with check (bucket_id = 'biseo-files' and public.biseo_file_ok(name));
drop policy if exists "biseo files remove" on storage.objects;
create policy "biseo files remove" on storage.objects for delete to authenticated
  using (bucket_id = 'biseo-files' and public.biseo_file_ok(name));

-- IM 비서: 전화 비서
-- 내 전화번호·비서 전화 받기 동의 (본인만 읽고 씀. 서버만 번호를 봄)
create table if not exists public.biseo_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone text,
  call_ok boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.biseo_profiles enable row level security;
drop policy if exists "own profile" on public.biseo_profiles;
create policy "own profile" on public.biseo_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 통화 기록 (만들기·결과 저장은 서버만)
create table if not exists public.biseo_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id text,
  space_id uuid,
  target_kind text not null check (target_kind in ('member', 'business')),
  target_user uuid,
  to_name text not null default '',
  to_number text not null,
  lang text not null default 'ko',
  goal text not null default '',
  questions jsonb not null default '[]'::jsonb,
  status text not null default 'queued',
  provider_id text,
  summary text,
  answers jsonb,
  transcript text,
  recording_url text,
  ended_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists biseo_calls_user on public.biseo_calls(user_id, created_at desc);
create index if not exists biseo_calls_provider on public.biseo_calls(provider_id);
alter table public.biseo_calls enable row level security;
drop policy if exists "own calls read" on public.biseo_calls;
create policy "own calls read" on public.biseo_calls for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "own calls delete" on public.biseo_calls;
create policy "own calls delete" on public.biseo_calls for delete to authenticated using (user_id = (select auth.uid()));

-- 함께 쓰는 목록에서 '비서 전화 받기'를 켠 사람 (번호는 알려주지 않음)
create or replace function public.biseo_callable_members(p_space uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.user_id from public.biseo_space_members m
  join public.biseo_profiles p on p.user_id = m.user_id
  where m.space_id = p_space and p.call_ok and coalesce(p.phone, '') <> ''
    and public.biseo_is_member(p_space);
$$;
revoke all on function public.biseo_callable_members(uuid) from public, anon;
grant execute on function public.biseo_callable_members(uuid) to authenticated;

-- 계정 삭제 때 공유 목록 정리용 (서버만 호출)
create or replace function public.biseo_forget_user(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select space_id from public.biseo_space_members where user_id = p_user loop
    delete from public.biseo_space_members where space_id = r.space_id and user_id = p_user;
    if not exists (select 1 from public.biseo_space_members where space_id = r.space_id) then
      delete from public.biseo_spaces where id = r.space_id;
    else
      update public.biseo_spaces s set owner = (select user_id from public.biseo_space_members where space_id = r.space_id order by joined_at limit 1)
        where s.id = r.space_id and s.owner = p_user;
      update public.biseo_space_members set role = 'owner'
        where space_id = r.space_id and user_id = (select owner from public.biseo_spaces where id = r.space_id);
    end if;
  end loop;
  delete from public.biseo_items where user_id = p_user;
  delete from public.biseo_devices where user_id = p_user;
  delete from public.biseo_messages where user_id = p_user;
  delete from public.biseo_calls where user_id = p_user;
  delete from public.biseo_profiles where user_id = p_user;
  delete from public.biseo_push_log where user_id = p_user;
end $$;
revoke all on function public.biseo_forget_user(uuid) from public, anon, authenticated;

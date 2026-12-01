-- IM 비서 4단계: 함께 쓰는 목록 (팀·가족 공유, 맡기기, 초대 코드)

create table if not exists public.biseo_spaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.biseo_space_members (
  space_id uuid not null references public.biseo_spaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default '',
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (space_id, user_id)
);
create index if not exists biseo_space_members_user on public.biseo_space_members(user_id);

create table if not exists public.biseo_invites (
  code text primary key,
  space_id uuid not null references public.biseo_spaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days'
);

create table if not exists public.biseo_shared (
  space_id uuid not null references public.biseo_spaces(id) on delete cascade,
  id text not null,
  kind text not null check (kind in ('task', 'group')),
  data jsonb not null default '{}'::jsonb,
  deleted boolean not null default false,
  updated_at bigint not null default 0,
  updated_by uuid default auth.uid(),
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (space_id, id)
);
create index if not exists biseo_shared_pull on public.biseo_shared(server_updated_at);

drop trigger if exists biseo_shared_touch on public.biseo_shared;
create trigger biseo_shared_touch before insert or update on public.biseo_shared
  for each row execute function public.biseo_touch();

-- 내가 이 목록의 멤버인가
create or replace function public.biseo_is_member(s uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.biseo_space_members m where m.space_id = s and m.user_id = (select auth.uid()));
$$;

alter table public.biseo_spaces enable row level security;
alter table public.biseo_space_members enable row level security;
alter table public.biseo_invites enable row level security;
alter table public.biseo_shared enable row level security;

drop policy if exists "members read space" on public.biseo_spaces;
create policy "members read space" on public.biseo_spaces for select to authenticated using (public.biseo_is_member(id));
drop policy if exists "owner rename space" on public.biseo_spaces;
create policy "owner rename space" on public.biseo_spaces for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

drop policy if exists "members read members" on public.biseo_space_members;
create policy "members read members" on public.biseo_space_members for select to authenticated using (public.biseo_is_member(space_id));
drop policy if exists "rename myself" on public.biseo_space_members;
create policy "rename myself" on public.biseo_space_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "members read invites" on public.biseo_invites;
create policy "members read invites" on public.biseo_invites for select to authenticated using (public.biseo_is_member(space_id));

drop policy if exists "members read shared" on public.biseo_shared;
create policy "members read shared" on public.biseo_shared for select to authenticated using (public.biseo_is_member(space_id));
drop policy if exists "members insert shared" on public.biseo_shared;
create policy "members insert shared" on public.biseo_shared for insert to authenticated with check (public.biseo_is_member(space_id));
drop policy if exists "members update shared" on public.biseo_shared;
create policy "members update shared" on public.biseo_shared for update to authenticated
  using (public.biseo_is_member(space_id)) with check (public.biseo_is_member(space_id));

-- 공유 목록 만들기 (만든 사람이 owner)
create or replace function public.biseo_create_space(p_name text, p_member_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare sid uuid; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'login required'; end if;
  insert into public.biseo_spaces(name, owner) values (left(coalesce(nullif(trim(p_name), ''), '함께 쓰는 목록'), 60), uid) returning id into sid;
  insert into public.biseo_space_members(space_id, user_id, name, role) values (sid, uid, left(coalesce(p_member_name, ''), 40), 'owner');
  return sid;
end $$;

-- 초대 코드 (6자리, 7일간)
create or replace function public.biseo_create_invite(p_space uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare c text; uid uuid := auth.uid();
begin
  if not public.biseo_is_member(p_space) then raise exception 'not a member'; end if;
  delete from public.biseo_invites where expires_at < now();
  -- 아직 유효한 코드가 있으면 그대로
  select code into c from public.biseo_invites where space_id = p_space and expires_at > now() + interval '1 day' limit 1;
  if c is not null then return c; end if;
  loop
    c := substr(translate(upper(encode(extensions.gen_random_bytes(9), 'base64')), '+/=0O1IL', ''), 1, 6);
    exit when length(c) = 6 and not exists (select 1 from public.biseo_invites where code = c);
  end loop;
  insert into public.biseo_invites(code, space_id, created_by) values (c, p_space, uid);
  return c;
end $$;

-- 코드로 참여
create or replace function public.biseo_join_space(p_code text, p_member_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare sid uuid; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'login required'; end if;
  select space_id into sid from public.biseo_invites where code = upper(trim(p_code)) and expires_at > now();
  if sid is null then raise exception 'invalid code'; end if;
  insert into public.biseo_space_members(space_id, user_id, name) values (sid, uid, left(coalesce(p_member_name, ''), 40))
    on conflict (space_id, user_id) do nothing;
  return sid;
end $$;

-- 나가기 (마지막 사람이 나가면 목록 삭제, owner가 나가면 다음 사람이 owner)
create or replace function public.biseo_leave_space(p_space uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); next_owner uuid;
begin
  delete from public.biseo_space_members where space_id = p_space and user_id = uid;
  select user_id into next_owner from public.biseo_space_members where space_id = p_space order by joined_at limit 1;
  if next_owner is null then
    delete from public.biseo_spaces where id = p_space;
  else
    update public.biseo_space_members set role = 'owner' where space_id = p_space and user_id = next_owner
      and not exists (select 1 from public.biseo_space_members where space_id = p_space and role = 'owner');
    update public.biseo_spaces set owner = next_owner where id = p_space and owner = uid;
  end if;
end $$;

-- 멤버 내보내기 (owner만)
create or replace function public.biseo_remove_member(p_space uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.biseo_spaces where id = p_space and owner = auth.uid()) then raise exception 'owner only'; end if;
  if p_user = auth.uid() then raise exception 'use leave'; end if;
  delete from public.biseo_space_members where space_id = p_space and user_id = p_user;
end $$;

revoke all on function public.biseo_create_space(text, text), public.biseo_create_invite(uuid), public.biseo_join_space(text, text),
  public.biseo_leave_space(uuid), public.biseo_remove_member(uuid, uuid) from public, anon;
grant execute on function public.biseo_create_space(text, text), public.biseo_create_invite(uuid), public.biseo_join_space(text, text),
  public.biseo_leave_space(uuid), public.biseo_remove_member(uuid, uuid) to authenticated;
revoke all on function public.biseo_is_member(uuid) from public, anon;
grant execute on function public.biseo_is_member(uuid) to authenticated;

-- 실시간 반영
do $$ begin
  alter publication supabase_realtime add table public.biseo_shared;
exception when duplicate_object then null; when undefined_object then null; end $$;

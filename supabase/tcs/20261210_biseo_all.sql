-- IM Keeper 서버 표를 TCS 프로젝트(tcs)로 옮김 — aim 의 biseo_* 전체를 한 번에 만든다.
-- 다시 실행해도 안전. (aim 쪽 migrations/ 는 기록용으로 그대로 둠)
-- TCS 와 한 로그인(auth.users)을 쓰므로 토큰·6자리 코드 연결은 쓰지 않는다 (biseo_tcs_links.token 은 비워 둠).

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ── 공통 ──
create or replace function public.biseo_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

-- ── 내 할 일 · 그룹 · 설정 ──
create table if not exists public.biseo_items (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  kind text not null check (kind in ('task', 'group', 'settings')),
  data jsonb not null,
  deleted boolean not null default false,
  updated_at bigint not null,
  server_updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create index if not exists biseo_items_pull_idx on public.biseo_items(user_id, server_updated_at);
drop trigger if exists biseo_items_touch on public.biseo_items;
create trigger biseo_items_touch before insert or update on public.biseo_items
  for each row execute function public.biseo_touch();
alter table public.biseo_items enable row level security;
drop policy if exists "own items" on public.biseo_items;
create policy "own items" on public.biseo_items for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ── 알림 기기 ──
create table if not exists public.biseo_devices (
  token text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  platform text,
  tz text not null default 'America/Chicago',
  scheduled_until bigint not null default 0,
  updated_at timestamptz not null default now()
);
create index if not exists biseo_devices_user_idx on public.biseo_devices(user_id);
alter table public.biseo_devices enable row level security;
drop policy if exists "own devices" on public.biseo_devices;
create policy "own devices" on public.biseo_devices for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- ── 비서 대화 ──
create table if not exists public.biseo_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  actions jsonb,
  created_at timestamptz not null default now()
);
create index if not exists biseo_messages_user_idx on public.biseo_messages(user_id, created_at desc);
alter table public.biseo_messages enable row level security;
drop policy if exists "own messages read" on public.biseo_messages;
create policy "own messages read" on public.biseo_messages for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "own messages delete" on public.biseo_messages;
create policy "own messages delete" on public.biseo_messages for delete to authenticated using ((select auth.uid()) = user_id);

-- ── 알림 중복 방지 기록 (서버만) ──
create table if not exists public.biseo_push_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.biseo_push_log enable row level security;

-- ── 맞춤 루틴 ──
create table if not exists public.biseo_routines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 30),
  instruction text not null check (char_length(instruction) between 1 and 600),
  time text not null default '07:30' check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  weekdays int[] not null default '{}',
  tz text not null default 'America/Chicago',
  needs_web boolean not null default true,
  enabled boolean not null default true,
  last_run_at timestamptz,
  last_result text,
  last_error text,
  created_at timestamptz not null default now(),
  domains text[] not null default '{}'
);
create index if not exists biseo_routines_user_idx on public.biseo_routines(user_id);
create or replace function public.biseo_routines_limit()
returns trigger language plpgsql as $$
begin
  if (select count(*) from public.biseo_routines where user_id = new.user_id) >= 5 then
    raise exception '맞춤 루틴은 최대 5개까지 만들 수 있어요';
  end if;
  return new;
end $$;
drop trigger if exists biseo_routines_limit_t on public.biseo_routines;
create trigger biseo_routines_limit_t before insert on public.biseo_routines
  for each row execute function public.biseo_routines_limit();
alter table public.biseo_routines enable row level security;
drop policy if exists "routines select own" on public.biseo_routines;
create policy "routines select own" on public.biseo_routines for select using (user_id = auth.uid());
drop policy if exists "routines insert own" on public.biseo_routines;
create policy "routines insert own" on public.biseo_routines for insert with check (user_id = auth.uid());
drop policy if exists "routines update own" on public.biseo_routines;
create policy "routines update own" on public.biseo_routines for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "routines delete own" on public.biseo_routines;
create policy "routines delete own" on public.biseo_routines for delete using (user_id = auth.uid());

-- ── 장기 기억 ──
create table if not exists public.biseo_memory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  fact text not null check (char_length(fact) between 1 and 200),
  created_at timestamptz not null default now()
);
create index if not exists biseo_memory_user_idx on public.biseo_memory(user_id, created_at);
alter table public.biseo_memory enable row level security;
drop policy if exists "memory select own" on public.biseo_memory;
create policy "memory select own" on public.biseo_memory for select using (auth.uid() = user_id);
drop policy if exists "memory delete own" on public.biseo_memory;
create policy "memory delete own" on public.biseo_memory for delete using (auth.uid() = user_id);

-- ── 전화 비서 (꺼 둠) ──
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

-- ── 함께 쓰는 목록 ──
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

create or replace function public.biseo_create_space(p_name text, p_member_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare sid uuid; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'login required'; end if;
  insert into public.biseo_spaces(name, owner) values (left(coalesce(nullif(trim(p_name), ''), '함께 쓰는 목록'), 60), uid) returning id into sid;
  insert into public.biseo_space_members(space_id, user_id, name, role) values (sid, uid, left(coalesce(p_member_name, ''), 40), 'owner');
  return sid;
end $$;

create or replace function public.biseo_create_invite(p_space uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare c text; uid uuid := auth.uid();
begin
  if not public.biseo_is_member(p_space) then raise exception 'not a member'; end if;
  delete from public.biseo_invites where expires_at < now();
  select code into c from public.biseo_invites where space_id = p_space and expires_at > now() + interval '1 day' limit 1;
  if c is not null then return c; end if;
  loop
    c := substr(translate(upper(encode(extensions.gen_random_bytes(9), 'base64')), '+/=0O1IL', ''), 1, 6);
    exit when length(c) = 6 and not exists (select 1 from public.biseo_invites where code = c);
  end loop;
  insert into public.biseo_invites(code, space_id, created_by) values (c, p_space, uid);
  return c;
end $$;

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

create or replace function public.biseo_callable_members(p_space uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.user_id from public.biseo_space_members m
  join public.biseo_profiles p on p.user_id = m.user_id
  where m.space_id = p_space and p.call_ok and coalesce(p.phone, '') <> ''
    and public.biseo_is_member(p_space);
$$;
revoke all on function public.biseo_callable_members(uuid) from public, anon;
grant execute on function public.biseo_callable_members(uuid) to authenticated;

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
  delete from public.biseo_memory where user_id = p_user;
  delete from public.biseo_routines where user_id = p_user;
  delete from public.biseo_tcs_links where user_id = p_user;
end $$;
revoke all on function public.biseo_forget_user(uuid) from public, anon, authenticated;

do $$ begin
  alter publication supabase_realtime add table public.biseo_shared;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- ── 파일 첨부 (비공개 버킷) ──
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

-- ── TCS 연결 (같은 로그인이라 열쇠 없이 바로 읽음. 알림 설정·시각표만 저장) ──
create table if not exists public.biseo_tcs_links (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  member_name    text,
  role           text,
  community_id   text,
  community_name text,
  alerts         boolean not null default true,
  schedule       jsonb,
  schedule_date  text,
  linked_at      timestamptz not null default now()
);
alter table public.biseo_tcs_links enable row level security;
drop policy if exists biseo_tcs_links_own on public.biseo_tcs_links;
create policy biseo_tcs_links_own on public.biseo_tcs_links for select to authenticated using (user_id = auth.uid());

-- 서버끼리 쓰는 설정값 (서비스 키로만 읽힘)
create table if not exists public.biseo_config (k text primary key, v text not null);
alter table public.biseo_config enable row level security;
revoke all on public.biseo_config from anon, authenticated;

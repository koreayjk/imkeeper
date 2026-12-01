-- =====================================================================
--  🤝 IM비서 연결 — 관리자가 IM비서에서 보고·미팅 기록 제출 현황을 받아 보게
--
--   흐름
--    1) TCS 내 정보 → 「IM비서 연결」 → 6자리 코드 (10분)
--    2) IM비서 → 더보기 → TCS 연결 → 코드 입력
--    3) IM비서 서버가 biseo-bridge 함수로 코드를 내고 '연결 열쇠' 를 받음
--       열쇠는 해시로만 저장합니다. 비밀번호는 오가지 않습니다.
--
--   선교사님들은 아무것도 하지 않습니다 — 지금처럼 TCS 노트에 씁니다.
--   IM비서는 읽기만 합니다 (누가 썼나 / 안 썼나 / 연락처).
--
--  Supabase → SQL Editor 에 붙여넣고 실행하세요. (재실행해도 안전)
-- =====================================================================
create table if not exists public.biseo_links (
  id            uuid primary key default gen_random_uuid(),
  member_id     uuid not null references public.members(id) on delete cascade,
  community_id  uuid not null,
  code          text,
  code_expires  timestamptz,
  token_hash    text unique,
  linked_at     timestamptz,
  last_seen     timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists biseo_links_code_idx on public.biseo_links (code) where code is not null;
create index if not exists biseo_links_member_idx on public.biseo_links (member_id);

alter table public.biseo_links enable row level security;
drop policy if exists biseo_links_own on public.biseo_links;
create policy biseo_links_own on public.biseo_links
  for select to authenticated using (member_id = auth.uid());
drop policy if exists biseo_links_own_del on public.biseo_links;
create policy biseo_links_own_del on public.biseo_links
  for delete to authenticated using (member_id = auth.uid());

-- 연결 코드 받기 (학생·학부모는 안 됨)
create or replace function public.biseo_link_code()
returns text language plpgsql security definer set search_path = public as $$
declare me record; c text; tries int := 0;
begin
  select id, community_id, community_role, status into me from public.members where id = auth.uid();
  if me.id is null or me.status <> 'approved' then raise exception '로그인이 필요해요'; end if;
  if me.community_role in ('student','parent','store_bot') then raise exception '교직원 이상만 연결할 수 있어요'; end if;
  delete from public.biseo_links where member_id = me.id and linked_at is null;
  loop
    c := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from public.biseo_links where code = c and code_expires > now());
    tries := tries + 1; if tries > 20 then raise exception '잠시 후 다시 해 주세요'; end if;
  end loop;
  insert into public.biseo_links (member_id, community_id, code, code_expires)
  values (me.id, me.community_id, c, now() + interval '10 minutes');
  return c;
end $$;
revoke all on function public.biseo_link_code() from public, anon;
grant execute on function public.biseo_link_code() to authenticated;
NOTIFY pgrst, 'reload schema';

-- 다리 함수(biseo-bridge) 와 IM비서 서버가 같이 쓰는 비밀값 — 서비스 키로만 읽힘
create table if not exists public.biseo_bridge_config (k text primary key, v text not null);
alter table public.biseo_bridge_config enable row level security;
revoke all on public.biseo_bridge_config from anon, authenticated;
insert into public.biseo_bridge_config values ('secret', encode(gen_random_bytes(32),'hex')) on conflict (k) do nothing;

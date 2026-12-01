-- IM 비서 ↔ TCS 연결 (관리자가 TCS 보고·미팅 기록 제출 현황을 받아 봄)
-- 열쇠(token)는 TCS 다리 함수(biseo-bridge)에 낼 때만 씀. 다리 함수는 공유 비밀값도 함께 요구하므로
-- 열쇠만으로는 아무것도 못 읽음.
create table if not exists public.biseo_tcs_links (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  token          text not null,
  member_name    text,
  role           text,
  community_id   text,          -- 지금 보는 공동체 (총관리자는 바꿀 수 있음)
  community_name text,
  alerts         boolean not null default true,
  schedule       jsonb,         -- 마지막으로 받은 마감·미팅 시각 (cron 이 언제 확인할지 정할 때 씀)
  schedule_date  text,
  linked_at      timestamptz not null default now()
);
alter table public.biseo_tcs_links enable row level security;
drop policy if exists biseo_tcs_links_own on public.biseo_tcs_links;
create policy biseo_tcs_links_own on public.biseo_tcs_links for select to authenticated using (user_id = auth.uid());
-- 앱은 열쇠 칸을 못 읽게 (열 단위 권한)
revoke all on public.biseo_tcs_links from anon, authenticated;
grant select (user_id, member_name, role, community_id, community_name, alerts, schedule, schedule_date, linked_at)
  on public.biseo_tcs_links to authenticated;

-- 서버끼리 쓰는 설정값 (서비스 키로만 읽힘)
create table if not exists public.biseo_config (k text primary key, v text not null);
alter table public.biseo_config enable row level security;
revoke all on public.biseo_config from anon, authenticated;

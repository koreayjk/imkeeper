-- TCS 이메일 자동 연결을 사용자가 직접 끊었을 때 다시 자동으로 붙지 않게 하는 표 (서버 함수만 읽고 씀)
create table if not exists public.biseo_tcs_optout (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.biseo_tcs_optout enable row level security;

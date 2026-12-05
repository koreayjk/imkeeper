-- 비서의 장기 기억: 사용자가 말한 오래 가는 사실. 쓰기는 서버(서비스 키)만, 앱은 내 것만 보고 지울 수 있음.
create table if not exists public.biseo_memory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  fact text not null check (char_length(fact) between 1 and 200),
  created_at timestamptz not null default now()
);
create index if not exists biseo_memory_user_idx on public.biseo_memory (user_id, created_at);
alter table public.biseo_memory enable row level security;
drop policy if exists "memory select own" on public.biseo_memory;
create policy "memory select own" on public.biseo_memory for select using (auth.uid() = user_id);
drop policy if exists "memory delete own" on public.biseo_memory;
create policy "memory delete own" on public.biseo_memory for delete using (auth.uid() = user_id);

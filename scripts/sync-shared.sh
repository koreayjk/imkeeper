#!/bin/sh
# 앱의 일정 계산 코드를 서버 함수(Deno)로 복사 (import 경로에 .ts 붙임)
cd "$(dirname "$0")/.."
for f in types dates logic scheduler; do
  sed -E "s#from '\./([a-z]+)'#from './\1.ts'#g" src/$f.ts > supabase/functions/_shared/$f.ts
done

# IM Keeper (구 IM 비서) — Claude Code 안내

AI 할 일 비서 앱. 사용자(Moses)는 한국어로 대화하고, 짧고 구조적인 답을 좋아함. App Store · Google Play 출시 준비 중.
자세한 출시 절차는 `docs/` 와 함께 보낸 「IM_Keeper_출시가이드.pdf」 참고.

## 스택
- Expo SDK 58 / React Native 0.88 / TypeScript. 라우터 없이 `App.tsx` 하나에서 탭·시트를 관리 (AGENTS.md의 Expo Router 안내는 이 프로젝트엔 해당 없음)
- 상태: `src/store.ts` (AsyncStorage + Supabase 동기화, last-write-wins). 개인 → `biseo_items`, 함께 쓰는 목록 → `biseo_shared`
- 서버: Supabase 프로젝트 **tcs** (`bbfvnmlrdtzmcwfadjqw`) — TCS와 같은 로그인·DB 사용 (2026-12 aim에서 이전. aim은 다른 앱과 공유라 건드리지 않음; 표 정의는 `supabase/tcs/20261210_biseo_all.sql`). 전화 비서(biseo /call·biseo-hook)는 tcs에 배포하지 않음. Edge Functions:
  - `biseo` — /ai, /notify, /call(꺼 둠), /delete-account, /cron (pg_cron 5분마다). verify_jwt 켬, `import_map_path: deno.json`
  - `biseo-sort` — ✨ AI 정리 (Haiku). verify_jwt 끔, 로그인 토큰 직접 확인
  - `biseo-tcs` — TCS 제출 현황 + /cron (pg_cron `biseo-tcs-every-5min`, x-cron-secret = `biseo_config.cron_secret`)
  - `biseo-routine` — 맞춤 루틴(말로 정한 "매일 ○시에 ○○ 알려줘"를 AI가 웹 검색으로 실행). /parse /run /cron(pg_cron `biseo-routine-every-5min`, x-cron-secret) /probe. verify_jwt 끔. 표 `biseo_routines`
  - `biseo-hook` — Vapi 통화 결과 (전화 비서 꺼 둠)
  - 공용 코드 `supabase/functions/_shared` 는 `scripts/sync-shared.sh` 로 `src/`(types·dates·logic·scheduler)에서 복사
- 비밀값: `ANTHROPIC_API_KEY` (있음). Vapi 키들은 필요 없음.
- 로그인: 이메일 링크 · Apple(네이티브 id token) · Google(OAuth PKCE). 돌아올 주소 `imbiseo://auth`, 웹은 현재 페이지

## TCS 연동 (koreayjk/imessenger, Supabase 프로젝트 **tcs** `bbfvnmlrdtzmcwfadjqw`)
- 선교사들은 TCS 노트의 보고·기록 노트북(공동체 양식 `note_templates.notebook/schedule`)에 씀. IM Keeper는 읽기만.
- TCS 내 프로필 → 「🤝 IM Keeper 연결」 6자리 코드 → IM Keeper 더보기 → TCS 제출 현황에 입력
- TCS 쪽 `biseo-bridge` 함수 (x-bridge-secret = tcs `biseo_bridge_config.secret` = aim `biseo_config.tcs_bridge_secret`)
- 데일리보고서 마감 21:30(수 18:30), 미팅 끝 1시간 뒤 기록 없으면 관리자에게 푸시
- **TCS 저장소 작업은 묻지 말고 main 에 바로 올리기** (사용자 지시)

## 웹판 (시험용)
- `npx expo export -p web && python3 scripts/build-web.py docs/app/index.html` → 이 저장소 main 에 올리면
  `https://koreayjk.github.io/imkeeper/app/` 로 배포됨 (GitHub Pages: Settings › Pages › main / `docs`)
- 개인정보·약관: `docs/legal.html` → `https://koreayjk.github.io/imkeeper/legal.html` (`src/config.ts` 의 `LEGAL_URL`)

## 주요 기능 위치
- 빠른 입력 `src/ui/QuickAdd.tsx` (+ `src/parse.ts`: 날짜·시간·「긴급」·「!」·`#그룹`·`@이름`)
- ✨ AI 정리 `src/ui/SortSheet.tsx`, `src/sort.ts`
- 🚩긴급 · 하위 항목 · 미리 알림(early) — `src/types.ts`, `src/scheduler.ts`, `src/ui/EditSheet.tsx`, `src/ui/TaskRow.tsx`
- 빠른 추가: `imbiseo://add?text=…`, 잠금화면 위젯 `src/widgets/QuickAddWidget.tsx`, 안내 `src/ui/QuickGuideSheet.tsx`
- TCS 제출 현황 `src/ui/TcsSheet.tsx`, `src/tcs.ts`
- 맞춤 루틴 `src/ui/RoutinesSheet.tsx`, `src/routines.ts` · 중요도 매트릭스 `src/ui/MatrixSheet.tsx`, `src/eisenhower.ts`
- 주의: 동아·조선·중앙·한겨레·연합·매경은 AI 크롤러를 막아 루틴에서 직접 못 읽음 (경향·한국경제·KBS·SBS·뉴시스는 가능)
- AI 전화 비서: `src/config.ts` 의 `CALLS_ENABLED = false` 로 숨김

## 클라우드(Claude Code on the web)에서 작업할 때
- 환경 변수(환경 설정 화면에서 넣음): `EXPO_TOKEN`(expo.dev › Access tokens), `SUPABASE_ACCESS_TOKEN`(supabase.com › Account › Access Tokens)
- 서버 배포: `npx supabase functions deploy <이름> --project-ref bbfvnmlrdtzmcwfadjqw` (biseo 는 `--import-map supabase/functions/deno.json`)
- iOS 빌드: `npx eas-cli build -p ios --profile production --non-interactive` → `npx eas-cli submit -p ios --latest --non-interactive`
  - 첫 빌드 전에 Apple 인증서를 한 번 만들어 둬야 함: expo.dev › 프로젝트 › Credentials 에서 App Store Connect API 키(.p8) 등록, 또는 Mac에서 첫 빌드 1회
- 폰 확인은 TestFlight. 코드만 바뀐 작은 수정은 `npx eas-cli update` (OTA)

## 확인 명령
```
npx tsc --noEmit
sh scripts/sync-shared.sh && deno check supabase/functions/biseo/index.ts
npx expo prebuild -p ios --no-install --clean   # 위젯 타깃 생성 확인 (ios/ 는 커밋하지 않음)
```

## 남은 일
1. `biseo` 서버 함수 다시 배포 — 공용 scheduler(🚩긴급·⏳미리 알림 반영), ai.ts(urgent·subtasks·early, 이름 IM Keeper, 전화 제안 빼기)
   `supabase functions deploy biseo --import-map supabase/functions/deno.json`
2. Mac에서 `npx eas-cli build -p ios --profile production` → TestFlight → 알림·위젯·로그인 실기기 확인
3. Google OAuth 동의 화면 앱 이름 IM Keeper · 출시 전 '게시'
4. 미팅별 맞춤 보고 양식 (FLA·SOT·필잇·온택·ANTS 설명 받으면 TCS `note_templates` 수정)
5. 출시 전 USPTO 'IM KEEPER' 상표 조회

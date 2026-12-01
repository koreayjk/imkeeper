# IM Keeper — 할 일 + 강한 알림 앱 (1단계)

적고 → 분류하고 → 체크하는 것만 하는 단순한 할 일 앱입니다. 1단계는 로그인이나 서버 없이 폰 안에서만 동작합니다.

## 쓰는 법
- 아래 입력칸에 한 줄로 적으면 날짜·시간·반복을 자동으로 알아듣습니다.
  - `내일 오후 3시 학부모 미팅 #INTO` → 내일 15:00, INTO유학 그룹
  - `매주 금요일 주간보고!` → 매주 금요일, **강한 알림**(끝에 `!`)
  - `평일 9시 큐티`, `매월 15일 재무보고서`, `12/5 MOU 서명`, `다음주 화요일 발표`
- 동그라미 탭 = 완료 (4초 안에 되돌리기 가능) / 줄을 탭하면 수정·삭제
- 오른쪽 위 **그룹**에서 그룹 추가·이름 변경·색 변경·순서 변경

## 알림 규칙
| | 보통 | 강하게 |
|---|---|---|
| 미리 알림 | – | 30분 전 |
| 정시 | ✅ | ✅ (집중 모드에서도 울림) |
| 안 했을 때 | 2시간마다 3번 | 완료할 때까지 30분마다 (6시간 뒤부터 2시간마다) |

- 시간을 안 정한 일은 그날 아침 9시에 알림
- 밤 11시~아침 7시에는 다시 알림을 보내지 않고 아침 7시로 모음
- 매일 아침 7:30 브리핑 (오늘 할 일 + 밀린 일)
- 알림에서 바로 **✅ 완료 / ⏰ 1시간 뒤** 선택 가능
- 같은 시각에 울릴 알림은 하나로 묶음. 앱 아이콘 배지에 밀린 일 개수 표시

## 아이폰에 설치하기 (Mac에서, TestFlight 방식)
```bash
cd imbiseo
npm install
npm install -g eas-cli
eas login            # Expo 계정 (없으면 expo.dev에서 무료 가입)
eas init             # 프로젝트 연결
eas build -p ios --profile production     # 애플 개발자 계정으로 로그인하라고 나오면 로그인
eas submit -p ios --latest                # App Store Connect → TestFlight로 업로드
```
업로드가 끝나면 아이폰의 TestFlight 앱에서 설치하면 됩니다. 이 빌드를 그대로 App Store 심사에 제출할 수도 있습니다.

안드로이드는 `eas build -p android --profile production` 후 `eas submit -p android`로 올립니다.

## 구조
- `App.tsx` — 메인 화면
- `src/parse.ts` — 한국어 한 줄 입력 해석
- `src/logic.ts` — 반복 회차·밀린 일 계산
- `src/scheduler.ts` — 알림 계획 (iOS 예약 알림 한도 64개 → 60개 이내로 관리)
- `src/notify.ts` — 실제 알림 예약·버튼 처리
- `src/store.ts` — 기기 저장(AsyncStorage)
- `src/ui/` — 화면 구성 요소

## 2단계: 로그인 · 동기화 · AI 비서 · 서버 알림
로그인은 선택입니다. 로그인하지 않으면 1단계처럼 폰 안에서만 동작합니다.

| 기능 | 내용 |
|---|---|
| 로그인 | Apple 로그인 / 이메일 로그인 링크 |
| 동기화 | 할 일·그룹을 Supabase(aim 프로젝트, `biseo_` 테이블)에 저장, 여러 기기 자동 맞춤 |
| ✨ 비서 | Claude가 할 일 목록을 보고 우선순위 정리, 여러 개 한꺼번에 등록, 완료·옮기기 제안 (버튼을 눌러야 적용) |
| 아침 7:30 | AI 브리핑 푸시 (로그인 시 서버가 보냄) |
| 저녁 9:00 | 오늘 못 한 일 푸시 → 누르면 비서가 내일 계획 정리 |
| 서버 재알림 | 폰에 예약된 알림이 끝난 뒤(앱을 오래 안 열 때)에도 서버가 이어서 재알림 |

### 서버 구성 (이미 배포됨)
- 테이블: `biseo_items`, `biseo_devices`, `biseo_messages`, `biseo_push_log` (RLS 적용)
- Edge Function `biseo`: `/biseo/ai`(비서 대화), `/biseo/cron`(5분마다 pg_cron 실행)
- 서버 코드 수정 시: `./scripts/sync-shared.sh` 로 앱의 일정 계산 코드를 복사한 뒤 `supabase functions deploy biseo --project-ref lnrugwschlcesaaertgc`

### 직접 해야 하는 설정 (대시보드에서 1회)
1. **Claude API 키**: Supabase 대시보드 → aim 프로젝트 → Edge Functions → Secrets → `ANTHROPIC_API_KEY` 추가 (키는 console.anthropic.com에서 발급)
2. **Apple 로그인**: Authentication → Sign In / Providers → Apple 켜기 → Client IDs에 `com.imamerica.imbiseo` 추가 (네이티브 로그인은 이것만 있으면 됨)
3. **이메일 로그인 링크**: Authentication → URL Configuration → Redirect URLs에 `imbiseo://**` 추가
4. **푸시 토큰**: `eas init` 을 하면 app.json에 projectId가 들어가고, 그때부터 서버 푸시가 켜짐

## 4단계: 함께 쓰는 목록 (가족·팀)

- **팀 탭**에서 새 목록을 만들거나, 지금 쓰는 그룹을 '함께 쓰기'로 바꾸고, **초대하기**로 6자리 코드(7일간)를 보냅니다.
- 받은 사람은 팀 탭 → **코드로 참여**. (웹 주소 `?join=코드`, 앱 `imbiseo://join?code=코드` 링크로 열어도 칸이 채워짐)
- **맡기기**: 할 일 편집 → '맡길 사람', 또는 빠른 입력에 `@이름` (예: `내일 3시 차량 점검 @에녹 #센터`).
  - 남이 맡은 일은 내 오늘 목록·알림·계획에서 빠지고, 팀 탭 '내가 맡긴 일'에서 상태(진행 중/밀림/완료)를 봅니다.
  - 맡은 사람 폰으로 바로 알림, 끝내면 맡긴 사람에게 '끝냈어요' 알림.
  - 맡긴 일이 밀리면 비서 탭에 '확인 요청 보내기' 카드 → 상대 폰에 강한 알림.
- '누구나'인 일은 목록의 모두에게 보이고 알림이 갑니다.

### 서버 구성 (이미 적용됨)
- 테이블: `biseo_spaces`, `biseo_space_members`, `biseo_invites`, `biseo_shared` (멤버만 읽고 쓰기, RLS)
- 함수: `biseo_create_space`, `biseo_create_invite`, `biseo_join_space`, `biseo_leave_space`, `biseo_remove_member`
- Edge Function `biseo/notify` — 맡김·완료·확인 요청 푸시
- SQL: `supabase/migrations/20261130_biseo_sharing.sql`

## 5단계: 캘린더 · 장소 알림 · 위젯 · 파일·링크

- **캘린더**: 더보기 → '캘린더 일정 함께 보기'. 아이폰 캘린더에 있는 일정(구글·iCloud·Outlook)이 오늘·캘린더 화면에 보이고, 하루 계획은 그 시간을 비워 둠. 할 일 편집 → '📅 캘린더에도 넣기'.
  - 구글 캘린더: 아이폰 설정 › 캘린더 › 계정 › 계정 추가 › Google.
- **장소 알림**: 더보기 → 장소 알림에서 '지금 있는 곳' 또는 주소로 저장 → 할 일 편집에서 장소와 '도착하면/떠날 때' 선택. 위치 권한은 '항상' 이어야 앱이 꺼져 있어도 울림. 위치는 기기 밖으로 나가지 않음.
- **홈 화면 위젯**: 홈 화면 길게 누르기 → ＋ → IM Keeper → '오늘 할 일' (작게·중간·크게). 앱이 열릴 때마다 갱신되고, 자정에 다음 날로 넘어감.
- **링크·파일**: 빠른 입력에 링크를 붙이면 자동으로 첨부. 편집 화면에서 링크 추가·📎 파일 붙이기(25MB, 로그인 필요). 함께 쓰는 목록의 파일은 목록 사람들만 열 수 있음.
- 새 네이티브 기능이 들어갔으므로 **아이폰 빌드를 새로** 해야 함 (`eas build -p ios`). Expo Go에서는 위젯·장소 알림이 동작하지 않음.
- SQL: `supabase/migrations/20261130_biseo_files.sql` (파일 버킷과 권한)

## 전화 비서

- 할 일 편집 → '📞 비서가 전화로 물어보기', 비서 탭의 '맡긴 일' 카드 → '📞 비서가 전화로 확인', 더보기 → 전화 비서.
- 서버: `biseo/call` (전화 걸기, Vapi), `biseo-hook` (통화 결과 받기, verify_jwt 꺼짐 · x-biseo-secret 헤더로 확인).
- 필요한 Secrets: `VAPI_API_KEY`, `VAPI_PHONE_NUMBER_ID`, `BISEO_HOOK_SECRET` (선택: `VAPI_VOICE_KO`, `VAPI_VOICE_EN`, `VAPI_MODEL_PROVIDER`, `VAPI_MODEL`).
- 안전장치: AI 비서·녹음 안내, 팀원은 본인이 '비서 전화 받기'를 켠 경우만, 바깥은 업무용 번호만, 오전 8시~오후 9시, 하루 10통, 한 통 5분.
- SQL: `supabase/migrations/20261130_biseo_calls.sql`

## 6단계: 출시

- 계정 삭제: 더보기 › 계정 › 계정 삭제 (`biseo/delete-account`).
- 아이콘·스플래시: `assets/` (다시 만들려면 `tools/icons.py`).
- 개인정보·약관·지원 페이지: `docs/legal.html` → 웹에 올리고 `src/config.ts`의 `LEGAL_URL` 바꾸기.
- 자세한 순서는 'IM Keeper_출시가이드.pdf'.

## 비용 관리 (AI)

- AI 비서 대화는 한 사람당 하루 30번까지 (`BISEO_AI_DAILY` Secret으로 바꿀 수 있음).
- 아침 브리핑은 더 싼 모델 `claude-haiku-5-5` 사용 (`BISEO_BRIEF_MODEL`로 바꿀 수 있음).
- 매번 같은 지시문은 캐시해서 다시 보낼 때 비용을 줄임. 지난 대화는 8개만 함께 보냄.
- 비서에게 "○○학교에 전화해서 서류 마감일 물어봐 줘"라고 하면 '전화' 버튼을 제안하고, 누르면 전화 비서 화면이 채워진 채로 열림.

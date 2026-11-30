# IM 비서 — 할 일 + 강한 알림 앱 (1단계)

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

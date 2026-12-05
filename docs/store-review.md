# 심사 제출용 안내 (App Store · Google Play)

> 장소 알림(백그라운드 위치)을 1.0에 넣기로 했으므로, 두 스토어 모두 위치 사용을 따로 설명해야 합니다.
> 아래 영문 문구는 심사 메모·선언 양식에 그대로 붙여 넣으세요.

## 1. 앱이 위치를 쓰는 방식 (사실)
- 용도: 사용자가 저장한 장소(집·교회·학교 등)에 **도착하거나 떠날 때** 그 장소에 걸어 둔 할 일을 알려줌.
- 방식: 기기의 지오펜스(영역 진입·이탈 감지)만 사용. 이동 경로를 기록하거나 계속 추적하지 않음.
- **저장한 장소와 위치는 기기 안에서만 씀. 서버로 보내지 않음** (`src/store.ts` 에서 설정을 올릴 때 `places` 를 뺌).
- 장소 알림을 건 할 일이 하나도 없으면 감시를 끔 (`syncGeofences`).
- 권한을 묻기 전에 앱 안에서 먼저 용도를 설명하는 안내 창을 보여 줌 (`confirmDisclosure`, 처음 한 번).
- 위치를 허용하지 않아도 앱의 나머지 기능은 모두 씀.

## 2. Apple — App Review 메모 (App Store Connect › 앱 심사 › 메모)
```
IM Keeper is a to-do app with reminders. "Place reminders" is an optional feature.

Location use: Users can save places (e.g. home, church, school) and attach a to-do to a place.
The app then notifies the user when they arrive at or leave that place, using the system geofencing
(region monitoring). The app does not record or track the user's movements.
Saved places and location are processed on the device only and are never sent to our servers.
Geofencing is active only while at least one unfinished to-do is attached to a place.
Before requesting permission, the app shows an explanation screen. The feature works only with
"Always" location permission, because arrival/leave events must be detected while the app is closed.
The rest of the app works without location permission.

How to test: More tab > "Place alerts" > save a place with the button "Save current location" (Korean UI: "지금 있는 곳으로 저장") >
open any to-do > pick that place and choose "On arrival" / "On leaving" (Korean UI: "도착하면" / "떠날 때").
Allow location "Always" when asked.

Sign-in: Sign in with Apple (or Google / email link). [심사용 계정이 필요하면 여기에 적기]
AI features (assistant, sorting, custom routines) send the text the user writes and the to-do list
to Anthropic (Claude) to generate answers. The assistant can also use web search for up-to-date facts
(queries do not include the user's task details) and remembers lasting facts the user states (e.g. their
work); users can turn this off and view/delete every memory in More > "What the assistant remembers".
This is described in the in-app privacy policy.
```
- `UIBackgroundModes` 에 `location` 이 들어 있음(`app.json`). 심사에서 "왜 필요한가" 질문이 오면 위 메모로 답변.
  - **실기기 확인 필요:** 지오펜스는 보통 `location` 백그라운드 모드 없이도 영역 감지가 되지만, 이 앱에서 빼도 되는지는 실기기에서 확인해야 함. 확인 전에는 그대로 둠.
- 로그인이 필요한 앱이라 심사팀이 쓸 수 있는 방법을 줘야 함 (Apple 로그인 가능 / 심사용 계정).

## 3. Apple — 앱 개인정보 (App Privacy) 답변 초안
| 항목 | 수집 | 비고 |
|---|---|---|
| 연락처 정보 · 이메일 | 예 | 로그인. 앱 기능용, 추적 아님 |
| 사용자 콘텐츠 (할 일·메모·AI에 쓴 글·비서 기억) | 예 | 동기화·AI. 추적 아님 |
| 식별자 (푸시 토큰) | 예 | 알림 보내기 |
| **위치** | **아니오** | 기기 안에서만 처리, 서버로 보내지 않음 |
| 캘린더 일정 | 아니오 | 기기 안에서만 |
- 추적(Tracking): 없음. 제3자 광고 없음.
- 제3자 처리: Anthropic(AI 답변), Supabase(저장), Expo(푸시) — 개인정보 처리방침(`docs/legal.html`)에 적혀 있음.

## 4. Google Play — 백그라운드 위치 선언 (Play Console › 앱 콘텐츠 › 민감한 권한)
권한: `ACCESS_BACKGROUND_LOCATION` (+ `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`)

기능 설명(영문):
```
Place reminders: the user saves a place and attaches a to-do to it. The app notifies the user when
they arrive at or leave that place, even when the app is closed. This requires background location
access (geofencing). The app does not record or track the user's movements. Saved places and
location stay on the device and are never sent to a server. The feature is optional; the rest of
the app works without it.
```
- **앱 안 공개(Prominent disclosure):** 권한을 묻기 전에 보여 주는 안내 창이 이미 있음 (`src/places.ts`의 `confirmDisclosure`). 문구:
  "장소 알림을 위해 위치를 써요 — 저장한 장소에 도착하거나 떠날 때 알려드리려고, 앱을 닫아 두어도 위치를 확인해요 …"
- **시연 영상 필요:** Play 는 이 기능을 보여 주는 짧은 영상(장소 저장 → 안내 창 → 권한 허용 → 알림)을 요구함. 실기기에서 찍어서 올려야 함.
- 데이터 보안(Data safety) 양식: 위치 "수집 안 함(기기 안에서만 처리)", 이메일·사용자 콘텐츠·푸시 토큰은 수집으로 표시.

## 5. 실기기 확인 목록 (TestFlight 단계)
1. 장소 저장 → 할 일에 장소 연결 → 처음 권한 요청 전에 **안내 창**이 뜨는가
2. "항상 허용"을 고른 뒤 그 장소에 도착/출발하면 알림이 오는가 (앱을 완전히 닫은 상태에서)
3. 위치를 거부하면 "나중에" 또는 거부 후에도 앱이 정상 동작하는가
4. 할 일을 끝내거나 장소를 지우면 감시가 꺼지는가 (배터리·상단 위치 아이콘)
5. 다른 기기에서 로그인했을 때 저장한 장소가 서버에서 오지 않는가 (의도한 동작: 기기별로 따로 저장)

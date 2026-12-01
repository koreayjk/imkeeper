// IM 비서 서버 함수
//   POST /functions/v1/biseo/ai    — AI 비서 대화 (앱에서 로그인 토큰으로 호출)
//   POST /functions/v1/biseo/notify  — 함께 쓰는 목록 소식 (맡김·완료·확인 요청)
//   POST /functions/v1/biseo/call    — 전화 비서: 대신 전화해서 묻기
//   POST /functions/v1/biseo/delete-account — 계정 삭제
//   POST /functions/v1/biseo/cron  — 5분마다 pg_cron 이 호출 (재알림·브리핑·저녁 점검)
import { cors } from '../_shared/server.ts';
import { handleAi } from './ai.ts';
import { handleCron } from './cron.ts';
import { handleNotify } from './notify.ts';
import { handleCall } from './call.ts';
import { handleDeleteAccount } from './account.ts';

Deno.serve((req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const path = new URL(req.url).pathname;
  if (path.endsWith('/cron')) return handleCron();
  if (path.endsWith('/notify')) return handleNotify(req);
  if (path.endsWith('/call')) return handleCall(req);
  if (path.endsWith('/delete-account')) return handleDeleteAccount(req);
  return handleAi(req);
});

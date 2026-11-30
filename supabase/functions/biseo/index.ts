// IM 비서 서버 함수
//   POST /functions/v1/biseo/ai    — AI 비서 대화 (앱에서 로그인 토큰으로 호출)
//   POST /functions/v1/biseo/cron  — 5분마다 pg_cron 이 호출 (재알림·브리핑·저녁 점검)
import { cors } from '../_shared/server.ts';
import { handleAi } from './ai.ts';
import { handleCron } from './cron.ts';

Deno.serve((req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const path = new URL(req.url).pathname;
  if (path.endsWith('/cron')) return handleCron();
  return handleAi(req);
});

// IM Keeper — 맞춤 루틴: 사용자가 말로 정한 "매일 ○시에 ○○ 알려줘"를 서버가 그 시간에 AI로 실행해서 푸시로 알려줌 (읽기 전용)
//   POST /biseo-routine/parse  { text, tz, today }  → 말을 루틴(제목·지시문·시간·요일)으로 정리해 돌려줌 (저장은 앱이 사용자 확인 뒤)
//   POST /biseo-routine/run    { id }               → 내 루틴을 지금 한 번 실행 (하루 20번까지)
//   POST /biseo-routine/cron   (x-cron-secret)      → 5분마다 pg_cron 이 호출, 시간이 된 루틴 실행
//   POST /biseo-routine/probe  (x-cron-secret)      → 서버 AI가 웹을 읽을 수 있는지 시험
//  verify_jwt 끔 — 로그인 토큰 또는 cron 비밀값을 직접 확인.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const MODEL = Deno.env.get('BISEO_ROUTINE_MODEL') ?? 'claude-sonnet-5-5';
const RUN_DAILY = 20;
const WINDOW_MIN = 6;
const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

/** 사용자 시간대와 서버 시간대의 차이(ms): 서버 시각에 더하면 그 사람의 현지 시각 */
function shiftFor(tz: string, at: number): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(at)).map((x) => [x.type, x.value]),
  );
  const userOff = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at / 1000) * 1000;
  return userOff - -new Date(at).getTimezoneOffset() * 60_000;
}
const validTz = (tz: unknown) => { try { new Intl.DateTimeFormat('en-US', { timeZone: String(tz) }); return String(tz); } catch { return 'America/Chicago'; } };

async function claude(body: Record<string, unknown>) {
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) throw new Error('ANTHROPIC_API_KEY 가 설정되지 않았어요');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, ...body }),
  });
  if (!res.ok) throw new Error(`AI 응답 오류 ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return await res.json();
}

type Block = { type: string; name?: string; input?: Record<string, unknown>; text?: string; content?: unknown };

// ───── 말 → 루틴 ─────
const PARSE_SYSTEM = `당신은 'IM Keeper'의 맞춤 루틴 도우미입니다. 사용자가 말로 적은 요청을, 서버가 정해진 시간에 AI로 실행할 '루틴'으로 정리합니다.
루틴은 읽기 전용입니다: 정보를 찾고, 요약하고, 정리해서 알려주는 일만 합니다.
- ok=false 로 하고 reason 에 이유를 쓰는 경우: 메시지·메일·결제처럼 무언가를 보내거나 바꾸는 일, 로그인이 필요한 개인 계정(메일함·은행 등), 몇 초 단위 감시, 파일 작업, 위험하거나 불법적인 일.
- title: 12자 이내 짧은 이름.
- instruction: 실행할 때 AI에게 줄 지시문. 사용자의 요청을 빠짐없이, 구체적으로 한국어로 씁니다(개수·분야·형식 포함). 400자 이내.
- time: 24시간 HH:MM. 말하지 않았으면 07:30.
- weekdays: 0=일..6=토 배열. '매일'이거나 말이 없으면 빈 배열, '평일'이면 [1,2,3,4,5], '주말'이면 [0,6].
- domains: 사용자가 특정 사이트·언론사를 지정했으면 그 도메인(예: 동아일보 → donga.com, 최대 3개). 지정하지 않았으면 빈 배열.
- needsWeb: 최신 정보(뉴스·날씨·행사·시세 등)가 필요하면 true, 성경 묵상·격려 말씀·회고 질문처럼 검색이 필요 없으면 false.`;

const PARSE_TOOL = {
  name: 'routine',
  description: '정리한 맞춤 루틴',
  input_schema: {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      reason: { type: 'string', description: 'ok=false 일 때 사용자에게 보일 이유 (한국어, 짧게)' },
      title: { type: 'string' },
      instruction: { type: 'string' },
      time: { type: 'string' },
      weekdays: { type: 'array', items: { type: 'integer' } },
      domains: { type: 'array', items: { type: 'string' } },
      needsWeb: { type: 'boolean' },
    },
    required: ['ok'],
  },
};

// ───── 루틴 실행 ─────
const RUN_SYSTEM = `당신은 'IM Keeper'의 맞춤 루틴 실행기입니다. 사용자가 정해 둔 요청을 읽기 전용으로 수행해서 결과를 알려줍니다.
- 필요하면 웹 검색으로 최신 정보를 찾습니다. 찾은 것만 말하고, 모르면 모른다고 합니다. 지어내지 않습니다.
- 기사 본문을 그대로 옮기지 않습니다. 제목과 한두 줄 요약, 그리고 출처 링크만 씁니다.
- 한국어 존댓말, 짧고 구조적으로. 목록은 "1." 번호를 씁니다.
- 요청에 없는 행동(메시지 보내기, 결제, 계정 접근)은 하지 않습니다.
- 마지막에 반드시 deliver 도구를 호출해서 결과를 전달합니다. push_title 은 20자 이내(이모지로 시작), push_body 는 120자 이내로 핵심만, message 는 앱 화면에 남길 전체 결과입니다.`;

const DELIVER_TOOL = {
  name: 'deliver',
  description: '루틴 결과를 사용자에게 전달',
  input_schema: {
    type: 'object',
    properties: {
      push_title: { type: 'string' },
      push_body: { type: 'string' },
      message: { type: 'string' },
    },
    required: ['push_title', 'push_body', 'message'],
  },
};

interface RunOut { push_title: string; push_body: string; message: string; searches: number }

async function runRoutine(instruction: string, web: boolean, today: string, domains: string[] = []): Promise<RunOut> {
  const tools: Record<string, unknown>[] = [DELIVER_TOOL];
  if (web) tools.unshift({ type: 'web_search_20250305', name: 'web_search', max_uses: 4, ...(domains.length ? { allowed_domains: domains } : {}) });
  const messages: { role: string; content: unknown }[] = [{ role: 'user', content: `오늘: ${today}\n요청: ${instruction}` }];
  let searches = 0;
  const sources: { title: string; url: string }[] = [];
  let blockedNote = '';
  for (let round = 0; round < 5; round++) {
    let out;
    try {
      out = await claude({ max_tokens: 2500, system: RUN_SYSTEM, messages, tools, tool_choice: { type: 'auto' } });
    } catch (e) {
      // 지정한 사이트가 AI 접근을 막아 둔 경우: 사이트 지정 없이 다시 찾고, 그 사실을 알려줌
      if (domains.length && /not accessible to our user agent/.test(String(e))) {
        domains = [];
        blockedNote = '\n\n※ 지정하신 사이트는 AI가 직접 읽을 수 없어서, 다른 매체가 전한 같은 소식으로 찾았어요.';
        tools[0] = { type: 'web_search_20250305', name: 'web_search', max_uses: 4 };
        round--;
        continue;
      }
      throw e;
    }
    const blocks = (out.content ?? []) as Block[];
    for (const b of blocks) {
      if (b.type === 'server_tool_use') searches++;
      if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
        for (const r of b.content as { title?: string; url?: string }[]) if (r.url && sources.length < 6) sources.push({ title: String(r.title ?? ''), url: r.url });
      }
    }
    const d = blocks.find((b) => b.type === 'tool_use' && b.name === 'deliver');
    const text = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    if (d?.input) {
      const i = d.input as { push_title?: string; push_body?: string; message?: string };
      let message = String(i.message ?? text ?? '').slice(0, 3000);
      message += blockedNote;
      if (sources.length && !/https?:\/\//.test(message)) message += '\n\n출처\n' + sources.slice(0, 5).map((s) => `- ${s.title} ${s.url}`).join('\n');
      return { push_title: String(i.push_title ?? '📌 맞춤 루틴').slice(0, 40), push_body: String(i.push_body ?? '').slice(0, 160), message, searches };
    }
    if (out.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: out.content });
      continue;
    }
    if (text) return { push_title: '📌 맞춤 루틴', push_body: text.replace(/\s+/g, ' ').slice(0, 120), message: (text + blockedNote).slice(0, 3000), searches };
    throw new Error('AI 응답 형식 오류');
  }
  throw new Error('AI가 시간 안에 끝내지 못했어요');
}

async function sendPush(db: ReturnType<typeof admin>, userId: string, title: string, body: string) {
  const { data } = await db.from('biseo_devices').select('token').eq('user_id', userId);
  const msgs = (data ?? []).map((d) => ({ to: d.token as string, title, body, data: { open: 'assistant' }, sound: 'default', priority: 'high', channelId: 'reminders', interruptionLevel: 'active' }));
  if (!msgs.length) return 0;
  const res = await fetch('https://exp.host/--/api/v2/push/send', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(msgs) });
  if (!res.ok) console.error('push failed', res.status, await res.text());
  return msgs.length;
}

interface Routine { id: string; user_id: string; title: string; instruction: string; time: string; weekdays: number[]; tz: string; needs_web: boolean; domains: string[] }

/** 한 루틴을 실행하고 결과를 저장·푸시 */
async function execute(db: ReturnType<typeof admin>, r: Routine, push: boolean) {
  const off = shiftFor(r.tz, Date.now());
  const d = new Date(Date.now() + off);
  const today = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  try {
    const out = await runRoutine(r.instruction, r.needs_web, today, r.domains ?? []);
    await db.from('biseo_messages').insert({ user_id: r.user_id, role: 'assistant', content: `📌 ${r.title}\n${out.message}`, actions: [] });
    await db.from('biseo_routines').update({ last_run_at: new Date().toISOString(), last_result: out.message, last_error: null }).eq('id', r.id);
    if (push) await sendPush(db, r.user_id, out.push_title, out.push_body);
    return { ok: true as const, ...out };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('routine failed', r.id, msg);
    await db.from('biseo_routines').update({ last_run_at: new Date().toISOString(), last_error: msg.slice(0, 300) }).eq('id', r.id);
    return { ok: false as const, error: msg };
  }
}

async function handleCron(db: ReturnType<typeof admin>) {
  const { data: rows, error } = await db.from('biseo_routines').select('id,user_id,title,instruction,time,weekdays,tz,needs_web,domains').eq('enabled', true).limit(500);
  if (error) throw error;
  const now = Date.now();
  const due: Routine[] = [];
  for (const r of (rows ?? []) as Routine[]) {
    const l = new Date(now + shiftFor(r.tz, now));
    const mins = l.getUTCHours() * 60 + l.getUTCMinutes();
    const [h, m] = r.time.split(':').map(Number);
    const at = h * 60 + m;
    if (mins < at || mins >= at + WINDOW_MIN) continue;
    if (r.weekdays?.length && !r.weekdays.includes(l.getUTCDay())) continue;
    const day = `${l.getUTCFullYear()}-${l.getUTCMonth() + 1}-${l.getUTCDate()}`;
    const { error: dup } = await db.from('biseo_push_log').insert({ user_id: r.user_id, key: `rt:${r.id}:${day}` });
    if (!dup) due.push(r);
  }
  // 응답은 바로 돌려주고, 실행은 뒤에서 계속
  const work = (async () => {
    for (let i = 0; i < due.length; i += 3) await Promise.all(due.slice(i, i + 3).map((r) => execute(db, r, true)));
  })();
  // @ts-ignore EdgeRuntime 은 Supabase 런타임에 있음
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
  return json({ ok: true, due: due.length });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const db = admin();
    const path = new URL(req.url).pathname;

    // cron·probe: 비밀값 확인
    if (path.endsWith('/cron') || path.endsWith('/probe')) {
      const { data: cfg } = await db.from('biseo_config').select('v').eq('k', 'cron_secret').maybeSingle();
      if (!cfg?.v || req.headers.get('x-cron-secret') !== cfg.v) return json({ error: 'forbidden' }, 403);
      if (path.endsWith('/cron')) return await handleCron(db);
      const t0 = Date.now();
      const sites = new URL(req.url).searchParams.get('sites');
      if (sites) {
        const res: Record<string, string> = {};
        for (const d of sites.split(',').slice(0, 12)) {
          try {
            await claude({ max_tokens: 30, messages: [{ role: 'user', content: '안녕' }], tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 1, allowed_domains: [d] }] });
            res[d] = 'ok';
          } catch (e) { res[d] = /not accessible/.test(String(e)) ? 'blocked' : String(e).slice(0, 80); }
        }
        return json({ sites: res });
      }
      try {
        const out = await runRoutine('동아일보(donga.com)의 오늘 주요 뉴스 중 중요한 5개를 골라 제목과 한 줄 요약, 링크로 알려줘.', true, new Date().toISOString().slice(0, 10), ['donga.com']);
        return json({ ok: true, ms: Date.now() - t0, searches: out.searches, push_title: out.push_title, push_body: out.push_body, message: out.message });
      } catch (e) {
        return json({ ok: false, ms: Date.now() - t0, error: e instanceof Error ? e.message : String(e) });
      }
    }

    // 나머지는 로그인 필요
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: u } = await db.auth.getUser(jwt);
    if (!u.user) return json({ error: '로그인하면 맞춤 루틴을 쓸 수 있어요' }, 401);
    const me = u.user.id;
    const body = await req.json().catch(() => ({}));

    if (path.endsWith('/parse')) {
      const text = String(body.text ?? '').trim().slice(0, 600);
      if (!text) return json({ error: '어떤 루틴인지 적어 주세요' }, 400);
      const since = new Date(Date.now() - 86400_000).toISOString();
      const { count } = await db.from('biseo_push_log').select('key', { count: 'exact', head: true }).eq('user_id', me).like('key', 'rtparse:%').gte('sent_at', since);
      if ((count ?? 0) >= 30) return json({ error: '오늘은 루틴 정리를 더 할 수 없어요. 내일 다시 해 주세요' }, 429);
      await db.from('biseo_push_log').insert({ user_id: me, key: `rtparse:${Date.now()}` });
      const out = await claude({
        max_tokens: 800,
        system: PARSE_SYSTEM,
        messages: [{ role: 'user', content: `오늘: ${String(body.today ?? '').slice(0, 10)}\n사용자 요청: ${text}` }],
        tools: [PARSE_TOOL],
        tool_choice: { type: 'auto' },
      });
      const b = ((out.content ?? []) as Block[]).find((x) => x.type === 'tool_use');
      const i = (b?.input ?? {}) as Record<string, unknown>;
      if (!i.ok) return json({ ok: false, reason: String(i.reason ?? '이 요청은 맞춤 루틴으로 만들기 어려워요').slice(0, 200) });
      const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(i.time)) ? String(i.time) : '07:30';
      return json({
        ok: true,
        title: String(i.title ?? '맞춤 루틴').trim().slice(0, 14),
        instruction: String(i.instruction ?? text).trim().slice(0, 400),
        time,
        weekdays: Array.isArray(i.weekdays) ? [...new Set((i.weekdays as number[]).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))] : [],
        domains: Array.isArray(i.domains) ? [...new Set((i.domains as string[]).map((d) => String(d).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]).filter((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)))].slice(0, 3) : [],
        needsWeb: i.needsWeb !== false,
      });
    }

    if (path.endsWith('/run')) {
      const id = String(body.id ?? '');
      const { data: r } = await db.from('biseo_routines').select('id,user_id,title,instruction,time,weekdays,tz,needs_web,domains').eq('id', id).eq('user_id', me).maybeSingle();
      if (!r) return json({ error: '루틴을 찾지 못했어요' }, 404);
      const since = new Date(Date.now() - 86400_000).toISOString();
      const { count } = await db.from('biseo_push_log').select('key', { count: 'exact', head: true }).eq('user_id', me).like('key', 'rtrun:%').gte('sent_at', since);
      if ((count ?? 0) >= RUN_DAILY) return json({ error: `지금 실행은 하루 ${RUN_DAILY}번까지예요` }, 429);
      await db.from('biseo_push_log').insert({ user_id: me, key: `rtrun:${Date.now()}` });
      const res = await execute(db, r as Routine, false);
      return json(res.ok ? { ok: true, message: res.message } : { ok: false, error: res.error });
    }

    return json({ error: 'not found' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

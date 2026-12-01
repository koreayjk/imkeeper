// IM 비서 — 대충 적은 업무를 AI가 나눠서 정리 (그룹 · 날짜 · 긴급 · 하위 항목 · 미리 알림)
//   POST /functions/v1/biseo-sort  { text, groups:[{id,name}], today:'YYYY-MM-DD', tz, mode?:'add'|'regroup', tasks? }
//     add     : 적은 글 → 할 일 카드 여러 개 (저장은 앱에서 사용자가 확인한 뒤)
//     regroup : 이미 있는 할 일 [{id,title}] → 어느 그룹이 맞는지
//  싼 모델(Haiku)로, 하루 60번까지. verify_jwt 끔 — 로그인 토큰을 직접 확인.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const DAILY = 60;
const WD = ['일', '월', '화', '수', '목', '금', '토'];

async function claude<T>(system: string, user: string, tool: Record<string, unknown>): Promise<T> {
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) throw new Error('ANTHROPIC_API_KEY 가 설정되지 않았어요');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: Deno.env.get('BISEO_SORT_MODEL') ?? 'claude-haiku-5-5',
      max_tokens: 2000,
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: user }],
      tools: [tool],
      tool_choice: { type: 'tool', name: tool.name },
    }),
  });
  if (!res.ok) throw new Error(`AI 응답 오류 ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const out = await res.json();
  const block = out.content?.find((c: { type: string }) => c.type === 'tool_use');
  if (!block) throw new Error('AI 응답 형식 오류');
  return block.input as T;
}

const SYSTEM_ADD = `당신은 할 일 정리 비서입니다. 사용자가 대충 적은 글에서 할 일을 뽑아 하나씩 나눕니다.
규칙:
- 한 문장에 여러 일이 섞여 있으면 각각 나눕니다. 다만 한 가지 일을 위한 준비물·단계는 따로 나누지 말고 subtasks 로 넣습니다. (예: "수련회 장소 알아보고 간식 차량 챙기기" → 제목 "수련회 준비", 하위 항목 장소·간식·차량)
- title 은 짧은 명사형 한국어 (10~20자). 날짜·시간·'급함' 같은 말은 제목에서 뺍니다.
- group 은 주어진 그룹 이름 중 가장 맞는 것을 그대로 씁니다. 정말 맞는 게 없으면 빈 문자열.
- 날짜는 오늘 기준으로 YYYY-MM-DD. '금요일까지' = 다가오는 금요일. '다음주 화요일' = 다음 주의 화요일. 날짜를 말하지 않았으면 비웁니다.
- 시간은 24시간 HH:MM. '2시' 처럼 오전·오후 말이 없으면 업무 시간(오후)으로 봅니다(8~11시는 오전).
- 반복: '매일' daily(+weekdays), '매주 X요일' weekly(+weekday 0=일..6=토), '매월 N일' monthly(+monthDay). 아니면 once.
- 급함·긴급·ASAP·오늘 꼭 → urgent true. 중요·절대 잊으면 안 됨 → strong true.
- 약속·미팅·상담처럼 시간이 정해진 일은 early 에 [1440] (하루 전) 을, 마감이 있는 큰 일은 [1440] 이나 [2880] 을 넣으면 좋습니다. 작은 일은 비웁니다.
- 할 일이 아닌 말(감정, 잡담)은 버립니다. 지어내지 않습니다.`;

const ADD_TOOL = {
  name: 'tasks',
  description: '정리한 할 일',
  input_schema: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            group: { type: 'string' },
            repeat: { type: 'string', enum: ['once', 'daily', 'weekly', 'monthly'] },
            date: { type: 'string' },
            time: { type: 'string' },
            weekdays: { type: 'array', items: { type: 'integer' } },
            weekday: { type: 'integer' },
            monthDay: { type: 'integer' },
            urgent: { type: 'boolean' },
            strong: { type: 'boolean' },
            subtasks: { type: 'array', items: { type: 'string' } },
            early: { type: 'array', items: { type: 'integer' } },
            note: { type: 'string', description: '원문에 있던 세부 내용 중 제목에 못 넣은 것 (짧게, 없으면 빈 문자열)' },
          },
          required: ['title', 'group', 'repeat'],
        },
      },
    },
    required: ['items'],
  },
};

const REGROUP_TOOL = {
  name: 'regroup',
  description: '할 일마다 맞는 그룹',
  input_schema: {
    type: 'object',
    properties: {
      moves: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, group: { type: 'string' } }, required: ['id', 'group'] } },
    },
    required: ['moves'],
  },
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: u } = await db.auth.getUser(jwt);
    if (!u.user) return json({ error: '로그인하면 AI 정리를 쓸 수 있어요' }, 401);
    const me = u.user.id;

    const since = new Date(Date.now() - 86400_000).toISOString();
    const { count } = await db.from('biseo_push_log').select('key', { count: 'exact', head: true }).eq('user_id', me).like('key', 'sort:%').gte('sent_at', since);
    if ((count ?? 0) >= DAILY) return json({ error: `AI 정리는 하루 ${DAILY}번까지 쓸 수 있어요` }, 429);
    await db.from('biseo_push_log').insert({ user_id: me, key: `sort:${Date.now()}` });

    const body = await req.json().catch(() => ({}));
    const groups = (Array.isArray(body.groups) ? body.groups : []).slice(0, 40).map((g: { name?: unknown }) => String(g?.name ?? '').slice(0, 40)).filter(Boolean);
    const today = /^\d{4}-\d{2}-\d{2}$/.test(String(body.today)) ? String(body.today) : new Date().toISOString().slice(0, 10);
    const wd = WD[new Date(today + 'T12:00:00Z').getUTCDay()];
    const ctx = `오늘: ${today} (${wd}요일)\n그룹: ${groups.join(', ') || '(없음)'}`;

    if (body.mode === 'regroup') {
      const tasks = (Array.isArray(body.tasks) ? body.tasks : []).slice(0, 120)
        .map((t: { id?: unknown; title?: unknown; note?: unknown }) => `[${String(t.id)}] ${String(t.title ?? '').slice(0, 80)}${t.note ? ' — ' + String(t.note).slice(0, 60) : ''}`);
      if (!tasks.length) return json({ moves: [] });
      const out = await claude<{ moves: { id: string; group: string }[] }>(
        '할 일마다 주어진 그룹 중 가장 맞는 그룹 이름을 고릅니다. 그룹 이름은 목록에 있는 그대로 씁니다. 애매하면 지금 그룹을 그대로 둡니다(그 할 일은 빼고 답함).',
        `${ctx}\n\n할 일:\n${tasks.join('\n')}`, REGROUP_TOOL,
      );
      return json({ moves: (out.moves ?? []).filter((m) => groups.includes(m.group)) });
    }

    const text = String(body.text ?? '').trim().slice(0, 3000);
    if (!text) return json({ error: '정리할 내용을 적어 주세요' }, 400);
    const out = await claude<{ items: Record<string, unknown>[] }>(SYSTEM_ADD, `${ctx}\n\n사용자가 적은 글:\n${text}`, ADD_TOOL);
    const ok = (v: unknown, re: RegExp) => (typeof v === 'string' && re.test(v) ? v : undefined);
    const items = (out.items ?? []).slice(0, 20).map((x) => ({
      title: String(x.title ?? '').trim().slice(0, 80),
      group: groups.includes(String(x.group)) ? String(x.group) : '',
      repeat: ['once', 'daily', 'weekly', 'monthly'].includes(String(x.repeat)) ? x.repeat : 'once',
      date: ok(x.date, /^\d{4}-\d{2}-\d{2}$/),
      time: ok(x.time, /^\d{2}:\d{2}$/),
      weekdays: Array.isArray(x.weekdays) ? (x.weekdays as number[]).filter((n) => n >= 0 && n <= 6) : undefined,
      weekday: typeof x.weekday === 'number' && x.weekday >= 0 && x.weekday <= 6 ? x.weekday : undefined,
      monthDay: typeof x.monthDay === 'number' && x.monthDay >= 1 && x.monthDay <= 31 ? x.monthDay : undefined,
      urgent: !!x.urgent,
      strong: !!x.strong,
      subtasks: Array.isArray(x.subtasks) ? (x.subtasks as unknown[]).map((s) => String(s).trim().slice(0, 60)).filter(Boolean).slice(0, 12) : [],
      early: Array.isArray(x.early) ? (x.early as number[]).filter((m) => m > 0 && m <= 20160).slice(0, 3) : [],
      note: typeof x.note === 'string' ? x.note.slice(0, 300) : '',
    })).filter((x) => x.title);
    return json({ items });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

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
      system: [{ type: 'text', text: system + `\n\n답은 반드시 '${tool.name}' 도구를 호출해서 전달하세요. 일반 텍스트로 답하지 마세요.`, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: user }],
      tools: [tool],
      tool_choice: { type: 'auto' },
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
- group 은 주어진 그룹 이름 중 가장 맞는 것을 그대로 씁니다. 그룹은 너무 잘게 나누면 관리가 어렵고 너무 뭉치면 쓸모가 없습니다. 전체 5~8개가 적당하니, 조금이라도 맞는 기존 그룹이 있으면 반드시 그걸 씁니다.
- 기존 그룹 어디에도 정말 안 맞을 때만 group 은 빈 문자열로 두고 newGroup 에 새 그룹 이름을 씁니다. 새 이름은 2~6자의 넓은 영역 이름(예: '교회·사역', '가정', '학교')이며, 세부 주제(예: '수련회 간식')는 안 됩니다. 이번 글에서 새 이름이 필요한 일이 여럿이면 같은 이름을 재사용합니다.
- 날짜는 오늘 기준으로 YYYY-MM-DD. '금요일까지' = 다가오는 금요일. '다음주 화요일' = 다음 주의 화요일. 날짜를 말하지 않았으면 비웁니다.
- 시간은 24시간 HH:MM. '2시' 처럼 오전·오후 말이 없으면 업무 시간(오후)으로 봅니다(8~11시는 오전).
- 반복: '매일' daily(+weekdays), '매주 X요일' weekly(+weekday 0=일..6=토), '매월 N일' monthly(+monthDay). 아니면 once.
- 급함·긴급·ASAP·오늘 꼭 → urgent true. 중요·절대 잊으면 안 됨 → strong true.
- important 는 아이젠하워 매트릭스의 '중요함'입니다. 사용자의 사명·핵심 역할·사람(가족·성도·학생)·건강·장기 결과에 영향이 크면 true, 단순 심부름·잡무·남이 대신해도 되는 일이면 false 로 판단합니다. 급한 것과는 별개로 판단합니다(급해도 안 중요할 수 있음). 모든 일을 중요로 표시하지 마세요.
- 약속·미팅·상담처럼 시간이 정해진 일은 early 에 [1440] (하루 전) 을, 마감이 있는 큰 일은 [1440] 이나 [2880] 을 넣으면 좋습니다. 작은 일은 비웁니다.
- 사용자가 직접 정해 둔 분류·시간 습관 예시가 주어지면 그 습관을 따릅니다. 비슷한 일은 같은 그룹에 넣고, 시간을 말하지 않은 일은 비슷한 일의 시간대를 참고합니다.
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
            newGroup: { type: 'string', description: '기존 그룹에 안 맞을 때만: 넓은 영역의 새 그룹 이름(2~6자)' },
            repeat: { type: 'string', enum: ['once', 'daily', 'weekly', 'monthly'] },
            date: { type: 'string' },
            time: { type: 'string' },
            weekdays: { type: 'array', items: { type: 'integer' } },
            weekday: { type: 'integer' },
            monthDay: { type: 'integer' },
            urgent: { type: 'boolean' },
            strong: { type: 'boolean' },
            important: { type: 'boolean', description: '아이젠하워 중요함 (급함과 별개)' },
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

const cleanName = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 12);

const SYSTEM_IMPORTANCE = `당신은 아이젠하워 매트릭스 분류 비서입니다. 할 일마다 '중요함'만 판단합니다(급함은 앱이 마감으로 따로 계산합니다).
- 중요함(true): 사용자의 사명·핵심 역할, 사람(가족·성도·학생·팀원)을 세우는 일, 건강, 장기적인 결과나 큰 기한이 걸린 일, 미루면 신뢰를 잃는 일.
- 안 중요함(false): 단순 심부름·잡무·정리, 남이 대신해도 되는 일, 하지 않아도 큰 영향이 없는 일.
- 급해 보여도 중요하지 않을 수 있고, 급하지 않아도 중요할 수 있습니다. 급함은 판단에 넣지 않습니다.
- 모든 일을 중요로 표시하지 않습니다. 대략 절반 안팎이 안 중요일 수 있습니다.
- id 는 목록의 [대괄호] 값 그대로. 모든 할 일에 답합니다.`;

const IMPORTANCE_TOOL = {
  name: 'importance',
  description: '할 일마다 중요함 판단',
  input_schema: {
    type: 'object',
    properties: {
      marks: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, important: { type: 'boolean' } }, required: ['id', 'important'] } },
    },
    required: ['marks'],
  },
};

const SYSTEM_ORGANIZE = `당신은 할 일 분류 정리 비서입니다. 사용자의 할 일 전체를 보고 '그룹(분류)' 구조를 제안합니다.
원칙: 사람이 한눈에 파악할 수 있는 개수로.
- 최종 그룹은 5~8개 (할 일이 15개 미만이면 3~5개). 10개를 넘기지 않습니다.
- 한 그룹에 최소 2개 이상의 할 일이 있어야 합니다. 할 일이 1개뿐인 그룹은 가까운 그룹과 합칩니다.
- 한 그룹이 전체의 40%를 넘으면 의미가 다른 덩어리로 나눕니다.
- 그룹 이름은 2~6자의 넓은 영역 이름(예: '설교·강의', '교회행정', '가정', '개인'). 세부 주제나 날짜는 이름에 쓰지 않습니다.
- 지금 쓰는 그룹 이름 중 쓸 만한 건 그대로 유지합니다(이름을 불필요하게 바꾸지 않습니다).
- 모든 할 일은 정확히 하나의 그룹에 넣습니다. id 는 목록의 [대괄호] 값 그대로.`;

const ORGANIZE_TOOL = {
  name: 'organize',
  description: '제안하는 그룹 구조와 할 일 배정',
  input_schema: {
    type: 'object',
    properties: {
      groups: { type: 'array', items: { type: 'string' }, description: '최종 그룹 이름들' },
      assign: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, group: { type: 'string' } }, required: ['id', 'group'] } },
    },
    required: ['groups', 'assign'],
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

    if (body.mode === 'importance') {
      const list = (Array.isArray(body.tasks) ? body.tasks : []).slice(0, 80) as { id?: unknown; title?: unknown; note?: unknown; subtasks?: unknown }[];
      if (!list.length) return json({ marks: [] });
      const ids = new Set(list.map((t) => String(t.id)));
      const lines = list.map((t) => `[${String(t.id)}] ${String(t.title ?? '').slice(0, 80)}${t.note ? ' — ' + String(t.note).slice(0, 60) : ''}${t.subtasks ? ` (하위 ${Number(t.subtasks)}개)` : ''}`);
      const about = String(body.about ?? '').slice(0, 400);
      const out = await claude<{ marks: { id: string; important: boolean }[] }>(
        SYSTEM_IMPORTANCE, `오늘: ${today}${about ? `\n사용자가 직접 쓴 하루 일과·역할: ${about}` : ''}\n\n할 일 ${list.length}개:\n${lines.join('\n')}`, IMPORTANCE_TOOL,
      );
      const seen = new Set<string>();
      const marks = (out.marks ?? []).filter((m) => ids.has(String(m.id)) && typeof m.important === 'boolean' && !seen.has(String(m.id)) && seen.add(String(m.id)));
      return json({ marks: marks.map((m) => ({ id: String(m.id), important: m.important })) });
    }

    if (body.mode === 'organize') {
      const list = (Array.isArray(body.tasks) ? body.tasks : []).slice(0, 150) as { id?: unknown; title?: unknown; note?: unknown; group?: unknown }[];
      if (list.length < 4) return json({ error: '할 일이 4개 이상 있을 때 분류를 새로 정리할 수 있어요' }, 400);
      const ids = new Set(list.map((t) => String(t.id)));
      const lines = list.map((t) => `[${String(t.id)}] ${String(t.title ?? '').slice(0, 80)}${t.note ? ' — ' + String(t.note).slice(0, 50) : ''} (지금: ${String(t.group ?? '')})`);
      const out = await claude<{ groups: string[]; assign: { id: string; group: string }[] }>(
        SYSTEM_ORGANIZE, `오늘: ${today}\n지금 그룹: ${groups.join(', ') || '(없음)'}\n\n할 일 ${list.length}개:\n${lines.join('\n')}`, ORGANIZE_TOOL,
      );
      // 검증: 알 수 없는 id·그룹 버리기, 이름 정리, 10개 제한
      const names = [...new Set((out.groups ?? []).map(cleanName).filter(Boolean))].slice(0, 10);
      const assigned = new Map<string, string>();
      for (const a of out.assign ?? []) {
        const g = cleanName(a.group);
        if (ids.has(String(a.id)) && names.includes(g) && !assigned.has(String(a.id))) assigned.set(String(a.id), g);
      }
      // 배정 못 받은 일은 지금 그룹 유지(이름이 후보에 있으면) 아니면 마지막 그룹
      for (const t of list) {
        const id = String(t.id);
        if (!assigned.has(id)) assigned.set(id, names.includes(String(t.group)) ? String(t.group) : names[names.length - 1] ?? '');
      }
      // 1개짜리 그룹은 가장 큰 그룹으로 합침 (할 일이 충분할 때)
      const count = () => { const m = new Map<string, number>(); for (const g of assigned.values()) m.set(g, (m.get(g) ?? 0) + 1); return m; };
      if (list.length >= 8) {
        let m = count();
        const biggest = [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        for (const [g, n] of m) if (n < 2 && g !== biggest) for (const [id, gg] of assigned) if (gg === g) assigned.set(id, biggest!);
        m = count();
        for (let i = names.length - 1; i >= 0; i--) if (!m.has(names[i])) names.splice(i, 1);
      }
      return json({ groups: names, assign: [...assigned].map(([id, group]) => ({ id, group })).filter((a) => a.group) });
    }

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
    // 사용자가 직접 분류해 둔 습관(제목 → 그룹 · 시간)을 예시로 — 고쳐 둔 분류가 그대로 학습됨
    const ex = (Array.isArray(body.examples) ? body.examples : []).slice(0, 50)
      .map((e: { title?: unknown; group?: unknown; time?: unknown }) => `- ${String(e?.title ?? '').slice(0, 40)} → ${String(e?.group ?? '').slice(0, 20)}${/^\d{2}:\d{2}$/.test(String(e?.time)) ? ' · ' + e.time : ''}`)
      .filter((l: string) => !l.startsWith('-  →'));
    const habit = ex.length ? `\n\n이 사용자가 직접 정해 둔 분류·시간 습관 (비슷한 일은 반드시 같은 그룹·비슷한 시간대로):\n${ex.join('\n')}` : '';
    const out = await claude<{ items: Record<string, unknown>[] }>(SYSTEM_ADD, `${ctx}${habit}\n\n사용자가 적은 글:\n${text}`, ADD_TOOL);
    const ok = (v: unknown, re: RegExp) => (typeof v === 'string' && re.test(v) ? v : undefined);
    const items = (out.items ?? []).slice(0, 20).map((x) => ({
      title: String(x.title ?? '').trim().slice(0, 80),
      group: groups.includes(String(x.group)) ? String(x.group) : '',
      newGroup: groups.includes(String(x.group)) ? '' : cleanName(x.newGroup),
      repeat: ['once', 'daily', 'weekly', 'monthly'].includes(String(x.repeat)) ? x.repeat : 'once',
      date: ok(x.date, /^\d{4}-\d{2}-\d{2}$/),
      time: ok(x.time, /^\d{2}:\d{2}$/),
      weekdays: Array.isArray(x.weekdays) ? (x.weekdays as number[]).filter((n) => n >= 0 && n <= 6) : undefined,
      weekday: typeof x.weekday === 'number' && x.weekday >= 0 && x.weekday <= 6 ? x.weekday : undefined,
      monthDay: typeof x.monthDay === 'number' && x.monthDay >= 1 && x.monthDay <= 31 ? x.monthDay : undefined,
      urgent: !!x.urgent,
      strong: !!x.strong,
      important: typeof x.important === 'boolean' ? x.important : undefined,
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

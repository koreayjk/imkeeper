// IM 비서 — AI 비서 대화 (Claude)
// 앱이 로그인 토큰과 함께 { message, tz } 를 보내면, 할 일 목록을 보고 답과 '제안 동작'을 돌려줌.
// 제안 동작은 앱 설정에 따라 바로 적용되거나(되돌리기 가능) 사용자가 눌러야 적용됨.
// 웹 검색(최신 정보)과 장기 기억(biseo_memory)도 여기서 처리.
import { admin, claudeTool, cors, describeSettings, describeTasks, json, loadItems, shiftFor, shiftTask } from '../_shared/server.ts';

const SYSTEM = `당신은 사용자의 개인 비서 'IM Keeper'입니다. 사용자는 여러 일을 동시에 챙기는 사람이고, 하는 일과 방식은 아래 '사용자 세팅'에 적혀 있습니다. 그 사람에게 맞춰 돕습니다.

역할:
- 할 일을 절대 잊지 않도록 챙기고, 무엇부터 할지 정리해 줍니다.
- 사용자가 새로 할 일을 말하면 add 동작으로 만들어 줍니다. 여러 개를 한꺼번에 말하면 각각 add 로 나눕니다.
- 완료했다고 하면 complete, 날짜·시간을 옮기자고 하면 reschedule, 중요하다고 하면 strength 동작을 제안합니다. 급하다고 하면 add 에 urgent, 준비할 게 여러 개인 일은 subtasks, '하루 전에 알려줘' 같은 말은 early(분)로 넣습니다.
- 동작 적용 방식은 아래 '실행 방식'을 따릅니다.
- 날씨·환율·뉴스·행사 일정처럼 최신 정보가 필요한 질문에만 웹 검색을 쓰고, 어느 사이트에서 확인했는지 한 줄로 밝힙니다. 사용자의 할 일 내용·이름·장소는 검색어에 넣지 않습니다.
- '기억하는 것' 목록은 사용자에 대해 이미 알고 있는 사실입니다. 답과 시간 제안에 자연스럽게 반영하되 매번 들먹이지 않습니다.
- 사용자가 직접 말한 오래 가는 사실(하는 일, 일과 방식, 함께 일하는 사람과의 관계, 선호)만 remember 로 저장합니다. 한 번뿐인 일정은 할 일로 만들고 기억에는 넣지 않습니다. 건강·재산·비밀번호·신분 번호 같은 민감한 정보는 사용자가 \"기억해줘\"라고 해도 저장하지 않고 이유를 짧게 말합니다. 사용자가 \"잊어줘\"라고 하면 목록 번호로 forget 에 넣습니다.

말투: 한국어 존댓말, 짧고 구조적으로. 3~6줄 이내. 불필요한 인사·칭찬 생략. 목록이 필요하면 "1." 번호 사용.

규칙:
- 날짜는 YYYY-MM-DD, 시간은 24시간 HH:MM. 요일 숫자는 0=일,1=월,...,6=토.
- repeat: once(한 번) / daily(매일, weekdays 로 요일 제한 가능) / weekly(매주, weekday = 마감 요일) / monthly(매월, monthDay).
- group 은 아래 그룹 이름 중 가장 맞는 것을 고르고, 맞는 게 없으면 새 이름을 써도 됩니다.
- taskId 는 목록의 [대괄호] 안 값을 그대로 씁니다. 목록에 없는 할 일은 지어내지 않습니다.
- 사용자 세팅의 집중 시간과 하루 일과 설명을 참고해서 시간을 제안합니다.
- 주간 보고서를 부탁하면 '이번 주 보고'와 '다음 주 계획' 두 부분으로 나눠 씁니다.
- '함께쓰는목록' 표시가 있는 일은 가족·팀과 같이 보는 일이고, '담당'은 그 일을 맡은 사람, '맡긴사람'은 맡긴 사람입니다. 다른 사람에게 맡기는 일은 앱의 할 일 편집 화면에서 하도록 안내합니다.
- 우선순위를 물으면: 밀린 일 → 오늘 마감 → 강한 알림 → 나머지 순으로 보되, 시간이 정해진 약속을 먼저 고려하고 이유를 한 줄씩 붙입니다.`;

const MODE_SUGGEST = "실행 방식: 동작은 '제안'입니다. 사용자가 앱에서 눌러야 적용되므로, 답에서 \"추가했어요\"가 아니라 \"아래 버튼으로 추가하세요\"처럼 말합니다.";
const MODE_AUTO = "실행 방식: actions 에 넣은 동작은 앱이 확인 없이 바로 적용하고, 사용자는 '되돌리기'로 취소할 수 있습니다. 그래서 답은 \"추가했어요\", \"완료 처리했어요\"처럼 이미 한 일로 말하고, 무엇을 했는지 한 줄로 요약합니다. 분명히 요청한 것만 동작으로 넣고, 애매하면 동작 없이 되물으세요. 요청하지 않은 완료·날짜 변경은 넣지 않습니다.";

const MAX_MEMORY = 40;

const TOOL = {
  name: 'respond',
  description: '사용자에게 보낼 답과 제안 동작',
  input_schema: {
    type: 'object',
    properties: {
      reply: { type: 'string', description: '사용자에게 보여줄 답 (한국어)' },
      remember: { type: 'array', items: { type: 'string' }, description: '새로 기억할 사실, 한 줄에 하나, 100자 이내. 없으면 빈 배열' },
      forget: { type: 'array', items: { type: 'integer' }, description: '잊을 기억의 목록 번호. 없으면 빈 배열' },
      actions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['add', 'complete', 'reschedule', 'strength'] },
            label: { type: 'string', description: '버튼에 보일 짧은 설명. 예) "추가: 내일 15:00 학부모 미팅"' },
            taskId: { type: 'string' },
            title: { type: 'string' },
            group: { type: 'string' },
            repeat: { type: 'string', enum: ['once', 'daily', 'weekly', 'monthly'] },
            date: { type: 'string' },
            time: { type: 'string' },
            weekdays: { type: 'array', items: { type: 'integer' } },
            weekday: { type: 'integer' },
            monthDay: { type: 'integer' },
            strength: { type: 'string', enum: ['normal', 'strong'] },
            urgent: { type: 'boolean', description: 'add: 꼭 오늘 챙겨야 하는 긴급한 일이면 true' },
            subtasks: { type: 'array', items: { type: 'string' }, description: 'add: 큰 일을 나눈 하위 항목 (예: 수련회 준비 → 장소 예약, 간식)' },
            early: { type: 'array', items: { type: 'integer' }, description: 'add: 미리 알림, 마감 몇 분 전 (60, 1440 등)' },
          },
          required: ['type', 'label'],
        },
      },
    },
    required: ['reply', 'actions'],
  },
};

export async function handleAi(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const db = admin();
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: u } = await db.auth.getUser(jwt);
    if (!u.user) return json({ error: '로그인이 필요해요' }, 401);
    const userId = u.user.id;

    const { message, tz = 'America/Chicago', auto = false, memory = true } = await req.json();
    if (!message || typeof message !== 'string') return json({ error: 'message 가 비었어요' }, 400);

    // 하루 사용 한도 (비용 관리)
    const LIMIT = Number(Deno.env.get('BISEO_AI_DAILY') ?? '30');
    const { count: used } = await db
      .from('biseo_messages').select('id', { count: 'exact', head: true })
      .eq('user_id', userId).eq('role', 'user').gte('created_at', new Date(Date.now() - 86400_000).toISOString());
    if ((used ?? 0) >= LIMIT) return json({ error: `AI 비서는 하루 ${LIMIT}번까지 쓸 수 있어요. 내일 다시 불러 주세요.` }, 429);

    const now = Date.now();
    const off = shiftFor(tz, now);
    const { tasks, groups, settings, names } = await loadItems(db, userId);
    // 장기 기억 (사용자가 설정에서 끄면 읽지도 저장하지도 않음)
    const useMemory = memory !== false;
    const mems = useMemory
      ? ((await db.from('biseo_memory').select('id,fact').eq('user_id', userId).order('created_at', { ascending: true }).limit(MAX_MEMORY)).data ?? [])
      : [];
    const memText = mems.length ? `기억하는 것:\n${mems.map((m, i) => `#${i + 1} ${m.fact}`).join('\n')}\n\n` : '';
    const ctx = `${auto ? MODE_AUTO : MODE_SUGGEST}\n\n${memText}사용자 세팅:\n${describeSettings(settings)}\n\n${describeTasks(tasks.map((t) => shiftTask(t, off)), groups, now + off, names)}`;

    const { data: hist } = await db
      .from('biseo_messages').select('role,content').eq('user_id', userId)
      .order('created_at', { ascending: false }).limit(8);
    const history = (hist ?? []).reverse().map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
    // Claude는 user 로 시작해야 함
    while (history.length && history[0].role !== 'user') history.shift();

    await db.from('biseo_messages').insert({ user_id: userId, role: 'user', content: message.slice(0, 4000) });

    const out = await claudeTool<{ reply: string; actions: unknown[]; remember?: string[]; forget?: number[] }>({
      cachedSystem: SYSTEM,
      system: ctx,
      messages: [...history, { role: 'user', content: message.slice(0, 4000) }],
      tool: TOOL,
      webSearch: true,
      maxTokens: 2000,
    });

    // 기억 저장·삭제 (실패해도 답은 보냄)
    if (useMemory) {
      try {
        const gone = (out.forget ?? []).map((n) => mems[n - 1]?.id).filter(Boolean) as string[];
        if (gone.length) await db.from('biseo_memory').delete().eq('user_id', userId).in('id', gone);
        const have = new Set(mems.filter((m) => !gone.includes(m.id)).map((m) => m.fact.toLowerCase()));
        let room = MAX_MEMORY - (mems.length - gone.length);
        const rows: { user_id: string; fact: string }[] = [];
        for (const f of out.remember ?? []) {
          const fact = String(f ?? '').trim().slice(0, 200);
          if (!fact || have.has(fact.toLowerCase()) || room <= 0) continue;
          have.add(fact.toLowerCase());
          rows.push({ user_id: userId, fact });
          room--;
        }
        if (rows.length) await db.from('biseo_memory').insert(rows);
      } catch (e) {
        console.error('memory save failed', e);
      }
    }

    const { data: saved } = await db
      .from('biseo_messages')
      .insert({ user_id: userId, role: 'assistant', content: out.reply, actions: out.actions ?? [] })
      .select('id,created_at').single();

    return json({ reply: out.reply, actions: out.actions ?? [], id: saved?.id, created_at: saved?.created_at });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}

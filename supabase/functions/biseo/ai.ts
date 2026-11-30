// IM 비서 — AI 비서 대화 (Claude)
// 앱이 로그인 토큰과 함께 { message, tz } 를 보내면, 할 일 목록을 보고 답과 '제안 동작'을 돌려줌.
// 제안 동작은 앱에서 사용자가 눌러야 적용됨.
import { admin, claudeTool, cors, describeTasks, json, loadItems, shiftFor, shiftTask } from '../_shared/server.ts';

const SYSTEM = (ctx: string) => `당신은 사용자의 개인 비서 'IM 비서'입니다. 사용자는 선교 단체와 유학센터를 운영하며 여러 사역·업무·학업·가정 일을 동시에 챙깁니다.

역할:
- 할 일을 절대 잊지 않도록 챙기고, 무엇부터 할지 정리해 줍니다.
- 사용자가 새로 할 일을 말하면 add 동작으로 만들어 줍니다. 여러 개를 한꺼번에 말하면 각각 add 로 나눕니다.
- 완료했다고 하면 complete, 날짜·시간을 옮기자고 하면 reschedule, 중요하다고 하면 strength 동작을 제안합니다.
- 동작은 '제안'입니다. 사용자가 앱에서 눌러야 적용되므로, 답에서 "추가했어요"가 아니라 "아래 버튼으로 추가하세요"처럼 말합니다.

말투: 한국어 존댓말, 짧고 구조적으로. 3~6줄 이내. 불필요한 인사·칭찬 생략. 목록이 필요하면 "1." 번호 사용.

규칙:
- 날짜는 YYYY-MM-DD, 시간은 24시간 HH:MM. 요일 숫자는 0=일,1=월,...,6=토.
- repeat: once(한 번) / daily(매일, weekdays 로 요일 제한 가능) / weekly(매주, weekday = 마감 요일) / monthly(매월, monthDay).
- group 은 아래 그룹 이름 중 가장 맞는 것을 고르고, 맞는 게 없으면 새 이름을 써도 됩니다.
- taskId 는 목록의 [대괄호] 안 값을 그대로 씁니다. 목록에 없는 할 일은 지어내지 않습니다.
- 우선순위를 물으면: 밀린 일 → 오늘 마감 → 강한 알림 → 나머지 순으로 보되, 시간이 정해진 약속을 먼저 고려하고 이유를 한 줄씩 붙입니다.

${ctx}`;

const TOOL = {
  name: 'respond',
  description: '사용자에게 보낼 답과 제안 동작',
  input_schema: {
    type: 'object',
    properties: {
      reply: { type: 'string', description: '사용자에게 보여줄 답 (한국어)' },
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

    const { message, tz = 'America/Chicago' } = await req.json();
    if (!message || typeof message !== 'string') return json({ error: 'message 가 비었어요' }, 400);

    const now = Date.now();
    const off = shiftFor(tz, now);
    const { tasks, groups } = await loadItems(db, userId);
    const ctx = describeTasks(tasks.map((t) => shiftTask(t, off)), groups, now + off);

    const { data: hist } = await db
      .from('biseo_messages').select('role,content').eq('user_id', userId)
      .order('created_at', { ascending: false }).limit(12);
    const history = (hist ?? []).reverse().map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));
    // Claude는 user 로 시작해야 함
    while (history.length && history[0].role !== 'user') history.shift();

    await db.from('biseo_messages').insert({ user_id: userId, role: 'user', content: message.slice(0, 4000) });

    const out = await claudeTool<{ reply: string; actions: unknown[] }>({
      system: SYSTEM(ctx),
      messages: [...history, { role: 'user', content: message.slice(0, 4000) }],
      tool: TOOL,
    });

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

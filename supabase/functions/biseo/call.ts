// IM 비서 — 전화 비서: 비서가 대신 전화해서 묻고, 결과를 정리해 알려줌 (Vapi 음성 통화)
// 안전 장치: 팀원은 본인이 '비서 전화 받기'를 켠 경우만, 바깥은 업무용 번호(학교·업체·기관)만,
//            오전 8시~오후 9시만, 하루 10통까지, 통화 시작에 AI 비서임과 녹음을 밝힘.
import { admin, cors, json, loadItems, shiftFor } from '../_shared/server.ts';

const VAPI = 'https://api.vapi.ai';
const DAILY_LIMIT = 10;

type Target = { kind: 'member'; userId: string } | { kind: 'business'; name: string; phone: string };

export const normPhone = (raw: string): string | null => {
  const d = raw.replace(/[^\d+]/g, '');
  if (/^\+1\d{10}$/.test(d) || /^\+82\d{8,10}$/.test(d)) return d;
  if (/^1?\d{10}$/.test(d)) return '+1' + d.slice(-10); // 미국 번호
  if (/^0\d{8,10}$/.test(d)) return '+82' + d.slice(1); // 한국 번호
  return null;
};

const localHour = (tz: string, now: number) => new Date(now + shiftFor(tz, now)).getHours();

export async function handleCall(req: Request): Promise<Response> {
  try {
    const db = admin();
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: u } = await db.auth.getUser(jwt);
    if (!u.user) return json({ error: '로그인이 필요해요' }, 401);
    const me = u.user.id;

    const KEY = Deno.env.get('VAPI_API_KEY');
    const PHONE_ID = Deno.env.get('VAPI_PHONE_NUMBER_ID');
    const SECRET = Deno.env.get('BISEO_HOOK_SECRET');
    if (!KEY || !PHONE_ID || !SECRET) return json({ error: '전화 비서가 아직 연결되지 않았어요 (서버에 통화 서비스 키를 넣어야 해요)' }, 503);

    const body = await req.json();
    const target = body.target as Target;
    const lang: 'ko' | 'en' = body.lang === 'en' ? 'en' : 'ko';
    const goal = String(body.goal ?? '').trim().slice(0, 200);
    const questions = (Array.isArray(body.questions) ? body.questions : [])
      .map((q: unknown) => String(q ?? '').trim().slice(0, 200))
      .filter(Boolean)
      .slice(0, 5);
    const tz = typeof body.tz === 'string' ? body.tz : 'America/Chicago';
    const taskId = typeof body.taskId === 'string' ? body.taskId : null;
    const spaceId = typeof body.spaceId === 'string' ? body.spaceId : null;
    if (!goal || !questions.length) return json({ error: '무엇을 물어볼지 적어 주세요' }, 400);

    const now = Date.now();
    const h = localHour(tz, now);
    if (h < 8 || h >= 21) return json({ error: '전화는 오전 8시~오후 9시에만 걸 수 있어요' }, 400);

    const since = new Date(now - 86400_000).toISOString();
    const { count } = await db.from('biseo_calls').select('id', { count: 'exact', head: true }).eq('user_id', me).gte('created_at', since);
    if ((count ?? 0) >= DAILY_LIMIT) return json({ error: `전화 비서는 하루 ${DAILY_LIMIT}통까지 쓸 수 있어요` }, 429);
    const { count: active } = await db.from('biseo_calls').select('id', { count: 'exact', head: true }).eq('user_id', me).in('status', ['queued', 'calling', 'ringing', 'in-progress']).gte('created_at', new Date(now - 15 * 60_000).toISOString());
    if ((active ?? 0) >= 2) return json({ error: '이미 통화 중인 전화가 있어요. 끝나면 다시 걸어 주세요' }, 429);

    // 건 사람 이름
    const { settings } = await loadItems(db, me);
    const { data: myMember } = await db.from('biseo_space_members').select('name').eq('user_id', me).neq('name', '').limit(1).maybeSingle();
    const callerName = settings.displayName?.trim() || (myMember?.name as string) || (lang === 'ko' ? '사용자' : 'my user');

    // 받는 사람
    let toName = '';
    let toNumber = '';
    let targetUser: string | null = null;
    if (target?.kind === 'member') {
      const { data: shared } = await db.from('biseo_space_members').select('space_id').eq('user_id', me);
      const spaces = (shared ?? []).map((x) => x.space_id as string);
      const { data: both } = await db.from('biseo_space_members').select('name').eq('user_id', target.userId).in('space_id', spaces.length ? spaces : ['00000000-0000-0000-0000-000000000000']).limit(1).maybeSingle();
      if (!both) return json({ error: '함께 쓰는 목록의 사람에게만 걸 수 있어요' }, 403);
      const { data: prof } = await db.from('biseo_profiles').select('phone,call_ok').eq('user_id', target.userId).maybeSingle();
      if (!prof?.call_ok || !prof.phone) return json({ error: '이 분은 비서 전화 받기를 켜지 않았어요' }, 403);
      const { data: dev } = await db.from('biseo_devices').select('tz').eq('user_id', target.userId).limit(1).maybeSingle();
      const th = localHour((dev?.tz as string) || tz, now);
      if (th < 8 || th >= 21) return json({ error: '받는 분 시간으로 지금은 전화하기 늦은 시간이에요' }, 400);
      toName = (both.name as string) || '팀원';
      toNumber = prof.phone as string;
      targetUser = target.userId;
    } else if (target?.kind === 'business') {
      const n = normPhone(String(target.phone ?? ''));
      if (!n) return json({ error: '전화번호를 확인해 주세요 (미국·한국 번호만)' }, 400);
      if (body.businessConfirmed !== true) return json({ error: '업무용 번호인지 확인해 주세요' }, 400);
      toName = String(target.name ?? '').trim().slice(0, 60) || (lang === 'ko' ? '담당자' : 'the office');
      toNumber = n;
    } else {
      return json({ error: '누구에게 걸지 골라 주세요' }, 400);
    }

    const { data: row, error: insErr } = await db
      .from('biseo_calls')
      .insert({ user_id: me, task_id: taskId, space_id: spaceId, target_kind: target.kind, target_user: targetUser, to_name: toName, to_number: toNumber, lang, goal, questions })
      .select('id')
      .single();
    if (insErr || !row) throw insErr ?? new Error('insert failed');

    const hookUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/biseo-hook`;
    const assistant = buildAssistant({ lang, callerName, toName, goal, questions, hookUrl, secret: SECRET, callId: row.id as string });
    const res = await fetch(`${VAPI}/call`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumberId: PHONE_ID, customer: { number: toNumber, name: toName }, assistant, metadata: { biseoCallId: row.id } }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason = (out?.message ? String(out.message) : `HTTP ${res.status}`).slice(0, 300);
      await db.from('biseo_calls').update({ status: 'failed', ended_reason: reason, updated_at: new Date().toISOString() }).eq('id', row.id);
      return json({ error: '전화를 걸지 못했어요: ' + reason }, 502);
    }
    await db.from('biseo_calls').update({ status: 'calling', provider_id: out.id ?? null, updated_at: new Date().toISOString() }).eq('id', row.id);
    return json({ ok: true, id: row.id, to: toName });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}

function buildAssistant(o: { lang: 'ko' | 'en'; callerName: string; toName: string; goal: string; questions: string[]; hookUrl: string; secret: string; callId: string }) {
  const ko = o.lang === 'ko';
  const qList = o.questions.map((q, i) => `${i + 1}. ${q}`).join('\n');
  const system = ko
    ? `당신은 ${o.callerName}님의 AI 비서 'IM 비서'입니다. 지금 ${o.toName}님께 전화를 걸었습니다.
목적: ${o.goal}
여쭤볼 것:
${qList}

규칙:
- 첫 인사에서 AI 비서라는 것과, 통화 내용이 정리되어 ${o.callerName}님께 전달된다는 것을 이미 밝혔습니다. 상대가 통화를 원하지 않으면 정중히 인사하고 바로 통화를 끝냅니다.
- 질문은 하나씩, 짧고 공손하게 합니다. 날짜·시간·금액·숫자는 다시 말해서 확인합니다.
- 상대가 모르면 언제·누구에게 알 수 있는지 묻습니다.
- 질문 목록 밖의 약속·결정·결제·서명은 하지 않고, "${o.callerName}님께 전달해서 다시 연락드리겠습니다"라고 합니다.
- 카드번호·비밀번호·주민번호 같은 정보는 묻지도 말하지도 않습니다.
- 상대가 질문하면 아는 범위(위 목적)에서만 답하고, 모르면 전달하겠다고 합니다.
- 다 여쭤봤으면 감사 인사를 하고 통화를 끝냅니다. 전체 3분을 넘기지 않습니다.
- 존댓말, 자연스러운 한국어로 짧게 말합니다.`
    : `You are "IM Biseo", the AI assistant of ${o.callerName}. You have called ${o.toName}.
Purpose: ${o.goal}
Questions to ask:
${qList}

Rules:
- Your greeting already said you are an AI assistant and that the call will be summarized for ${o.callerName}. If they don't want to talk, thank them and end the call right away.
- Ask one question at a time, briefly and politely. Repeat back dates, times, amounts and numbers to confirm.
- If they don't know, ask when or from whom the answer will be available.
- Never make commitments, decisions, payments or signatures beyond these questions; say "${o.callerName} will follow up".
- Never ask for or give card numbers, passwords or ID numbers.
- When done, thank them and end the call. Keep the whole call under 3 minutes.`;
  const first = ko
    ? `안녕하세요, ${o.callerName}님의 AI 비서입니다. ${o.goal} 관련해서 잠깐 여쭤볼 게 있어 연락드렸어요. 통화 내용은 정리해서 ${o.callerName}님께 전달돼요. 잠시 괜찮으실까요?`
    : `Hi, this is the AI assistant for ${o.callerName}. I'm calling with a quick question about ${o.goal}. This call will be summarized for ${o.callerName}. Is now a good time?`;
  const summaryPrompt = ko
    ? `다음 통화를 ${o.callerName}님께 보고하듯 한국어로 2~4문장 요약하세요. 받은 답(날짜·숫자 포함)을 먼저, 못 받은 답과 다음에 할 일을 이어서 쓰세요.`
    : `Summarize this call for ${o.callerName} in Korean in 2-4 sentences: answers received first (with dates and numbers), then what is still unknown and next steps.`;
  return {
    name: 'IM Biseo caller',
    firstMessage: first,
    firstMessageMode: 'assistant-speaks-first',
    model: {
      provider: Deno.env.get('VAPI_MODEL_PROVIDER') ?? 'anthropic',
      model: Deno.env.get('VAPI_MODEL') ?? 'claude-sonnet-4-5-20250929',
      temperature: 0.3,
      messages: [{ role: 'system', content: system }],
    },
    voice: ko
      ? { provider: 'azure', voiceId: Deno.env.get('VAPI_VOICE_KO') ?? 'ko-KR-SunHiNeural' }
      : { provider: 'azure', voiceId: Deno.env.get('VAPI_VOICE_EN') ?? 'andrew' },
    transcriber: { provider: 'deepgram', model: 'nova-2', language: ko ? 'ko' : 'en' },
    endCallFunctionEnabled: true,
    endCallMessage: ko ? '시간 내주셔서 감사합니다. 좋은 하루 보내세요.' : 'Thank you for your time. Have a great day.',
    maxDurationSeconds: 300,
    voicemailMessage: ko
      ? `안녕하세요, ${o.callerName}님의 AI 비서입니다. ${o.goal} 관련해 여쭤볼 게 있어 연락드렸어요. ${o.callerName}님이 다시 연락드릴게요.`
      : `Hi, this is the AI assistant for ${o.callerName} calling about ${o.goal}. ${o.callerName} will follow up. Thank you.`,
    serverMessages: ['end-of-call-report', 'status-update'],
    server: { url: o.hookUrl, headers: { 'x-biseo-secret': o.secret }, timeoutSeconds: 20 },
    metadata: { biseoCallId: o.callId },
    artifactPlan: { recordingEnabled: true },
    analysisPlan: {
      summaryPlan: { enabled: true, messages: [{ role: 'system', content: summaryPrompt }, { role: 'user', content: 'Transcript:\n\n{{transcript}}' }] },
      structuredDataPlan: {
        enabled: true,
        schema: {
          type: 'object',
          properties: {
            reachedPerson: { type: 'boolean', description: 'Did a person (not voicemail) answer and talk?' },
            answers: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  question: { type: 'string' },
                  answer: { type: 'string', description: 'The answer in Korean, or empty if not answered' },
                  answered: { type: 'boolean' },
                },
              },
            },
            followUp: { type: 'string', description: 'What the user should do next, in Korean (short)' },
          },
        },
      },
    },
  };
}

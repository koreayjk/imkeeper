// 서버 공용 도구: 시간대 보정, 할 일 요약, Claude 호출, Expo 푸시
import { createClient } from 'npm:@supabase/supabase-js@2';
import { DEFAULT_SETTINGS } from './types.ts';
import type { Group, Settings, Task } from './types.ts';
import { bucketOf, repeatLabel, whenLabel } from './logic.ts';
import { WD } from './dates.ts';

export const admin = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/**
 * 앱의 일정 계산 코드는 '기기 현지 시각'으로 동작함.
 * 서버에서는 시각을 사용자 시간대만큼 밀어서 같은 코드를 그대로 씀.
 */
export function shiftFor(tz: string, at: number): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p = Object.fromEntries(dtf.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  const userOff = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at / 1000) * 1000;
  const runtimeOff = -new Date(at).getTimezoneOffset() * 60_000;
  return userOff - runtimeOff;
}

export function shiftTask(t: Task, off: number): Task {
  const done: Record<string, number> = {};
  for (const [k, v] of Object.entries(t.done ?? {})) done[k] = v + off;
  return {
    ...t,
    done,
    createdAt: (t.createdAt ?? 0) + off,
    updatedAt: t.updatedAt ? t.updatedAt + off : undefined,
    snoozeUntil: t.snoozeUntil ? t.snoozeUntil + off : undefined,
  };
}

/** 사용자의 할 일 전체: 내 것 + 함께 쓰는 목록(남이 맡은 일은 뺌) */
export async function loadItems(db: ReturnType<typeof admin>, userId: string) {
  const { data, error } = await db.from('biseo_items').select('kind,data').eq('user_id', userId).eq('deleted', false);
  if (error) throw error;
  const sRow = (data ?? []).find((r) => r.kind === 'settings');
  const settings: Settings = { ...DEFAULT_SETTINGS, ...((sRow?.data as Partial<Settings>) ?? {}) };
  const tasks = (data ?? []).filter((r) => r.kind === 'task').map((r) => r.data as Task);
  const groups = (data ?? []).filter((r) => r.kind === 'group').map((r) => r.data as Group);

  const names: Record<string, string> = {};
  const { data: mine } = await db.from('biseo_space_members').select('space_id').eq('user_id', userId);
  const spaces = (mine ?? []).map((m) => m.space_id as string);
  if (spaces.length) {
    const [{ data: shared }, { data: people }] = await Promise.all([
      db.from('biseo_shared').select('space_id,kind,data').in('space_id', spaces).eq('deleted', false),
      db.from('biseo_space_members').select('user_id,name').in('space_id', spaces),
    ]);
    for (const p of people ?? []) names[p.user_id] = p.name || '팀원';
    for (const r of shared ?? []) {
      if (r.kind === 'group') groups.push({ ...(r.data as Group), spaceId: r.space_id });
      else {
        const t = { ...(r.data as Task), spaceId: r.space_id };
        if (!t.assignee || t.assignee === userId) tasks.push(t);
      }
    }
  }
  groups.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  return { tasks, groups, settings, names };
}

const BUCKET_KO: Record<string, string> = {
  overdue: '밀림', today: '오늘', week: '이번주', later: '나중', anytime: '날짜없음', done: '완료',
};

const FOCUS_KO: Record<string, string> = { dawn: '이른 아침', morning: '오전', afternoon: '오후', night: '밤' };

/** AI에게 넘길 사용자 세팅 */
export function describeSettings(st: Settings): string {
  const lines = [
    `집중이 잘 되는 시간: ${FOCUS_KO[st.focus] ?? st.focus}`,
    `알림 쉬는 시간: ${st.quietStart}시 ~ ${st.quietEnd}시`,
    st.worksWithTeam ? '팀과 함께 일함' : '',
    st.about ? `사용자가 직접 쓴 하루 일과·부탁: ${st.about.slice(0, 600)}` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

/** AI에게 넘길 할 일 목록 (localNow: 시간대 보정된 지금) */
export function describeTasks(tasks: Task[], groups: Group[], localNow: number, names: Record<string, string> = {}): string {
  const d = new Date(localNow);
  const head = `지금: ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} (${WD[d.getDay()]}) ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const gl = `그룹: ${groups.map((g) => g.name).join(', ') || '(없음)'}`;
  const order = ['overdue', 'today', 'week', 'later', 'anytime', 'done'];
  const rows = tasks
    .map((t) => ({ t, b: bucketOf(t, localNow) }))
    .filter((x) => x.b)
    .sort((a, b) => order.indexOf(a.b!.bucket) - order.indexOf(b.b!.bucket) || (a.b!.occ?.dueAt ?? 0) - (b.b!.occ?.dueAt ?? 0))
    .slice(0, 150)
    .map(({ t, b }) => {
      const g = groups.find((x) => x.id === t.groupId)?.name ?? '';
      const parts = [
        `[${t.id}]`, t.title, `그룹:${g}`, `상태:${BUCKET_KO[b!.bucket]}`,
        whenLabel(t, b!.occ, localNow) && `마감:${whenLabel(t, b!.occ, localNow)}`,
        repeatLabel(t) && `반복:${repeatLabel(t)}`,
        t.strength === 'strong' && '강한알림',
        t.urgent && '🚩긴급',
        t.subtasks?.length && `하위항목:${t.subtasks.map((x) => x.title).join('/')}`,
        t.spaceId && (t.assignee ? `담당:${names[t.assignee] ?? '팀원'}` : '함께쓰는목록'),
        t.assignedBy && names[t.assignedBy] && `맡긴사람:${names[t.assignedBy]}`,
        t.note && `메모:${t.note.slice(0, 80)}`,
      ].filter(Boolean);
      return '- ' + parts.join(' | ');
    });
  return `${head}\n${gl}\n할 일 목록 (${rows.length}개):\n${rows.join('\n') || '(없음)'}`;
}

export async function claudeTool<T>(opts: {
  model?: string;
  system: string;
  /** 매번 같은 앞부분 (캐시해서 비용 절약) */
  cachedSystem?: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  tool: { name: string; description: string; input_schema: Record<string, unknown> };
  maxTokens?: number;
  /** 최신 정보가 필요할 때 AI가 웹 검색을 쓰게 함 (최대 3번) */
  webSearch?: boolean;
}): Promise<T> {
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) throw new Error('ANTHROPIC_API_KEY 가 설정되지 않았어요');
  const mustUse = `\n\n답은 반드시 '${opts.tool.name}' 도구를 호출해서 전달하세요. 일반 텍스트로 답하지 마세요.`;
  const tools: unknown[] = opts.webSearch ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }, opts.tool] : [opts.tool];
  const messages: unknown[] = [...opts.messages];
  // 웹 검색이 길어지면 서버가 pause_turn 으로 멈추므로 이어서 요청 (최대 4번)
  for (let round = 0; round < 4; round++) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: opts.model ?? 'claude-sonnet-5-5',
        max_tokens: opts.maxTokens ?? 1500,
        // 일부 모델은 tool_choice 강제(tool/any)를 지원하지 않아 'auto' 로 두고, 지시문으로 도구를 쓰게 함
        system: opts.cachedSystem
          ? [
              { type: 'text', text: opts.cachedSystem, cache_control: { type: 'ephemeral' } },
              { type: 'text', text: opts.system + mustUse },
            ]
          : opts.system + mustUse,
        messages,
        tools,
        tool_choice: { type: 'auto' },
      }),
    });
    if (!res.ok) throw new Error(`Claude API ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = await res.json();
    const block = body.content?.find((c: { type: string; name?: string }) => c.type === 'tool_use' && c.name === opts.tool.name);
    if (block) return block.input as T;
    if (body.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: body.content });
      continue;
    }
    break;
  }
  throw new Error('Claude 응답 형식 오류');
}

export interface PushMsg {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  categoryId?: string;
  strong?: boolean;
}

export async function sendPush(msgs: PushMsg[]) {
  if (!msgs.length) return;
  const payload = msgs.map((m) => ({
    to: m.to,
    title: m.title,
    body: m.body,
    data: m.data ?? {},
    sound: 'default',
    priority: 'high',
    channelId: 'reminders',
    categoryId: m.categoryId,
    interruptionLevel: m.strong ? 'time-sensitive' : 'active',
  }));
  for (let i = 0; i < payload.length; i += 100) {
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload.slice(i, i + 100)),
    });
    if (!res.ok) console.error('push failed', res.status, await res.text());
  }
}

/** 한 사람의 폰 토큰들 */
export async function tokensOf(db: ReturnType<typeof admin>, userId: string): Promise<string[]> {
  const { data } = await db.from('biseo_devices').select('token').eq('user_id', userId);
  return (data ?? []).map((d) => d.token as string);
}

// 서버 공용 도구: 시간대 보정, 할 일 요약, Claude 호출, Expo 푸시
import { createClient } from 'npm:@supabase/supabase-js@2';
import type { Group, Task } from './types.ts';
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

export async function loadItems(db: ReturnType<typeof admin>, userId: string) {
  const { data, error } = await db.from('biseo_items').select('kind,data').eq('user_id', userId).eq('deleted', false);
  if (error) throw error;
  const tasks = (data ?? []).filter((r) => r.kind === 'task').map((r) => r.data as Task);
  const groups = (data ?? []).filter((r) => r.kind === 'group').map((r) => r.data as Group);
  groups.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  return { tasks, groups };
}

const BUCKET_KO: Record<string, string> = {
  overdue: '밀림', today: '오늘', week: '이번주', later: '나중', anytime: '날짜없음', done: '완료',
};

/** AI에게 넘길 할 일 목록 (localNow: 시간대 보정된 지금) */
export function describeTasks(tasks: Task[], groups: Group[], localNow: number): string {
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
        t.note && `메모:${t.note.slice(0, 80)}`,
      ].filter(Boolean);
      return '- ' + parts.join(' | ');
    });
  return `${head}\n${gl}\n할 일 목록 (${rows.length}개):\n${rows.join('\n') || '(없음)'}`;
}

export async function claudeTool<T>(opts: {
  model?: string;
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  tool: { name: string; description: string; input_schema: Record<string, unknown> };
  maxTokens?: number;
}): Promise<T> {
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) throw new Error('ANTHROPIC_API_KEY 가 설정되지 않았어요');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: opts.model ?? 'claude-sonnet-5-5',
      max_tokens: opts.maxTokens ?? 1500,
      system: opts.system,
      messages: opts.messages,
      tools: [opts.tool],
      tool_choice: { type: 'tool', name: opts.tool.name },
    }),
  });
  if (!res.ok) throw new Error(`Claude API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = await res.json();
  const block = body.content?.find((c: { type: string }) => c.type === 'tool_use');
  if (!block) throw new Error('Claude 응답 형식 오류');
  return block.input as T;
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

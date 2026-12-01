import { Group, Task } from './types.ts';
import { addDays, atTime, DAY, fmtDay, fmtHHMM, MIN, startOfDay } from './dates.ts';
import { bucketOf, Occ, occurrencesBetween } from './logic.ts';

/** 밤 11시 ~ 아침 7시에는 반복 알림을 보내지 않고 아침 7시로 모음 */
export const QUIET_START = 23;
export const QUIET_END = 7;
export const BRIEFING_TIME = '07:30';
const GRID = 30 * MIN;

export const STRENGTH_RULES = {
  normal: { interval: 120 * MIN, maxRepeats: 3, pre: false },
  strong: { interval: 30 * MIN, maxRepeats: Infinity, pre: true },
} as const;

export interface Planned {
  at: number;
  title: string;
  body: string;
  taskIds: string[];
  /** 알림 하나에 할 일 하나일 때만: 완료/미루기 버튼용 */
  taskId?: string;
  occKey?: string;
  strong: boolean;
  kind: 'pre' | 'lead' | 'early' | 'due' | 'repeat' | 'bundle' | 'briefing' | 'plan';
}

interface Alert {
  at: number;
  kind: 'pre' | 'lead' | 'early' | 'due' | 'repeat';
  n: number;
  /** early: 마감 몇 분 전 */
  mins?: number;
  task: Task;
  occ: Occ;
}

export interface QuietHours {
  start: number;
  end: number;
}
const DEFAULT_QUIET: QuietHours = { start: QUIET_START, end: QUIET_END };

function inQuiet(h: number, q: QuietHours) {
  return q.start > q.end ? h >= q.start || h < q.end : h >= q.start && h < q.end;
}

function shiftQuiet(t: number, q: QuietHours): number {
  const d = new Date(t);
  const h = d.getHours();
  if (!inQuiet(h, q)) return t;
  if (q.start > q.end && h >= q.start) d.setDate(d.getDate() + 1);
  d.setHours(q.end, 0, 0, 0);
  return d.getTime();
}

/** 미리 알림 제목: '1시간 후' '내일' 처럼 */
function earlyLabel(m: number, hasTime: boolean): string {
  if (m >= 1440 && m % 1440 === 0) return m === 1440 ? (hasTime ? '내일 이 시간' : '내일') : `${m / 1440}일 후`;
  if (m >= 60 && m % 60 === 0) return `${m / 60}시간 후`;
  return `${m}분 후`;
}

function alertsFor(task: Task, occ: Occ, now: number, horizonEnd: number, quiet: QuietHours): Alert[] {
  // 🚩 긴급은 강한 알림처럼 끝낼 때까지 울림
  const rule = STRENGTH_RULES[task.urgent ? 'strong' : task.strength];
  const out: Alert[] = [];
  const snoozed = task.snoozeUntil && task.snoozeKey === occ.key && task.snoozeUntil > now ? task.snoozeUntil : 0;

  if (!snoozed) {
    if (task.leadDays) out.push({ at: atTime(addDays(occ.dayStart, -task.leadDays), '16:00'), kind: 'lead', n: 0, task, occ });
    if (rule.pre && occ.hasTime && !(task.early ?? []).includes(30)) out.push({ at: occ.dueAt - 30 * MIN, kind: 'pre', n: 0, task, occ });
    // 미리 알림 (마감 N분 전). 시간이 없는 일은 그날 아침 알림을 기준으로
    for (const m of task.early ?? []) {
      if (!(m > 0)) continue;
      const at = (occ.hasTime ? occ.dueAt : occ.remindAt) - m * MIN;
      out.push({ at: m >= 24 * 60 ? at : shiftQuiet(at, quiet), kind: 'early', n: 0, task, occ, mins: m });
    }
    out.push({ at: occ.remindAt, kind: 'due', n: 0, task, occ });
  } else {
    out.push({ at: snoozed, kind: 'repeat', n: 0, task, occ });
  }

  const base = snoozed || occ.remindAt;
  const stop = Math.min(occ.end, horizonEnd);
  const seen = new Set<number>();
  let t = Math.ceil((base + rule.interval) / GRID) * GRID;
  let n = 1;
  while (t < stop && n <= rule.maxRepeats) {
    if (t > now) {
      const at = shiftQuiet(t, quiet);
      if (!seen.has(at)) {
        seen.add(at);
        out.push({ at, kind: 'repeat', n, task, occ });
      }
    }
    // 강하게: 처음 6시간은 30분마다, 그 뒤로는 2시간마다
    t += rule.pre && t - base > 6 * 60 * MIN ? 120 * MIN : rule.interval;
    n++;
  }
  return out.filter((a) => a.at > now + 3000 && a.at <= horizonEnd);
}

export function planNotifications(
  tasks: Task[],
  groups: Group[],
  now: number,
  opts: {
    horizonDays?: number;
    max?: number;
    briefing?: boolean;
    briefingTime?: string;
    evening?: string | null;
    quiet?: QuietHours;
    /** 확정한 하루 계획: 블록 시작 시각에 알림 */
    plan?: { taskId: string; at: number; minutes: number }[];
  } = {},
): Planned[] {
  const quiet = opts.quiet ?? DEFAULT_QUIET;
  const horizonEnd = now + (opts.horizonDays ?? 3) * DAY;
  const max = opts.max ?? 60;
  const gname = (id: string) => groups.find((g) => g.id === id)?.name ?? '';

  // 1) 할 일별 알림 시각
  const alerts: Alert[] = [];
  for (const task of tasks) {
    for (const occ of occurrencesBetween(task, now, horizonEnd)) {
      if (task.done[occ.key] !== undefined) continue;
      alerts.push(...alertsFor(task, occ, now, horizonEnd, quiet));
    }
  }

  // 2) 같은 분에 울리는 알림은 하나로 묶기
  const byMinute = new Map<number, Alert[]>();
  for (const a of alerts) {
    const m = Math.floor(a.at / MIN) * MIN;
    const list = byMinute.get(m) ?? [];
    if (!list.some((x) => x.task.id === a.task.id)) list.push(a);
    byMinute.set(m, list);
  }

  const planned: Planned[] = [];
  for (const [at, list] of byMinute) {
    const strong = list.some((a) => a.task.strength === 'strong' || !!a.task.urgent);
    if (list.length === 1) {
      const a = list[0];
      const meta = [gname(a.task.groupId), a.task.time ? fmtHHMM(a.task.time) : ''].filter(Boolean).join(' · ');
      const flag = a.task.urgent ? '🚩 ' : '';
      const title = flag + (
        a.kind === 'lead' ? `📌 미리 챙기기: ${a.task.title}` :
        a.kind === 'early' ? `⏳ ${earlyLabel(a.mins ?? 0, a.occ.hasTime)}: ${a.task.title}` :
        a.kind === 'pre' ? `⏰ 30분 후: ${a.task.title}` :
        a.kind === 'due' ? `🔔 ${a.task.title}` :
        `⚠️ 아직 안 했어요: ${a.task.title}`);
      const body =
        a.kind === 'lead' ? `마감은 ${fmtDay(a.occ.dayStart, at)}이에요 · 오늘 시작해두면 편해요` :
        a.kind === 'early' ? `마감 ${fmtDay(a.occ.dayStart, at)}${a.task.time ? ' ' + fmtHHMM(a.task.time) : ''} · 미리 준비하세요` :
        a.kind === 'pre' ? `곧 할 시간이에요 · ${meta}` :
        a.kind === 'due' ? (a.occ.hasTime ? `지금 할 시간이에요 · ${meta}` : `오늘 할 일이에요 · ${meta}`) :
        `마감 ${fmtDay(a.occ.dayStart, at)}${a.task.time ? ' ' + fmtHHMM(a.task.time) : ''} · 완료하거나 미뤄주세요`;
      planned.push({ at, title, body, taskIds: [a.task.id], taskId: a.task.id, occKey: a.occ.key, strong, kind: a.kind });
    } else {
      const allRepeat = list.every((a) => a.kind === 'repeat');
      planned.push({
        at,
        title: allRepeat ? `⚠️ 아직 안 한 일 ${list.length}개` : `🔔 할 일 ${list.length}개`,
        body: list.map((a) => '• ' + a.task.title).join('\n'),
        taskIds: list.map((a) => a.task.id),
        strong,
        kind: 'bundle',
      });
    }
  }
  planned.sort((a, b) => a.at - b.at);

  // 3) 아침 브리핑 (매일 7:30)
  const briefings: Planned[] = [];
  if (opts.briefing !== false) {
    const overdueNow = tasks
      .map((t) => ({ t, b: bucketOf(t, now) }))
      .filter((x) => x.b?.bucket === 'overdue');
    for (let d = 0; d < (opts.horizonDays ?? 3); d++) {
      const day = addDays(startOfDay(now), d);
      const at = atTime(day, opts.briefingTime ?? BRIEFING_TIME);
      if (at <= now) continue;
      // 그날까지 남아 있을 밀린 일 (매일 할 일처럼 기간이 끝나는 건 제외)
      const overdue = overdueNow.filter((x) => (x.b?.occ?.end ?? Infinity) > at).map((x) => x.t);
      const dueThatDay = tasks.filter(
        (t) =>
          !overdue.includes(t) &&
          occurrencesBetween(t, day, day).some((o) => o.dayStart === day && t.done[o.key] === undefined),
      );
      if (dueThatDay.length === 0 && overdue.length === 0) continue;
      const names = [...overdue, ...dueThatDay].slice(0, 4).map((t) => t.title);
      briefings.push({
        at,
        title: '☀️ 오늘의 브리핑',
        body:
          `오늘 할 일 ${dueThatDay.length}개` +
          (overdue.length ? ` · 밀린 일 ${overdue.length}개` : '') +
          `\n${names.join(', ')}${dueThatDay.length + overdue.length > 4 ? ' 외' : ''}`,
        taskIds: [],
        strong: false,
        kind: 'briefing',
      });
    }
  }

  // 3-1) 하루 계획 블록 시작 알림
  for (const sl of opts.plan ?? []) {
    const t = tasks.find((x) => x.id === sl.taskId);
    if (!t || sl.at <= now || sl.at > horizonEnd) continue;
    const b = bucketOf(t, now);
    if (!b || b.bucket === 'done') continue;
    briefings.push({
      at: sl.at,
      title: `▶ 지금 할 일: ${t.title}`,
      body: `비서가 짠 오늘 계획 · ${sl.minutes}분`,
      taskIds: [t.id],
      taskId: t.id,
      occKey: b.occ?.key,
      strong: t.strength === 'strong',
      kind: 'plan',
    });
  }

  // 4) 저녁 점검 (그날 아직 안 끝난 일)
  if (opts.briefing !== false && opts.evening) {
    for (let d = 0; d < (opts.horizonDays ?? 3); d++) {
      const day = addDays(startOfDay(now), d);
      const at = atTime(day, opts.evening);
      if (at <= now) continue;
      const left = tasks.filter((t) => {
        const occ = occurrencesBetween(t, day, day).find((o) => o.dayStart === day);
        if (occ) return t.done[occ.key] === undefined;
        const b = bucketOf(t, now);
        return b?.bucket === 'overdue' && (b.occ?.end ?? Infinity) > at;
      });
      if (!left.length) continue;
      briefings.push({
        at,
        title: `🌙 오늘 못 한 일 ${left.length}개`,
        body: left.slice(0, 4).map((t) => '• ' + t.title).join('\n') + (left.length > 4 ? '\n외 ' + (left.length - 4) + '개' : ''),
        taskIds: [],
        strong: false,
        kind: 'briefing',
      });
    }
  }

  return [...briefings, ...planned.slice(0, Math.max(0, max - briefings.length))].sort((a, b) => a.at - b.at);
}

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
  kind: 'pre' | 'due' | 'repeat' | 'bundle' | 'briefing';
}

interface Alert {
  at: number;
  kind: 'pre' | 'due' | 'repeat';
  n: number;
  task: Task;
  occ: Occ;
}

function shiftQuiet(t: number): number {
  const d = new Date(t);
  const h = d.getHours();
  if (h >= QUIET_START) {
    d.setDate(d.getDate() + 1);
    d.setHours(QUIET_END, 0, 0, 0);
    return d.getTime();
  }
  if (h < QUIET_END) {
    d.setHours(QUIET_END, 0, 0, 0);
    return d.getTime();
  }
  return t;
}

function alertsFor(task: Task, occ: Occ, now: number, horizonEnd: number): Alert[] {
  const rule = STRENGTH_RULES[task.strength];
  const out: Alert[] = [];
  const snoozed = task.snoozeUntil && task.snoozeKey === occ.key && task.snoozeUntil > now ? task.snoozeUntil : 0;

  if (!snoozed) {
    if (rule.pre && occ.hasTime) out.push({ at: occ.dueAt - 30 * MIN, kind: 'pre', n: 0, task, occ });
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
      const at = shiftQuiet(t);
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
  opts: { horizonDays?: number; max?: number; briefing?: boolean } = {},
): Planned[] {
  const horizonEnd = now + (opts.horizonDays ?? 3) * DAY;
  const max = opts.max ?? 60;
  const gname = (id: string) => groups.find((g) => g.id === id)?.name ?? '';

  // 1) 할 일별 알림 시각
  const alerts: Alert[] = [];
  for (const task of tasks) {
    for (const occ of occurrencesBetween(task, now, horizonEnd)) {
      if (task.done[occ.key] !== undefined) continue;
      alerts.push(...alertsFor(task, occ, now, horizonEnd));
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
    const strong = list.some((a) => a.task.strength === 'strong');
    if (list.length === 1) {
      const a = list[0];
      const meta = [gname(a.task.groupId), a.task.time ? fmtHHMM(a.task.time) : ''].filter(Boolean).join(' · ');
      const title =
        a.kind === 'pre' ? `⏰ 30분 후: ${a.task.title}` :
        a.kind === 'due' ? `🔔 ${a.task.title}` :
        `⚠️ 아직 안 했어요: ${a.task.title}`;
      const body =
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
      const at = atTime(day, BRIEFING_TIME);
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

  return [...briefings, ...planned.slice(0, Math.max(0, max - briefings.length))].sort((a, b) => a.at - b.at);
}

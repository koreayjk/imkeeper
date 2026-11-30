import { Task } from './types.ts';
import {
  addDays, atTime, dateKey, daysInMonth, fmtDay, fmtHHMM, monthKey,
  parseDateKey, startOfDay, WD, weekKey, weekStart,
} from './dates.ts';

/** 하나의 '해야 할 회차' */
export interface Occ {
  key: string;
  dayStart: number;
  /** 첫 알림 시각 */
  remindAt: number;
  /** 이 시각이 지나면 '밀린 일' */
  dueAt: number;
  /** 이 회차가 끝나는 시각 (매일=자정, 매주=주말, 한 번=없음) */
  end: number;
  hasTime: boolean;
}

export const DEFAULT_REMIND = '09:00';

function mkOcc(key: string, dayStart: number, time: string | undefined, end: number): Occ {
  const dueAt = time ? atTime(dayStart, time) : atTime(dayStart, '23:59');
  const remindAt = time ? dueAt : atTime(dayStart, DEFAULT_REMIND);
  return { key, dayStart, remindAt, dueAt, end, hasTime: !!time };
}

function dailyActive(task: Task, dayStart: number) {
  const wd = new Date(dayStart).getDay();
  return !task.weekdays || task.weekdays.length === 0 || task.weekdays.includes(wd);
}

/** ref 시각이 속한 주기의 회차 */
export function occForPeriod(task: Task, ref: number): Occ | null {
  switch (task.repeat) {
    case 'once':
      return task.date ? mkOcc('once', parseDateKey(task.date), task.time, Infinity) : null;
    case 'daily': {
      const ds = startOfDay(ref);
      return dailyActive(task, ds) ? mkOcc(dateKey(ds), ds, task.time, addDays(ds, 1)) : null;
    }
    case 'weekly': {
      const ws = weekStart(ref);
      const wd = task.weekday ?? 5;
      const ds = addDays(ws, (wd + 6) % 7);
      return mkOcc(weekKey(ref), ds, task.time, addDays(ws, 7));
    }
    case 'monthly': {
      const d = new Date(ref);
      const y = d.getFullYear();
      const m = d.getMonth();
      const day = Math.min(task.monthDay ?? 1, daysInMonth(y, m));
      return mkOcc(monthKey(ref), new Date(y, m, day).getTime(), task.time, new Date(y, m + 1, 1).getTime());
    }
  }
}

/** [from, to] 기간에 걸친 회차들 */
export function occurrencesBetween(task: Task, from: number, to: number): Occ[] {
  const out: Occ[] = [];
  const push = (o: Occ | null) => {
    if (o && o.end > from && o.dayStart <= to && !beforeCreated(task, o) && !out.some((x) => x.key === o.key)) out.push(o);
  };
  if (task.repeat === 'once') {
    push(occForPeriod(task, from));
    return out;
  }
  let t = startOfDay(from);
  while (t <= to) {
    push(occForPeriod(task, t));
    t = addDays(t, 1);
  }
  return out;
}

/** 반복 할 일을 만들기 전에 이미 지난 회차는 '밀린 일'로 치지 않음 */
function beforeCreated(task: Task, o: Occ) {
  return task.repeat !== 'once' && o.dueAt < task.createdAt;
}

/** 지금 화면에 보여줄 회차 */
export function currentOcc(task: Task, now: number): Occ | null {
  let o = occForPeriod(task, now);
  if (o && beforeCreated(task, o)) o = task.repeat === 'daily' ? null : occForPeriod(task, o.end);
  if (o || task.repeat !== 'daily') return o;
  for (let i = 1; i <= 7; i++) {
    const ds = addDays(startOfDay(now), i);
    if (dailyActive(task, ds)) return mkOcc(dateKey(ds), ds, task.time, addDays(ds, 1));
  }
  return null;
}

export type Bucket = 'overdue' | 'today' | 'week' | 'later' | 'anytime' | 'done';

export function bucketOf(task: Task, now: number): { bucket: Bucket; occ: Occ | null } | null {
  const occ = currentOcc(task, now);
  const key = occ?.key ?? 'once';
  const doneAt = task.done[key];
  if (doneAt !== undefined) {
    // 한 번짜리는 완료한 당일까지만 '완료'에 보여줌
    if (task.repeat === 'once' && doneAt < startOfDay(now)) return null;
    return { bucket: 'done', occ };
  }
  if (!occ) return { bucket: 'anytime', occ };
  const today = startOfDay(now);
  if (occ.dueAt < now) return { bucket: 'overdue', occ };
  if (occ.dayStart === today) return { bucket: 'today', occ };
  if (occ.dayStart < addDays(today, 7)) return { bucket: 'week', occ };
  return { bucket: 'later', occ };
}

export function repeatLabel(task: Pick<Task, 'repeat' | 'weekdays' | 'weekday' | 'monthDay'>): string {
  switch (task.repeat) {
    case 'once':
      return '';
    case 'daily': {
      const w = task.weekdays ?? [];
      if (w.length === 0 || w.length === 7) return '매일';
      const s = [...w].sort().join();
      if (s === '1,2,3,4,5') return '평일';
      if (s === '0,6') return '주말';
      return '매일(' + [...w].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WD[d]).join('·') + ')';
    }
    case 'weekly':
      return `매주 ${WD[task.weekday ?? 5]}`;
    case 'monthly':
      return `매월 ${task.monthDay ?? 1}일`;
  }
}

export function whenLabel(task: Task, occ: Occ | null, now: number): string {
  if (!occ) return '';
  const day = fmtDay(occ.dayStart, now);
  return task.time ? `${day} ${fmtHHMM(task.time)}` : `${day}까지`;
}

export function completeKey(task: Task, now: number): string {
  return currentOcc(task, now)?.key ?? 'once';
}

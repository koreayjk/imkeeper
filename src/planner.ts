// 하루 일정 자동 배치 — 시간이 정해진 일은 그대로 두고, 나머지를 빈 시간에 순서대로 넣음
import { Settings, Task } from './types';
import { bucketOf } from './logic';
import { atTime, MIN, startOfDay } from './dates';

export interface Slot {
  taskId: string;
  at: number;
  minutes: number;
  fixed: boolean;
}

export interface DayPlan {
  day: number;
  slots: Slot[];
  /** 오늘 안에 못 넣은 일 */
  overflow: string[];
}

const FOCUS_START: Record<Settings['focus'], string> = {
  dawn: '06:00',
  morning: '09:00',
  afternoon: '13:00',
  night: '19:00',
};

export function estimateMinutes(t: Task): number {
  return t.strength === 'strong' ? 60 : 30;
}

/** busy: 캘린더 일정처럼 비워 둘 시간 (종일 일정은 빼고 넘김) */
export function buildPlan(tasks: Task[], settings: Settings, now: number, busyTimes: { start: number; end: number }[] = []): DayPlan {
  const day = startOfDay(now);
  const endHour = settings.quietStart === 0 ? 24 : Math.max(settings.quietStart, 18);
  const dayEnd = day + endHour * 60 * MIN;
  const round = (t: number) => Math.ceil(t / (15 * MIN)) * 15 * MIN;

  const items = tasks
    .map((t) => ({ t, b: bucketOf(t, now) }))
    .filter((x) => x.b && (x.b.bucket === 'overdue' || x.b.bucket === 'today'));

  // 1) 시간이 정해진 오늘 일 = 고정 블록
  const fixed: Slot[] = items
    .filter((x) => x.b!.bucket === 'today' && x.b!.occ?.hasTime && x.b!.occ.dueAt >= now)
    .map((x) => ({ taskId: x.t.id, at: x.b!.occ!.dueAt, minutes: estimateMinutes(x.t), fixed: true }));

  // 2) 나머지: 밀린 강한 알림 → 밀린 일 → 강한 알림 → 나머지
  const score = (x: (typeof items)[number]) =>
    (x.b!.bucket === 'overdue' ? 0 : 2) + (x.t.strength === 'strong' ? 0 : 1);
  const flexible = items
    .filter((x) => !fixed.some((f) => f.taskId === x.t.id))
    .sort((a, b) => score(a) - score(b) || (a.b!.occ?.dueAt ?? 0) - (b.b!.occ?.dueAt ?? 0));

  const focusStart = atTime(day, FOCUS_START[settings.focus] ?? '09:00');
  let cursor = round(Math.max(now + 5 * MIN, focusStart));
  // 집중 시간이 이미 지났으면 지금부터
  if (now > focusStart) cursor = round(now + 5 * MIN);

  const busy = [...fixed].sort((a, b) => a.at - b.at);
  const placed: Slot[] = [];
  const overflow: string[] = [];
  const GAP = 10 * MIN;
  const collides = (start: number, end: number) =>
    [...busy, ...placed].some((s) => start < s.at + s.minutes * MIN + GAP && end + GAP > s.at) ||
    busyTimes.some((b) => start < b.end + GAP && end + GAP > b.start);

  for (const x of flexible) {
    const len = estimateMinutes(x.t) * MIN;
    let t = cursor;
    let ok = false;
    while (t + len <= dayEnd) {
      if (!collides(t, t + len)) {
        ok = true;
        break;
      }
      t += 15 * MIN;
    }
    if (ok) {
      placed.push({ taskId: x.t.id, at: t, minutes: len / MIN, fixed: false });
      cursor = t + len + GAP;
    } else overflow.push(x.t.id);
  }

  return { day, slots: [...busy, ...placed].sort((a, b) => a.at - b.at), overflow };
}

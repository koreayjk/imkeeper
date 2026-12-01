import { CALLS_ENABLED } from './config';
// 비서가 '먼저 챙기는' 제안들 — 할 일 기록만으로 계산 (로그인 없이도 동작)
import { Group, Settings, Task } from './types';
import { bucketOf, Occ, occForPeriod, occurrencesBetween, whenLabel } from './logic';
import { addDays, DAY, HOUR, parseDateKey, startOfDay, weekKey, weekStart } from './dates';

export type NudgeAction =
  | { kind: 'complete'; taskId: string; label: string }
  | { kind: 'tomorrow'; taskIds: string[]; label: string }
  | { kind: 'lead'; taskId: string; label: string }
  | { kind: 'plan'; label: string }
  | { kind: 'review'; label: string }
  | { kind: 'remind'; taskId: string; label: string }
  | { kind: 'call'; taskId: string; label: string }
  | { kind: 'dismiss'; label: string };

export interface Nudge {
  id: string;
  tone: 'late' | 'busy' | 'habit' | 'review' | 'evening' | 'team';
  tag: string;
  title: string;
  body: string;
  actions: NudgeAction[];
}

/** 완료 기록 key → 그 회차 */
export function occOfKey(task: Task, key: string): Occ | null {
  if (task.repeat === 'once') return occForPeriod(task, 0);
  if (key.startsWith('W')) return occForPeriod(task, parseDateKey(key.slice(1)));
  if (key.startsWith('M')) return occForPeriod(task, parseDateKey(key.slice(1) + '-01'));
  return occForPeriod(task, parseDateKey(key));
}

/** 마감 직전(6시간 안)이나 마감 뒤에 끝낸 회차 수 — 최근 3번 중 */
export function lastMinuteCount(task: Task): { late: number; total: number } {
  const entries = Object.entries(task.done)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  let late = 0;
  for (const [key, at] of entries) {
    const o = occOfKey(task, key);
    if (o && at > o.dueAt - 6 * HOUR) late++;
  }
  return { late, total: entries.length };
}

/** 매일 할 일의 연속 완료 일수 */
export function streak(task: Task, now: number): number {
  if (task.repeat !== 'daily') return 0;
  let n = 0;
  let d = startOfDay(now);
  // 오늘 아직 안 했으면 어제부터 셈
  const todayOcc = occurrencesBetween(task, d, d).find((o) => o.dayStart === d);
  if (todayOcc && task.done[todayOcc.key] === undefined) d = addDays(d, -1);
  for (let i = 0; i < 400; i++) {
    const occ = occurrencesBetween(task, d, d).find((o) => o.dayStart === d);
    if (occ) {
      if (task.done[occ.key] === undefined) break;
      n++;
    }
    d = addDays(d, -1);
    if (d < startOfDay(task.createdAt) - DAY) break;
  }
  return n;
}

export function computeNudges(tasks: Task[], groups: Group[], _settings: Settings, now: number, dismissed: Record<string, number>, hasPlanToday: boolean): Nudge[] {
  const out: Nudge[] = [];
  const gname = (id: string) => groups.find((g) => g.id === id)?.name ?? '';
  const items = tasks.map((t) => ({ t, b: bucketOf(t, now) })).filter((x) => x.b);
  const overdue = items.filter((x) => x.b!.bucket === 'overdue').sort((a, b) => (a.b!.occ?.dueAt ?? 0) - (b.b!.occ?.dueAt ?? 0));
  const today = items.filter((x) => x.b!.bucket === 'today');
  const hour = new Date(now).getHours();
  const dayKey = new Date(startOfDay(now)).toDateString();

  // 1) 밀린 일 (오래된 것부터 3개)
  for (const { t, b } of overdue.slice(0, 3)) {
    const id = `late:${t.id}:${b!.occ?.key}`;
    if (dismissed[id]) continue;
    const hours = Math.floor((now - (b!.occ?.dueAt ?? now)) / HOUR);
    const age = hours >= 24 ? `${Math.floor(hours / 24)}일째` : hours >= 1 ? `${hours}시간째` : '방금';
    out.push({
      id,
      tone: 'late',
      tag: '밀린 일',
      title: `${t.title}, ${age} 밀려 있어요`,
      body: `${gname(t.groupId)} · 마감 ${whenLabel(t, b!.occ, now)}`,
      actions: [
        { kind: 'complete', taskId: t.id, label: '완료했어요' },
        { kind: 'tomorrow', taskIds: [t.id], label: '내일 오전으로' },
        { kind: 'dismiss', label: '괜찮아요' },
      ],
    });
  }

  // 2) 바쁜 날 → 하루 계획
  const load = overdue.length + today.length;
  if (load >= 5 && !hasPlanToday && hour < 18 && !dismissed[`busy:${dayKey}`]) {
    out.push({
      id: `busy:${dayKey}`,
      tone: 'busy',
      tag: '오늘 계획',
      title: `오늘 챙길 일이 ${load}개예요`,
      body: '빈 시간에 순서대로 배치해서 하루 계획을 짜드릴까요?',
      actions: [
        { kind: 'plan', label: '계획 짜기' },
        { kind: 'dismiss', label: '괜찮아요' },
      ],
    });
  }

  // 3) 저녁: 오늘 남은 일 → 내일로
  const leftToday = today.filter((x) => x.t.repeat === 'once');
  if (hour >= 18 && leftToday.length && !dismissed[`evening:${dayKey}`]) {
    out.push({
      id: `evening:${dayKey}`,
      tone: 'evening',
      tag: '저녁 점검',
      title: `오늘 남은 일 ${leftToday.length}개, 내일로 옮길까요?`,
      body: leftToday.slice(0, 3).map((x) => x.t.title).join(', ') + (leftToday.length > 3 ? ' 외' : ''),
      actions: [
        { kind: 'tomorrow', taskIds: leftToday.map((x) => x.t.id), label: '모두 내일로' },
        { kind: 'dismiss', label: '오늘 할게요' },
      ],
    });
  }

  // 4) 습관: 마감 직전에 끝내는 반복 업무 → 하루 전 미리 알림
  for (const t of tasks) {
    if (t.repeat === 'once' || t.repeat === 'daily' || t.leadDays) continue;
    const id = `habit:${t.id}`;
    if (dismissed[id]) continue;
    const { late, total } = lastMinuteCount(t);
    if (total >= 3 && late >= 2) {
      out.push({
        id,
        tone: 'habit',
        tag: '습관',
        title: `${t.title}, 최근 ${total}번 중 ${late}번을 마감 직전에 끝내셨어요`,
        body: '하루 전 오후 4시에 미리 알려드릴까요?',
        actions: [
          { kind: 'lead', taskId: t.id, label: '하루 전에 알려줘' },
          { kind: 'dismiss', label: '지금처럼' },
        ],
      });
    }
  }

  // 5) 금·토·일: 주간 돌아보기
  const wd = new Date(now).getDay();
  const wk = weekKey(now);
  if ((wd === 5 || wd === 6 || wd === 0) && !dismissed[`review:${wk}`]) {
    out.push({
      id: `review:${wk}`,
      tone: 'review',
      tag: '돌아보기',
      title: '이번 주를 돌아볼 시간이에요',
      body: '완료율과 자주 밀린 일을 보고, 주간 보고서 초안도 만들 수 있어요.',
      actions: [
        { kind: 'review', label: '돌아보기' },
        { kind: 'dismiss', label: '나중에' },
      ],
    });
  }

  return out;
}

// ───── 함께 쓰는 목록: 맡은 일 / 맡긴 일 ─────
export function teamNudges(
  tasks: Task[],
  groups: Group[],
  me: string | null,
  names: Record<string, string>,
  now: number,
  dismissed: Record<string, number>,
): Nudge[] {
  if (!me) return [];
  const out: Nudge[] = [];
  const who = (id?: string) => (id && names[id]) || '팀원';
  const gname = (id: string) => groups.find((g) => g.id === id)?.name ?? '';
  for (const t of tasks) {
    if (!t.spaceId || !t.assignee) continue;
    const b = bucketOf(t, now);
    if (!b) continue;
    const key = b.occ?.key ?? 'once';
    // 1) 누가 나에게 맡긴 새 일
    if (t.assignee === me && t.assignedBy && t.assignedBy !== me && b.bucket !== 'done' && (t.assignedAt ?? 0) > now - 7 * DAY) {
      const id = `asg:${t.id}:${t.assignedAt}`;
      if (!dismissed[id]) {
        out.push({
          id,
          tone: 'team',
          tag: '맡은 일',
          title: `${who(t.assignedBy)}님이 맡겼어요: ${t.title}`,
          body: [gname(t.groupId), b.occ ? `마감 ${whenLabel(t, b.occ, now)}` : ''].filter(Boolean).join(' · '),
          actions: [
            { kind: 'complete', taskId: t.id, label: '완료했어요' },
            { kind: 'dismiss', label: '확인했어요' },
          ],
        });
      }
    }
    if (t.assignedBy !== me || t.assignee === me) continue;
    // 2) 내가 맡긴 일을 끝냄
    const doneAt = t.done[key];
    if (b.bucket === 'done' && doneAt && doneAt > now - 2 * DAY) {
      const id = `fin:${t.id}:${key}`;
      if (!dismissed[id]) {
        out.push({
          id,
          tone: 'team',
          tag: '완료 소식',
          title: `${who(t.doneBy?.[key] ?? t.assignee)}님이 끝냈어요: ${t.title}`,
          body: gname(t.groupId),
          actions: [{ kind: 'dismiss', label: '확인' }],
        });
      }
    }
    // 3) 내가 맡긴 일이 밀림 → 확인 요청
    if (b.bucket === 'overdue') {
      const id = `ask:${t.id}:${key}`;
      if (!dismissed[id]) {
        out.push({
          id,
          tone: 'team',
          tag: '맡긴 일',
          title: `${who(t.assignee)}님 일이 밀렸어요: ${t.title}`,
          body: `마감 ${whenLabel(t, b.occ, now)} · 대신 확인 요청을 보낼까요?`,
          actions: [
            { kind: 'remind', taskId: t.id, label: '확인 요청 보내기' },
            ...(CALLS_ENABLED ? [{ kind: 'call' as const, taskId: t.id, label: '📞 비서가 전화로 확인' }] : []),
            { kind: 'dismiss', label: '괜찮아요' },
          ],
        });
      }
    }
  }
  return out;
}

// ───── 주간 돌아보기 ─────
export interface WeekStats {
  from: number;
  to: number;
  total: number;
  done: number;
  byGroup: { id: string; name: string; color: string; total: number; done: number }[];
  streaks: { title: string; days: number }[];
  lateOnes: { title: string; count: number }[];
  doneTitles: string[];
  openTitles: string[];
}

export function weekStats(tasks: Task[], groups: Group[], now: number, offsetWeeks = 0): WeekStats {
  const from = addDays(weekStart(now), -7 * offsetWeeks);
  const to = Math.min(addDays(from, 6), startOfDay(now));
  const byGroup = new Map<string, { total: number; done: number }>();
  let total = 0;
  let done = 0;
  const lateMap = new Map<string, number>();
  const doneTitles: string[] = [];
  const openTitles: string[] = [];
  for (const t of tasks) {
    for (const o of occurrencesBetween(t, from, to)) {
      if (o.dayStart < from || o.dayStart > to) continue;
      total++;
      const g = byGroup.get(t.groupId) ?? { total: 0, done: 0 };
      g.total++;
      const at = t.done[o.key];
      if (at !== undefined) {
        done++;
        g.done++;
        if (!doneTitles.includes(t.title)) doneTitles.push(t.title);
        if (at > o.dueAt) lateMap.set(t.title, (lateMap.get(t.title) ?? 0) + 1);
      } else {
        if (o.dueAt < now) lateMap.set(t.title, (lateMap.get(t.title) ?? 0) + 1);
        if (!openTitles.includes(t.title)) openTitles.push(t.title);
      }
      byGroup.set(t.groupId, g);
    }
  }
  return {
    from,
    to: addDays(from, 6),
    total,
    done,
    byGroup: groups
      .filter((g) => byGroup.has(g.id))
      .map((g) => ({ id: g.id, name: g.name, color: g.color, ...byGroup.get(g.id)! })),
    streaks: tasks
      .filter((t) => t.repeat === 'daily')
      .map((t) => ({ title: t.title, days: streak(t, now) }))
      .filter((x) => x.days >= 2)
      .sort((a, b) => b.days - a.days)
      .slice(0, 3),
    lateOnes: [...lateMap.entries()]
      .map(([title, count]) => ({ title, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3),
    doneTitles,
    openTitles,
  };
}

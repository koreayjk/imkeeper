// 홈 화면 위젯에 보낼 내용 (앱과 위젯이 같이 씀)
import type { Group, Task } from './types';
import { bucketOf } from './logic';
import { addDays, fmtHHMM, startOfDay, WD } from './dates';

export type WidgetItem = { t: string; s: string; late: boolean; c: string };
export type WidgetProps = { date: string; count: number; overdue: number; items: WidgetItem[]; empty: string };

export function widgetProps(tasks: Task[], groups: Group[], at: number): WidgetProps {
  const d = new Date(at);
  const color = (id: string) => groups.find((g) => g.id === id)?.color ?? '#6B6B72';
  const rows = tasks
    .map((t) => ({ t, b: bucketOf(t, at) }))
    .filter((x) => x.b && (x.b.bucket === 'overdue' || x.b.bucket === 'today'))
    .sort((a, b) => (a.b!.bucket === 'overdue' ? 0 : 1) - (b.b!.bucket === 'overdue' ? 0 : 1) || (a.b!.occ?.dueAt ?? 0) - (b.b!.occ?.dueAt ?? 0));
  const overdue = rows.filter((x) => x.b!.bucket === 'overdue').length;
  return {
    date: `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`,
    count: rows.length,
    overdue,
    items: rows.slice(0, 8).map(({ t, b }) => ({
      t: t.title,
      s: b!.bucket === 'overdue' ? '밀림' : t.time ? fmtHHMM(t.time).replace('오전 ', '').replace('오후 ', '') : '오늘',
      late: b!.bucket === 'overdue',
      c: color(t.groupId),
    })),
    empty: rows.length ? '' : '오늘 할 일 끝! 🎉',
  };
}

/** 지금 + 내일 0시 1분 화면 (앱을 안 열어도 날이 바뀌면 넘어가게) */
export function widgetTimeline(tasks: Task[], groups: Group[], now: number) {
  const next = addDays(startOfDay(now), 1) + 60_000;
  return [
    { date: new Date(now), props: widgetProps(tasks, groups, now) },
    { date: new Date(next), props: widgetProps(tasks, groups, next) },
  ];
}

// 아이폰 캘린더(구글·iCloud·Outlook 계정 포함) 일정 읽기 / 할 일을 캘린더에 넣기
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Cal from 'expo-calendar';
import type { Task } from './types';
import { atTime, parseDateKey } from './dates';

export const CALENDAR_OK = Platform.OS !== 'web';

export interface CalEvent {
  id: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  color?: string;
  calendar: string;
}

export async function calendarAllowed(ask: boolean): Promise<boolean> {
  if (!CALENDAR_OK) return false;
  try {
    const cur = await Cal.getCalendarPermissions();
    if (cur.granted) return true;
    if (!ask || !cur.canAskAgain) return false;
    return (await Cal.requestCalendarPermissions()).granted;
  } catch {
    return false;
  }
}

const toMs = (d: string | Date | undefined | null) => (d ? new Date(d).getTime() : 0);

export async function eventsBetween(from: number, to: number): Promise<CalEvent[]> {
  if (!(await calendarAllowed(false))) return [];
  const cals = await Cal.getCalendars(Cal.EntityTypes.EVENT);
  if (!cals.length) return [];
  const list = await Cal.listEvents(cals, new Date(from), new Date(to));
  const byId = new Map(cals.map((c) => [c.id, c]));
  return list
    .map((e) => {
      const ev = e as unknown as { id: string; title: string; calendarId: string; startDate: string | Date; endDate: string | Date; allDay?: boolean };
      const c = byId.get(ev.calendarId);
      return { id: ev.id, title: ev.title || '(제목 없음)', start: toMs(ev.startDate), end: toMs(ev.endDate), allDay: !!ev.allDay, color: c?.color, calendar: c?.title ?? '' };
    })
    .filter((e) => e.end > from && e.start < to)
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start);
}

/** from~to 사이 일정. 켜져 있을 때만, 앱이 다시 열릴 때마다 새로 읽음 */
export function useCalendarEvents(enabled: boolean | undefined, from: number, to: number): CalEvent[] {
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setTick((x) => x + 1));
    const t = setInterval(() => setTick((x) => x + 1), 5 * 60_000);
    return () => {
      sub.remove();
      clearInterval(t);
    };
  }, []);
  useEffect(() => {
    if (!enabled || !CALENDAR_OK) {
      setEvents([]);
      return;
    }
    let alive = true;
    eventsBetween(from, to)
      .then((e) => alive && setEvents(e))
      .catch(() => alive && setEvents([]));
    return () => {
      alive = false;
    };
  }, [enabled, from, to, tick]);
  return events;
}

/** 할 일을 기본 캘린더에 일정으로 추가 (날짜가 있는 한 번짜리만) */
export async function addTaskToCalendar(task: Pick<Task, 'title' | 'date' | 'time' | 'note' | 'strength'>): Promise<'added' | 'denied' | 'no-date'> {
  if (!task.date) return 'no-date';
  if (!(await calendarAllowed(true))) return 'denied';
  const day = parseDateKey(task.date);
  const cal = Cal.getDefaultCalendarSync();
  const start = task.time ? atTime(day, task.time) : day;
  const end = task.time ? start + (task.strength === 'strong' ? 60 : 30) * 60_000 : day + 24 * 3600_000;
  await cal.createEvent({
    title: task.title,
    startDate: new Date(start),
    endDate: new Date(end),
    allDay: !task.time,
    notes: [task.note, 'IM Keeper에서 추가'].filter(Boolean).join('\n'),
  });
  return 'added';
}

export const fmtTime = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

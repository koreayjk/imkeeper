// ✨ AI 정리 — 대충 적은 업무를 AI가 나눠서 그룹 · 날짜 · 긴급 · 하위 항목까지 채움 (biseo-sort)
import { supabase } from './supabase';
import { dateKey } from './dates';
import type { Draft, Group, Repeat, Task } from './types';

export interface SortItem {
  title: string;
  group: string;
  /** 기존 그룹에 안 맞을 때 AI가 제안하는 넓은 영역의 새 그룹 이름 */
  newGroup?: string;
  repeat: Repeat;
  date?: string;
  time?: string;
  weekdays?: number[];
  weekday?: number;
  monthDay?: number;
  urgent: boolean;
  /** AI가 판단한 중요함 (아이젠하워) */
  important?: boolean;
  strong: boolean;
  subtasks: string[];
  early: number[];
  note: string;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('biseo-sort', { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    let m = error.message;
    try {
      const j = ctx ? await ctx.json() : null;
      if (j?.error) m = j.error;
    } catch {
      // 그대로
    }
    throw new Error(m);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

/** 내가 직접 분류한 습관(최근 것 먼저) — AI가 같은 방식으로 따라 하도록 */
const habits = (tasks: Task[], groups: Group[]) => {
  const seen = new Set<string>();
  return [...tasks]
    .filter((t) => !t.spaceId && t.title)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    .flatMap((t) => {
      const g = groups.find((x) => x.id === t.groupId)?.name;
      if (!g || seen.has(t.title)) return [];
      seen.add(t.title);
      return [{ title: t.title, group: g, time: t.time }];
    })
    .slice(0, 50);
};

export const aiSort = (text: string, groups: Group[], tasks: Task[] = []) =>
  call<{ items: SortItem[] }>({ text, groups: groups.map((g) => ({ id: g.id, name: g.name })), today: dateKey(Date.now()), examples: habits(tasks, groups) }).then((r) => r.items);

export const aiRegroup = (tasks: Task[], groups: Group[]) =>
  call<{ moves: { id: string; group: string }[] }>({
    mode: 'regroup',
    groups: groups.map((g) => ({ id: g.id, name: g.name })),
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, note: t.note })),
    today: dateKey(Date.now()),
  }).then((r) => r.moves);

export interface Organized {
  groups: string[];
  assign: { id: string; group: string }[];
}

/** 전체 분류를 5~8개 균형 잡힌 그룹으로 새로 제안 */
export const aiOrganize = (tasks: Task[], groups: Group[]) =>
  call<Organized>({
    mode: 'organize',
    groups: groups.map((g) => ({ id: g.id, name: g.name })),
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, note: t.note, group: groups.find((g) => g.id === t.groupId)?.name ?? '' })),
    today: dateKey(Date.now()),
  });

/** 아직 중요함을 판단하지 않은 할 일을 AI가 중요/안 중요로 나눔 */
export const aiImportance = (tasks: Task[], about?: string) =>
  call<{ marks: { id: string; important: boolean }[] }>({
    mode: 'importance',
    about,
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, note: t.note, subtasks: t.subtasks?.length })),
    today: dateKey(Date.now()),
  }).then((r) => r.marks);

let n = 0;
const sid = () => `s${Date.now().toString(36)}${(n++).toString(36)}`;

export function toDraft(x: SortItem, groupId: string): Draft {
  return {
    title: x.title,
    groupId,
    repeat: x.repeat,
    // 🚩 급한데 날짜를 안 적었으면 오늘로
    date: x.repeat === 'once' ? x.date ?? (x.urgent ? dateKey(Date.now()) : undefined) : undefined,
    time: x.time,
    weekdays: x.weekdays,
    weekday: x.weekday,
    monthDay: x.monthDay,
    strength: x.strong || x.urgent ? 'strong' : 'normal',
    urgent: x.urgent || undefined,
    imp: x.important,
    subtasks: x.subtasks.length ? x.subtasks.map((title) => ({ id: sid(), title })) : undefined,
    early: x.early.length ? x.early : undefined,
    note: x.note || undefined,
  };
}

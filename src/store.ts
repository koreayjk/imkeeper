import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Draft, Group, Task } from './types';
import { completeKey } from './logic';
import { DAY, HOUR } from './dates';

const KEY = 'imbiseo:v1';

export const COLORS = ['#E5484D', '#F76B15', '#E2A336', '#30A46C', '#0090FF', '#8E4EC6', '#D6409F', '#12A594', '#6E6E73'];

const DEFAULT_GROUPS: Group[] = [
  { id: 'g-ministry', name: '사역', color: '#8E4EC6' },
  { id: 'g-into', name: 'INTO유학', color: '#0090FF' },
  { id: 'g-dev', name: '개발', color: '#12A594' },
  { id: 'g-study', name: '학업', color: '#F76B15' },
  { id: 'g-home', name: '가정', color: '#E5484D' },
];

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

interface State {
  tasks: Task[];
  groups: Group[];
}

export function useStore() {
  const [state, setState] = useState<State>({ tasks: [], groups: DEFAULT_GROUPS });
  const [ready, setReady] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) {
          const s = JSON.parse(raw) as State;
          // 완료한 지 60일 넘은 한 번짜리 할 일은 정리
          const cutoff = Date.now() - 60 * DAY;
          s.tasks = s.tasks.filter((t) => !(t.repeat === 'once' && t.done.once && t.done.once < cutoff));
          setState(s);
        }
      })
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => AsyncStorage.setItem(KEY, JSON.stringify(state)), 300);
  }, [state, ready]);

  const updateTask = useCallback((id: string, fn: (t: Task) => Task) => {
    setState((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? fn(t) : t)) }));
  }, []);

  const saveDraft = useCallback((d: Draft) => {
    setState((s) => {
      if (d.id) {
        return {
          ...s,
          tasks: s.tasks.map((t) => (t.id === d.id ? { ...t, ...d, id: t.id, snoozeUntil: undefined, snoozeKey: undefined } : t)),
        };
      }
      const task: Task = { ...d, id: uid(), done: {}, createdAt: Date.now() };
      return { ...s, tasks: [task, ...s.tasks] };
    });
  }, []);

  const deleteTask = useCallback((id: string) => {
    setState((s) => ({ ...s, tasks: s.tasks.filter((t) => t.id !== id) }));
  }, []);

  /** 완료 체크. key 를 안 주면 지금 회차 */
  const complete = useCallback(
    (id: string, key?: string) =>
      updateTask(id, (t) => ({
        ...t,
        done: { ...t.done, [key ?? completeKey(t, Date.now())]: Date.now() },
        snoozeUntil: undefined,
        snoozeKey: undefined,
      })),
    [updateTask],
  );

  const uncomplete = useCallback(
    (id: string, key?: string) =>
      updateTask(id, (t) => {
        const done = { ...t.done };
        delete done[key ?? completeKey(t, Date.now())];
        return { ...t, done };
      }),
    [updateTask],
  );

  const snooze = useCallback(
    (id: string, key?: string, ms = HOUR) =>
      updateTask(id, (t) => ({ ...t, snoozeUntil: Date.now() + ms, snoozeKey: key ?? completeKey(t, Date.now()) })),
    [updateTask],
  );

  const setGroups = useCallback((fn: (g: Group[]) => Group[]) => {
    setState((s) => ({ ...s, groups: fn(s.groups) }));
  }, []);

  const removeGroup = useCallback((id: string) => {
    setState((s) => {
      const rest = s.groups.filter((g) => g.id !== id);
      if (rest.length === 0) return s;
      return {
        groups: rest,
        tasks: s.tasks.map((t) => (t.groupId === id ? { ...t, groupId: rest[0].id } : t)),
      };
    });
  }, []);

  return { ...state, ready, saveDraft, deleteTask, complete, uncomplete, snooze, setGroups, removeGroup };
}

export type Store = ReturnType<typeof useStore>;

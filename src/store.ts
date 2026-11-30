import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Draft, Group, Task } from './types';
import { completeKey } from './logic';
import { DAY, HOUR } from './dates';
import { supabase } from './supabase';

const KEY = 'imbiseo:v1';

export const COLORS = ['#E5484D', '#F76B15', '#E2A336', '#30A46C', '#0090FF', '#8E4EC6', '#D6409F', '#12A594', '#6E6E73'];

const DEFAULT_GROUPS: Group[] = [
  { id: 'g-ministry', name: '사역', color: '#8E4EC6', sort: 0, updatedAt: 1 },
  { id: 'g-into', name: 'INTO유학', color: '#0090FF', sort: 1, updatedAt: 1 },
  { id: 'g-dev', name: '개발', color: '#12A594', sort: 2, updatedAt: 1 },
  { id: 'g-study', name: '학업', color: '#F76B15', sort: 3, updatedAt: 1 },
  { id: 'g-home', name: '가정', color: '#E5484D', sort: 4, updatedAt: 1 },
];

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

type Kind = 'task' | 'group';

interface State {
  tasks: Task[];
  groups: Group[];
  /** 삭제 기록 (다른 기기에도 삭제를 전달하기 위해) */
  tombstones: Record<string, { at: number; kind: Kind }>;
  /** 이 시각 이후에 바뀐 것만 서버로 올림 */
  lastPushedAt: number;
  /** 서버에서 이 시각 이후 바뀐 것만 받아옴 */
  lastPull: string | null;
  /** 동기화 중인 계정 (계정이 바뀌면 처음부터 다시) */
  syncUser: string | null;
}

interface Row {
  id: string;
  kind: Kind;
  data: Task | Group | Record<string, never>;
  deleted: boolean;
  updated_at: number;
  server_updated_at?: string;
}

const sortGroups = (g: Group[]) => [...g].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
const ts = (x: { updatedAt?: number; createdAt?: number }) => x.updatedAt ?? x.createdAt ?? 0;

export function mergeRows(s: State, rows: Row[]): State {
  let tasks = [...s.tasks];
  let groups = [...s.groups];
  const tombstones = { ...s.tombstones };
  for (const r of rows) {
    const list: (Task | Group)[] = r.kind === 'task' ? tasks : groups;
    const local = list.find((x) => x.id === r.id);
    const localTs = local ? ts(local) : tombstones[r.id]?.at ?? -1;
    if (r.updated_at <= localTs) continue;
    if (r.kind === 'task') {
      tasks = tasks.filter((t) => t.id !== r.id);
      if (!r.deleted) tasks.push({ ...(r.data as Task), updatedAt: r.updated_at });
    } else {
      groups = groups.filter((g) => g.id !== r.id);
      if (!r.deleted) groups.push({ ...(r.data as Group), updatedAt: r.updated_at });
    }
    if (r.deleted) tombstones[r.id] = { at: r.updated_at, kind: r.kind };
    else delete tombstones[r.id];
  }
  // 그룹이 사라진 할 일은 첫 그룹으로
  const sorted = sortGroups(groups);
  if (sorted.length) tasks = tasks.map((t) => (sorted.some((g) => g.id === t.groupId) ? t : { ...t, groupId: sorted[0].id }));
  return { ...s, tasks, groups: sorted, tombstones };
}

export function useStore(userId: string | null) {
  const [state, setState] = useState<State>({
    tasks: [],
    groups: DEFAULT_GROUPS,
    tombstones: {},
    lastPushedAt: 0,
    lastPull: null,
    syncUser: null,
  });
  const [ready, setReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) {
          const s = JSON.parse(raw) as Partial<State>;
          const cutoff = Date.now() - 60 * DAY;
          setState((cur) => ({
            ...cur,
            ...s,
            tombstones: s.tombstones ?? {},
            lastPushedAt: s.lastPushedAt ?? 0,
            lastPull: s.lastPull ?? null,
            syncUser: s.syncUser ?? null,
            tasks: (s.tasks ?? []).filter((t) => !(t.repeat === 'once' && t.done.once && t.done.once < cutoff)),
            groups: sortGroups(s.groups ?? DEFAULT_GROUPS),
          }));
        }
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {});
    }, 300);
  }, [state, ready]);

  // ───── 동기화 ─────
  const busy = useRef(false);
  const again = useRef(false);
  const sync = useCallback(async () => {
    if (!userId || !ready) return;
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    setSyncing(true);
    try {
      do {
        again.current = false;
        // 계정이 바뀌었으면 전부 다시 올리고 받기
        if (stateRef.current.syncUser !== userId) {
          setState((s) => ({ ...s, syncUser: userId, lastPushedAt: 0, lastPull: null }));
          stateRef.current = { ...stateRef.current, syncUser: userId, lastPushedAt: 0, lastPull: null };
        }
        const startedAt = Date.now();

        // 1) 받아오기
        let lastPull = stateRef.current.lastPull;
        for (let page = 0; page < 20; page++) {
          let q = supabase.from('biseo_items').select('id,kind,data,deleted,updated_at,server_updated_at').order('server_updated_at').limit(500);
          if (lastPull) q = q.gt('server_updated_at', lastPull);
          const { data, error } = await q;
          if (error) throw error;
          if (!data?.length) break;
          lastPull = data[data.length - 1].server_updated_at as string;
          const merged = mergeRows(stateRef.current, data as Row[]);
          stateRef.current = { ...merged, lastPull };
          setState((s) => ({ ...mergeRows(s, data as Row[]), lastPull }));
          if (data.length < 500) break;
        }

        // 2) 올리기
        const s = stateRef.current;
        const rows: Row[] = [
          ...s.tasks.filter((t) => ts(t) > s.lastPushedAt).map((t) => ({ id: t.id, kind: 'task' as Kind, data: t, deleted: false, updated_at: ts(t) })),
          ...s.groups.filter((g) => ts(g) > s.lastPushedAt).map((g) => ({ id: g.id, kind: 'group' as Kind, data: g, deleted: false, updated_at: ts(g) })),
          ...Object.entries(s.tombstones)
            .filter(([, v]) => v.at > s.lastPushedAt)
            .map(([id, v]) => ({ id, kind: v.kind, data: {}, deleted: true, updated_at: v.at })),
        ];
        for (let i = 0; i < rows.length; i += 200) {
          const { error } = await supabase.from('biseo_items').upsert(rows.slice(i, i + 200), { onConflict: 'user_id,id' });
          if (error) throw error;
        }
        stateRef.current = { ...stateRef.current, lastPushedAt: startedAt - 1 };
        setState((x) => ({ ...x, lastPushedAt: startedAt - 1 }));
      } while (again.current);
      setSyncError(null);
    } catch (e) {
      setSyncError(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
      setSyncing(false);
    }
  }, [userId, ready]);

  // 바뀐 뒤 1.5초 후 자동 동기화
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!userId || !ready) return;
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(sync, 1500);
  }, [state.tasks, state.groups, state.tombstones, userId, ready, sync]);

  // ───── 변경 ─────
  const updateTask = useCallback((id: string, fn: (t: Task) => Task) => {
    setState((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? { ...fn(t), updatedAt: Date.now() } : t)) }));
  }, []);

  const saveDraft = useCallback((d: Draft) => {
    setState((s) => {
      const now = Date.now();
      if (d.id && s.tasks.some((t) => t.id === d.id)) {
        return {
          ...s,
          tasks: s.tasks.map((t) =>
            t.id === d.id ? { ...t, ...d, id: t.id, snoozeUntil: undefined, snoozeKey: undefined, updatedAt: now } : t,
          ),
        };
      }
      const task: Task = { ...d, id: uid(), done: {}, createdAt: now, updatedAt: now };
      return { ...s, tasks: [task, ...s.tasks] };
    });
  }, []);

  const deleteTask = useCallback((id: string) => {
    setState((s) => ({
      ...s,
      tasks: s.tasks.filter((t) => t.id !== id),
      tombstones: { ...s.tombstones, [id]: { at: Date.now(), kind: 'task' } },
    }));
  }, []);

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
    setState((s) => {
      const now = Date.now();
      const next = fn(s.groups).map((g, i) => {
        const old = s.groups.find((o) => o.id === g.id);
        const changed = !old || old !== g || old.sort !== i;
        return changed ? { ...g, sort: i, updatedAt: now } : g;
      });
      return { ...s, groups: next };
    });
  }, []);

  const removeGroup = useCallback((id: string) => {
    setState((s) => {
      const rest = s.groups.filter((g) => g.id !== id);
      if (rest.length === 0) return s;
      const now = Date.now();
      return {
        ...s,
        groups: rest,
        tasks: s.tasks.map((t) => (t.groupId === id ? { ...t, groupId: rest[0].id, updatedAt: now } : t)),
        tombstones: { ...s.tombstones, [id]: { at: now, kind: 'group' } },
      };
    });
  }, []);

  const addGroup = useCallback((name: string): string => {
    const id = uid();
    setState((s) => ({
      ...s,
      groups: [...s.groups, { id, name, color: COLORS[s.groups.length % COLORS.length], sort: s.groups.length, updatedAt: Date.now() }],
    }));
    return id;
  }, []);

  return {
    tasks: state.tasks,
    groups: state.groups,
    ready,
    syncing,
    syncError,
    sync,
    saveDraft,
    deleteTask,
    complete,
    uncomplete,
    snooze,
    setGroups,
    removeGroup,
    addGroup,
    updateTask,
  };
}

export type Store = ReturnType<typeof useStore>;

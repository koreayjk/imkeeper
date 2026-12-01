import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_SETTINGS, Draft, Group, Member, Settings, Task } from './types';
import { completeKey } from './logic';
import { addDays, DAY, dateKey, HOUR, startOfDay } from './dates';
import type { DayPlan } from './planner';
import { supabase } from './supabase';

const KEY = 'imbiseo:v1';

export const COLORS = ['#7C5CD6', '#2F7CF6', '#E8833A', '#14A38B', '#D9486A', '#C2410C', '#0E7490', '#A16207', '#6E6E73'];

const DEFAULT_GROUPS: Group[] = [
  { id: 'g-ministry', name: 'IM선교회', color: '#7C5CD6', sort: 0, updatedAt: 1 },
  { id: 'g-into', name: 'INTO유학', color: '#2F7CF6', sort: 1, updatedAt: 1 },
  { id: 'g-study', name: '강의·학업', color: '#E8833A', sort: 2, updatedAt: 1 },
  { id: 'g-dev', name: '개발', color: '#14A38B', sort: 3, updatedAt: 1 },
  { id: 'g-home', name: '가정', color: '#D9486A', sort: 4, updatedAt: 1 },
];

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

type Kind = 'task' | 'group' | 'settings';

interface State {
  tasks: Task[];
  groups: Group[];
  settings: Settings;
  /** 이 기기에서만: 오늘 확정한 계획, 넘긴 제안 */
  dayPlan: DayPlan | null;
  dismissed: Record<string, number>;
  /** 삭제 기록 (다른 기기에도 삭제를 전달하기 위해) */
  tombstones: Record<string, { at: number; kind: Kind; spaceId?: string }>;
  /** 함께 쓰는 목록: 서버에서 이 시각 이후 바뀐 것만 받아옴 */
  lastPullShared: string | null;
  /** 함께 쓰는 목록의 사람들 */
  members: Member[];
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
  data: Task | Group | Settings | Record<string, never>;
  deleted: boolean;
  updated_at: number;
  server_updated_at?: string;
  space_id?: string;
  updated_by?: string;
}

const sortGroups = (g: Group[]) => [...g].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
const ts = (x: { updatedAt?: number; createdAt?: number }) => x.updatedAt ?? x.createdAt ?? 0;

export function mergeRows(s: State, rows: Row[]): State {
  let tasks = [...s.tasks];
  let groups = [...s.groups];
  const tombstones = { ...s.tombstones };
  let settings = s.settings;
  for (const r of rows) {
    if (r.kind === 'settings') {
      // 저장한 장소(places)는 기기 안에서만 씀: 서버 값으로 덮어쓰지 않고 이 기기 것을 유지
      if (!r.deleted && r.updated_at > (settings.updatedAt ?? 0)) settings = { ...DEFAULT_SETTINGS, ...(r.data as Settings), places: settings.places, updatedAt: r.updated_at };
      continue;
    }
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
    if (r.deleted) tombstones[r.id] = { at: r.updated_at, kind: r.kind, spaceId: r.space_id };
    else delete tombstones[r.id];
  }
  // 그룹이 사라진 할 일은 첫 그룹으로
  const sorted = sortGroups(groups);
  // (함께 쓰는 목록의 일은 그룹이 곧 도착하므로 그대로 둠)
  const home = sorted.find((g) => !g.spaceId);
  if (home) tasks = tasks.map((t) => (t.spaceId || sorted.some((g) => g.id === t.groupId) ? t : { ...t, groupId: home.id }));
  return { ...s, tasks, groups: sorted, tombstones, settings };
}

export function useStore(userId: string | null) {
  const [state, setState] = useState<State>({
    tasks: [],
    groups: DEFAULT_GROUPS,
    settings: DEFAULT_SETTINGS,
    dayPlan: null,
    dismissed: {},
    tombstones: {},
    lastPushedAt: 0,
    lastPull: null,
    syncUser: null,
    lastPullShared: null,
    members: [],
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
            lastPullShared: s.lastPullShared ?? null,
            members: s.members ?? [],
            tasks: (s.tasks ?? []).filter((t) => !(t.repeat === 'once' && t.done.once && t.done.once < cutoff)),
            groups: sortGroups(s.groups ?? DEFAULT_GROUPS),
            settings: { ...DEFAULT_SETTINGS, ...(s.settings ?? {}) },
            dayPlan: s.dayPlan && s.dayPlan.day === startOfDay(Date.now()) ? s.dayPlan : null,
            dismissed: Object.fromEntries(Object.entries(s.dismissed ?? {}).filter(([, at]) => at > Date.now() - 30 * DAY)),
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
          const reset = { syncUser: userId, lastPushedAt: 0, lastPull: null, lastPullShared: null, members: [] };
          setState((s) => ({ ...s, ...reset }));
          stateRef.current = { ...stateRef.current, ...reset };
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

        // 1-1) 함께 쓰는 목록: 내가 속한 목록과 사람들
        let spaces: Set<string> | null = null;
        {
          const { data: mem, error } = await supabase.from('biseo_space_members').select('space_id,user_id,name,role');
          if (!error && mem) {
            const members: Member[] = mem.map((m) => ({ spaceId: m.space_id, userId: m.user_id, name: m.name, role: m.role }));
            spaces = new Set(members.filter((m) => m.userId === userId).map((m) => m.spaceId));
            const keep = spaces;
            const prune = (x: State): State => ({
              ...x,
              members,
              // 나갔거나 내보내진 목록은 이 기기에서 치움
              groups: x.groups.filter((g) => !g.spaceId || keep.has(g.spaceId)),
              tasks: x.tasks.filter((t) => !t.spaceId || keep.has(t.spaceId)),
              tombstones: Object.fromEntries(Object.entries(x.tombstones).filter(([, v]) => !v.spaceId || keep.has(v.spaceId))),
              // 아직 받지 못한 목록이 있으면 처음부터 받기
              lastPullShared: [...keep].some((sid) => !x.groups.some((g) => g.spaceId === sid)) ? null : x.lastPullShared,
            });
            stateRef.current = prune(stateRef.current);
            setState(prune);
          }
        }
        if (spaces?.size) {
          let cur = stateRef.current.lastPullShared;
          for (let page = 0; page < 20; page++) {
            let q = supabase.from('biseo_shared').select('space_id,id,kind,data,deleted,updated_at,server_updated_at').order('server_updated_at').limit(500);
            if (cur) q = q.gt('server_updated_at', cur);
            const { data, error } = await q;
            if (error) throw error;
            if (!data?.length) break;
            cur = data[data.length - 1].server_updated_at as string;
            const rows = (data as Row[]).map((r) => (r.deleted ? r : { ...r, data: { ...(r.data as Task), spaceId: r.space_id } }));
            const merged = mergeRows(stateRef.current, rows);
            const c = cur;
            stateRef.current = { ...merged, lastPullShared: c };
            setState((x) => ({ ...mergeRows(x, rows), lastPullShared: c }));
            if (data.length < 500) break;
          }
        }

        // 2) 올리기
        const s = stateRef.current;
        const rows: Row[] = [
          ...s.tasks.filter((t) => ts(t) > s.lastPushedAt).map((t) => ({ id: t.id, kind: 'task' as Kind, data: t, deleted: false, updated_at: ts(t) })),
          ...s.groups.filter((g) => ts(g) > s.lastPushedAt).map((g) => ({ id: g.id, kind: 'group' as Kind, data: g, deleted: false, updated_at: ts(g) })),
          ...((s.settings.updatedAt ?? 0) > s.lastPushedAt
            ? [{ id: 'settings', kind: 'settings' as Kind, data: { ...s.settings, places: undefined }, deleted: false, updated_at: s.settings.updatedAt ?? 0 }] // 장소는 서버로 보내지 않음
            : []),
          ...Object.entries(s.tombstones)
            .filter(([, v]) => v.at > s.lastPushedAt)
            .map(([id, v]) => ({ id, kind: v.kind, data: {}, deleted: true, updated_at: v.at })),
        ];
        // 내 것은 biseo_items, 함께 쓰는 목록의 것은 biseo_shared 로
        const spaceOf = (r: Row): string | undefined =>
          r.deleted ? s.tombstones[r.id]?.spaceId : r.kind === 'settings' ? undefined : (r.data as Task | Group).spaceId;
        const mine = rows.filter((r) => !spaceOf(r));
        const shared = rows
          .filter((r) => {
            const sid = spaceOf(r);
            return sid && (!spaces || spaces.has(sid));
          })
          .map((r) => ({ ...r, space_id: spaceOf(r)!, updated_by: userId }));
        for (let i = 0; i < mine.length; i += 200) {
          const { error } = await supabase.from('biseo_items').upsert(mine.slice(i, i + 200), { onConflict: 'user_id,id' });
          if (error) throw error;
        }
        for (let i = 0; i < shared.length; i += 200) {
          const { error } = await supabase.from('biseo_shared').upsert(shared.slice(i, i + 200), { onConflict: 'space_id,id' });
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
  // 동기화가 받아 온 내용으로 화면이 바뀌어도 다시 돌지 않게 — 아직 안 올린 변경이 있을 때만
  useEffect(() => {
    if (!userId || !ready) return;
    const since = state.lastPushedAt;
    const dirty =
      state.syncUser !== userId ||
      state.tasks.some((t) => ts(t) > since) ||
      state.groups.some((g) => ts(g) > since) ||
      (state.settings.updatedAt ?? 0) > since ||
      Object.values(state.tombstones).some((v) => v.at > since);
    if (!dirty) return;
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(sync, 1500);
  }, [state.tasks, state.groups, state.tombstones, state.settings, state.lastPushedAt, state.syncUser, userId, ready, sync]);

  // ───── 변경 ─────
  const updateTask = useCallback((id: string, fn: (t: Task) => Task) => {
    setState((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? { ...fn(t), updatedAt: Date.now() } : t)) }));
  }, []);

  /** 저장하고 할 일 id 를 돌려줌. 그룹이 함께 쓰는 목록이면 그 목록으로, 담당자가 바뀌면 맡긴 사람·시각 기록 */
  const saveDraft = useCallback(
    (d: Draft): string => {
      const id = d.id ?? uid();
      setState((s) => {
        const now = Date.now();
        const spaceId = s.groups.find((g) => g.id === d.groupId)?.spaceId;
        const old = s.tasks.find((t) => t.id === id);
        const assignee = spaceId ? d.assignee : undefined;
        const assignChanged = (assignee ?? null) !== (old?.assignee ?? null);
        const assign = assignChanged
          ? { assignee, assignedBy: assignee ? userId ?? undefined : undefined, assignedAt: assignee ? now : undefined }
          : {};
        let tombstones = s.tombstones;
        // 다른 목록으로 옮기면 원래 자리에서 지움
        if (old && old.spaceId !== spaceId) tombstones = { ...tombstones, [id]: { at: now - 1, kind: 'task', spaceId: old.spaceId } };
        if (old) {
          return {
            ...s,
            tombstones,
            tasks: s.tasks.map((t) =>
              t.id === id ? { ...t, ...d, ...assign, id, spaceId, snoozeUntil: undefined, snoozeKey: undefined, updatedAt: now } : t,
            ),
          };
        }
        const task: Task = { ...d, ...assign, spaceId, id, done: {}, createdAt: now, updatedAt: now };
        return { ...s, tasks: [task, ...s.tasks] };
      });
      return id;
    },
    [userId],
  );

  /** 하위 항목 체크 (회차마다 따로) */
  const toggleSub = useCallback((id: string, occKey: string, subId: string) => {
    setState((s) => ({
      ...s,
      tasks: s.tasks.map((t) => {
        if (t.id !== id) return t;
        const cur = t.subDone?.[occKey] ?? [];
        const next = cur.includes(subId) ? cur.filter((x) => x !== subId) : [...cur, subId];
        // 지난 회차 기록은 최근 것만 남김 (반복하는 일이 길어져도 가볍게)
        const keys = Object.keys(t.subDone ?? {}).filter((k) => k !== occKey).slice(-6);
        const subDone: Record<string, string[]> = Object.fromEntries(keys.map((k) => [k, t.subDone![k]]));
        if (next.length) subDone[occKey] = next;
        return { ...t, subDone, updatedAt: Date.now() };
      }),
    }));
  }, []);

  const deleteTask = useCallback((id: string) => {
    setState((s) => ({
      ...s,
      tasks: s.tasks.filter((t) => t.id !== id),
      tombstones: { ...s.tombstones, [id]: { at: Date.now(), kind: 'task', spaceId: s.tasks.find((t) => t.id === id)?.spaceId } },
    }));
  }, []);

  const complete = useCallback(
    (id: string, key?: string) =>
      updateTask(id, (t) => {
        const k = key ?? completeKey(t, Date.now());
        return {
          ...t,
          done: { ...t.done, [k]: Date.now() },
          doneBy: t.spaceId && userId ? { ...t.doneBy, [k]: userId } : t.doneBy,
          snoozeUntil: undefined,
          snoozeKey: undefined,
        };
      }),
    [updateTask, userId],
  );

  const uncomplete = useCallback(
    (id: string, key?: string) =>
      updateTask(id, (t) => {
        const k = key ?? completeKey(t, Date.now());
        const done = { ...t.done };
        delete done[k];
        const doneBy = t.doneBy ? { ...t.doneBy } : undefined;
        if (doneBy) delete doneBy[k];
        return { ...t, done, doneBy };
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
      // 함께 쓰는 목록은 팀 화면의 '나가기'로만 지움
      if (s.groups.find((g) => g.id === id)?.spaceId) return s;
      const rest = s.groups.filter((g) => g.id !== id);
      const home = rest.find((g) => !g.spaceId);
      if (!home) return s;
      const now = Date.now();
      return {
        ...s,
        groups: rest,
        tasks: s.tasks.map((t) => (t.groupId === id ? { ...t, groupId: home.id, updatedAt: now } : t)),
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

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setState((s) => ({ ...s, settings: { ...s.settings, ...patch, updatedAt: Date.now() } }));
  }, []);

  /** 처음 세팅 적용: 그룹·반복 업무를 더하고(이미 있는 이름은 건너뜀) 설정 저장 */
  const applySetup = useCallback(
    (groupsToAdd: { name: string; color: string }[], tasksToAdd: Draft[], settings: Partial<Settings>) => {
      setState((s) => {
        const now = Date.now();
        let groups = [...s.groups];
        const tombstones = { ...s.tombstones };
        // 템플릿을 골랐으면, 아직 비어 있는 기본 그룹은 치우고 템플릿 그룹으로 바꿈
        if (groupsToAdd.length) {
          const keep = (g: Group) => !g.id.startsWith('g-') || s.tasks.some((t) => t.groupId === g.id) || groupsToAdd.some((x) => x.name === g.name);
          for (const g of groups) if (!keep(g)) tombstones[g.id] = { at: now, kind: 'group' };
          groups = groups.filter(keep);
        }
        const idFor = (name: string) => groups.find((g) => g.name === name)?.id;
        for (const g of groupsToAdd) {
          if (!idFor(g.name)) groups.push({ id: uid(), name: g.name, color: g.color, sort: groups.length, updatedAt: now });
        }
        const existing = new Set(s.tasks.map((t) => t.title));
        const newTasks: Task[] = tasksToAdd
          .filter((d) => !existing.has(d.title))
          .map((d, i) => ({ ...d, groupId: idFor(d.groupId) ?? d.groupId, id: uid() + i, done: {}, createdAt: now, updatedAt: now }));
        return {
          ...s,
          groups: groups.map((g, i) => (g.sort === i ? g : { ...g, sort: i, updatedAt: now })),
          tombstones,
          tasks: [...newTasks, ...s.tasks],
          settings: { ...s.settings, ...settings, onboarded: true, updatedAt: now },
        };
      });
    },
    [],
  );

  const dismiss = useCallback((id: string) => {
    setState((s) => ({ ...s, dismissed: { ...s.dismissed, [id]: Date.now() } }));
  }, []);

  const setDayPlan = useCallback((plan: DayPlan | null) => {
    setState((s) => ({ ...s, dayPlan: plan }));
  }, []);

  /** 내일 오전으로 미루기: 한 번짜리는 날짜를 내일로, 반복은 내일 9시까지 조용히 */
  const moveToTomorrow = useCallback((ids: string[]) => {
    setState((s) => {
      const now = Date.now();
      const tomorrow = addDays(startOfDay(now), 1);
      return {
        ...s,
        tasks: s.tasks.map((t) => {
          if (!ids.includes(t.id)) return t;
          if (t.repeat === 'once') return { ...t, date: dateKey(tomorrow), time: t.time ?? '09:00', snoozeUntil: undefined, snoozeKey: undefined, updatedAt: now };
          return { ...t, snoozeUntil: tomorrow + 9 * HOUR, snoozeKey: completeKey(t, now), updatedAt: now };
        }),
      };
    });
  }, []);

  /** 계정 삭제 뒤: 이 기기의 데이터도 처음 상태로 */
  const resetLocal = useCallback(async () => {
    const fresh: State = {
      tasks: [],
      groups: DEFAULT_GROUPS,
      settings: DEFAULT_SETTINGS,
      dayPlan: null,
      dismissed: {},
      tombstones: {},
      lastPushedAt: 0,
      lastPull: null,
      syncUser: null,
      lastPullShared: null,
      members: [],
    };
    stateRef.current = fresh;
    setState(fresh);
    await AsyncStorage.removeItem(KEY).catch(() => {});
  }, []);

  // ───── 함께 쓰는 목록 ─────
  const myName = () => stateRef.current.settings.displayName?.trim() || '나';

  /** 내 그룹을 함께 쓰는 목록으로: 그룹과 그 안의 할 일을 공유 자리로 옮김 */
  const shareGroup = useCallback(
    async (groupId: string) => {
      const g = stateRef.current.groups.find((x) => x.id === groupId);
      if (!g || g.spaceId) return g?.spaceId;
      const { data: sid, error } = await supabase.rpc('biseo_create_space', { p_name: g.name, p_member_name: myName() });
      if (error) throw error;
      const spaceId = sid as string;
      const move = (s: State): State => {
        const now = Date.now();
        const tombstones = { ...s.tombstones, [groupId]: { at: now - 1, kind: 'group' as Kind } };
        const tasks = s.tasks.map((t) => {
          if (t.groupId !== groupId) return t;
          tombstones[t.id] = { at: now - 1, kind: 'task' };
          return { ...t, spaceId, updatedAt: now };
        });
        return { ...s, tasks, tombstones, groups: s.groups.map((x) => (x.id === groupId ? { ...x, spaceId, updatedAt: now } : x)) };
      };
      stateRef.current = move(stateRef.current);
      setState(move);
      setTimeout(sync, 50);
      return spaceId;
    },
    [sync],
  );

  /** 새 함께 쓰는 목록 (예: 가족 장보기) */
  const createSharedList = useCallback(
    async (name: string) => {
      const { data: sid, error } = await supabase.rpc('biseo_create_space', { p_name: name, p_member_name: myName() });
      if (error) throw error;
      const spaceId = sid as string;
      const add = (s: State): State => ({
        ...s,
        groups: [...s.groups, { id: uid(), name: name.trim() || '함께 쓰는 목록', color: COLORS[s.groups.length % COLORS.length], sort: s.groups.length, updatedAt: Date.now(), spaceId }],
      });
      stateRef.current = add(stateRef.current);
      setState(add);
      setTimeout(sync, 50);
      return spaceId;
    },
    [sync],
  );

  const joinByCode = useCallback(
    async (code: string) => {
      const { data: sid, error } = await supabase.rpc('biseo_join_space', { p_code: code.trim(), p_member_name: myName() });
      if (error) throw new Error(error.message.includes('invalid code') ? '코드가 맞지 않거나 기한(7일)이 지났어요' : error.message);
      stateRef.current = { ...stateRef.current, lastPullShared: null };
      setState((s) => ({ ...s, lastPullShared: null }));
      await sync();
      return sid as string;
    },
    [sync],
  );

  const leaveSpace = useCallback(async (spaceId: string) => {
    const { error } = await supabase.rpc('biseo_leave_space', { p_space: spaceId });
    if (error) throw error;
    const drop = (s: State): State => ({
      ...s,
      groups: s.groups.filter((g) => g.spaceId !== spaceId),
      tasks: s.tasks.filter((t) => t.spaceId !== spaceId),
      members: s.members.filter((m) => m.spaceId !== spaceId),
    });
    stateRef.current = drop(stateRef.current);
    setState(drop);
  }, []);

  const createInvite = useCallback(async (spaceId: string) => {
    const { data, error } = await supabase.rpc('biseo_create_invite', { p_space: spaceId });
    if (error) throw error;
    return data as string;
  }, []);

  const removeMember = useCallback(async (spaceId: string, memberId: string) => {
    const { error } = await supabase.rpc('biseo_remove_member', { p_space: spaceId, p_user: memberId });
    if (error) throw error;
    setState((s) => ({ ...s, members: s.members.filter((m) => !(m.spaceId === spaceId && m.userId === memberId)) }));
  }, []);

  /** 함께 쓰는 목록에서 보일 내 이름 */
  const setDisplayName = useCallback(
    async (name: string) => {
      const n = name.trim().slice(0, 40);
      setState((s) => ({
        ...s,
        settings: { ...s.settings, displayName: n, updatedAt: Date.now() },
        members: s.members.map((m) => (m.userId === userId ? { ...m, name: n } : m)),
      }));
      if (userId) await supabase.from('biseo_space_members').update({ name: n }).eq('user_id', userId);
    },
    [userId],
  );

  /** 맡기기 / 맡기기 취소 */
  const assign = useCallback(
    (taskId: string, to: string | null) =>
      updateTask(taskId, (t) => ({
        ...t,
        assignee: to ?? undefined,
        assignedBy: to ? userId ?? undefined : undefined,
        assignedAt: to ? Date.now() : undefined,
      })),
    [updateTask, userId],
  );

  return {
    dayPlan: state.dayPlan,
    dismissed: state.dismissed,
    dismiss,
    setDayPlan,
    moveToTomorrow,
    settings: state.settings,
    updateSettings,
    applySetup,
    tasks: state.tasks,
    groups: state.groups,
    ready,
    syncing,
    toggleSub,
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
    members: state.members,
    shareGroup,
    createSharedList,
    joinByCode,
    leaveSpace,
    createInvite,
    removeMember,
    setDisplayName,
    assign,
    resetLocal,
  };
}

export type Store = ReturnType<typeof useStore>;

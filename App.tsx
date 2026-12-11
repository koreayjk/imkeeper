import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, KeyboardAvoidingView, Platform, Text, useWindowDimensions, View } from 'react-native';
import * as Linking from 'expo-linking';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import * as Haptics from 'expo-haptics';

import { COLORS, uid, useStore } from './src/store';
import { Draft, Group, isMine, Task } from './src/types';
import { nameMap, notifyTeam, TeamEvent } from './src/team';
import { Bucket, bucketOf, completeKey } from './src/logic';
import { ACTION_DONE, ACTION_SNOOZE, ENABLED, registerDevice, scheduleAll, setupNotifications } from './src/notify';
import { useSession } from './src/auth';
import { AccountSheet } from './src/ui/AccountSheet';
import { AssistantSheet } from './src/ui/AssistantSheet';
import { EditSheet } from './src/ui/EditSheet';
import { GroupsSheet } from './src/ui/GroupsSheet';
import { TabBar, Tab } from './src/ui/TabBar';
import { SideNav } from './src/ui/SideNav';
import { C } from './src/ui/theme';
import { Item, TodayScreen } from './src/screens/TodayScreen';
import { CalendarScreen } from './src/screens/CalendarScreen';
import { TeamScreen } from './src/screens/TeamScreen';
import { MoreScreen } from './src/screens/MoreScreen';
import { OnboardingFlow } from './src/screens/OnboardingFlow';
import { computeNudges, Nudge, NudgeAction, teamNudges } from './src/insights';
import { PlanSheet } from './src/ui/PlanSheet';
import { ReviewSheet } from './src/ui/ReviewSheet';
import { SettingsSheet } from './src/ui/SettingsSheet';
import { PlacesSheet } from './src/ui/PlacesSheet';
import { CallSeed, CallSheet } from './src/ui/CallSheet';
import { CALLS_ENABLED } from './src/config';
import { CallsSheet } from './src/ui/CallsSheet';
import { TcsSheet } from './src/ui/TcsSheet';
import { QuickGuideSheet } from './src/ui/QuickGuideSheet';
import { SortSheet } from './src/ui/SortSheet';
import { aiSort, toDraft } from './src/sort';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { tcsStatus } from './src/tcs';
import { MatrixSheet } from './src/ui/MatrixSheet';
import { RoutinesSheet } from './src/ui/RoutinesSheet';
import { MemorySheet } from './src/ui/MemorySheet';
import { importantOf, Quad } from './src/eisenhower';
import { calendarAllowed, useCalendarEvents } from './src/calendar';
import { syncGeofences } from './src/places';
import { updateWidget } from './src/widget';
import { DAY, startOfDay } from './src/dates';

export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setNow(Date.now()));
    return () => {
      clearInterval(t);
      sub.remove();
    };
  }, []);
  return now;
}

const haptic = () => {
  if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
};

async function dismissDelivered(taskId: string) {
  if (!ENABLED) return;
  const list = await Notifications.getPresentedNotificationsAsync();
  for (const n of list) {
    const ids = (n.request.content.data?.taskIds as string[] | undefined) ?? [];
    if (n.request.content.data?.taskId === taskId || ids.includes(taskId)) {
      await Notifications.dismissNotificationAsync(n.request.identifier);
    }
  }
}

function Main() {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const store = useStore(userId);
  const { tasks: allTasks, groups, ready, settings } = store;
  // 남이 맡은 일은 내 목록·알림·계획에서 뺌 (팀 화면에서는 보임)
  const tasks = useMemo(() => allTasks.filter((t) => isMine(t, userId)), [allTasks, userId]);
  const names = useMemo(() => nameMap(store.members, userId, settings.displayName), [store.members, userId, settings.displayName]);

  // 맡김·완료 소식은 서버에 올라간 뒤 보냄
  const outbox = useRef<{ type: TeamEvent; spaceId: string; taskId: string }[]>([]);
  const tell = (type: TeamEvent, t: { spaceId?: string; id: string } | undefined) => {
    if (!t?.spaceId || !userId) return;
    outbox.current.push({ type, spaceId: t.spaceId, taskId: t.id });
    // 화면이 바뀐(=저장된) 뒤에 동기화
    setTimeout(() => store.sync(), 300);
  };
  useEffect(() => {
    if (store.syncing || store.syncError || !outbox.current.length) return;
    for (const m of outbox.current.splice(0)) notifyTeam(m.type, m.spaceId, m.taskId);
  }, [store.syncing, store.syncError]);
  const tellDone = (taskId: string) => {
    const t = allTasks.find((x) => x.id === taskId);
    if (t?.spaceId && t.assignedBy && t.assignedBy !== userId) tell('done', t);
  };

  // 초대 링크 (웹 ?join=CODE / 앱 imbiseo://join?code=CODE)
  const [joinCode, setJoinCode] = useState<string | null>(null);
  // 빠른 추가 (잠금화면 위젯 · 단축어 · 액션 버튼): imbiseo://add  또는  imbiseo://add?text=주간보고
  const [redoing, setRedoing] = useState(false);
  const [focusAdd, setFocusAdd] = useState(0);
  const [addText, setAddText] = useState<string | undefined>(undefined);
  useEffect(() => {
    const read = (url: string | null) => {
      if (!url) return;
      const { queryParams, path, hostname } = Linking.parse(url);
      if (path === 'add' || hostname === 'add' || queryParams?.add !== undefined) {
        const tx = queryParams?.text;
        setAddText(typeof tx === 'string' && tx ? tx : undefined);
        setTab('today');
        setFocusAdd(Date.now());
        if (Platform.OS === 'web' && typeof window !== 'undefined') window.history.replaceState(null, '', window.location.pathname);
        return;
      }
      const c = queryParams?.join ?? ((path === 'join' || hostname === 'join') ? queryParams?.code : undefined);
      if (typeof c === 'string' && c) {
        setJoinCode(c.toUpperCase());
        setTab('team');
        if (Platform.OS === 'web' && typeof window !== 'undefined') window.history.replaceState(null, '', window.location.pathname);
      }
    };
    Linking.getInitialURL().then(read);
    const sub = Linking.addEventListener('url', (e) => read(e.url));
    return () => sub.remove();
  }, []);
  const [accountOpen, setAccountOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('today');
  // 웹에서 화면이 넓으면(노트북·데스크탑) 왼쪽 메뉴 + 넓은 레이아웃
  const { width: winW } = useWindowDimensions();
  const desktop = Platform.OS === 'web' && winW >= 1024;
  const [aiPrompt, setAiPrompt] = useState<string | null>(null);
  const openAssistant = (prompt: string | null = null) => {
    setAiPrompt(prompt);
    setTab('assistant');
  };
  const now = useNow();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [placesOpen, setPlacesOpen] = useState(false);
  const [callSeed, setCallSeed] = useState<CallSeed | null>(null);
  const [callsOpen, setCallsOpen] = useState(false);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [routinesOpen, setRoutinesOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [sortText, setSortText] = useState<string | null>(null);
  const [callFocus, setCallFocus] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  // 처음 열면 설정 없이 바로 쓰게: 기본 그룹만 두고 시작 (더보기 › 처음 설정 다시 하기로 언제든 설정)
  useEffect(() => {
    if (ready && !settings.onboarded && !redoing) store.applySetup([], [], {});
  }, [ready, settings.onboarded, redoing]); // eslint-disable-line react-hooks/exhaustive-deps
  const showToast = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 2800);
  };
  const ensureGroups = (names: string[]) => {
    const out: Record<string, string> = {};
    const fresh: Group[] = [];
    for (const name of names) {
      const have = [...groups, ...fresh].find((g) => g.name === name && !g.spaceId);
      if (have) out[name] = have.id;
      else {
        const g: Group = { id: uid(), name, color: COLORS[(groups.length + fresh.length) % COLORS.length], sort: groups.length + fresh.length, updatedAt: Date.now() };
        fresh.push(g);
        out[name] = g.id;
      }
    }
    if (fresh.length) store.setGroups((gs) => [...gs, ...fresh]);
    return out;
  };
  // TCS 보고 마감을 알아서 할 일로: 내가 아직 안 쓴 오늘 데일리보고서를 마감 시각에 맞춰 한 번만 넣음 (지웠으면 다시 안 만듦)
  useEffect(() => {
    if (!ready || !userId) return;
    let live = true;
    (async () => {
      try {
        const r = await tcsStatus();
        if (!live || !r.linked || !r.status) return;
        const st = r.status;
        const raw = await AsyncStorage.getItem('imk-tcs-auto').catch(() => null);
        const made: string[] = raw ? JSON.parse(raw) : [];
        const fresh = st.daily.filter((d) => d.missing.some((m) => m.id === st.me.id) && !made.includes(`${d.id}:${st.date}`));
        if (!fresh.length) return;
        const gid = ensureGroups(['TCS 보고'])['TCS 보고'];
        for (const d of fresh) {
          const t = new Date(d.due);
          store.saveDraft({
            title: `${d.name} 쓰기`,
            groupId: gid,
            repeat: 'once',
            date: st.date,
            time: `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`,
            strength: 'strong',
            early: [60],
          });
          made.push(`${d.id}:${st.date}`);
        }
        await AsyncStorage.setItem('imk-tcs-auto', JSON.stringify(made.slice(-60))).catch(() => {});
      } catch {
        // 연결 안 됨 / 로그인 전: 조용히 넘어감
      }
    })();
    return () => { live = false; };
  }, [ready, userId]); // eslint-disable-line react-hooks/exhaustive-deps
  /** 말하듯 적으면 확인 없이 바로 일정·그룹까지 세팅. 로그인 전이거나 실패하면 정리 화면으로 */
  const autoSort = async (text: string) => {
    if (!userId) return setSortText(text);
    showToast('✨ 정리하는 중…');
    try {
      const items = await aiSort(text, groups, tasks);
      if (!items.length) return setSortText(text);
      const ids = ensureGroups([...new Set(items.filter((x) => !x.group && x.newGroup).map((x) => x.newGroup!))]);
      const names: string[] = [];
      for (const x of items) {
        const gid = x.group ? groups.find((g) => g.name === x.group)?.id : x.newGroup ? ids[x.newGroup] : undefined;
        store.saveDraft(toDraft(x, gid ?? groups[0]?.id ?? ''));
        names.push(`${x.title}${x.date ? ` (${x.date.slice(5).replace('-', '/')}${x.time ? ' ' + x.time : ''})` : ''}`);
      }
      haptic();
      showToast(`✨ ${items.length}개 세팅했어요 · ${names.slice(0, 2).join(', ')}${items.length > 2 ? ' 외' : ''}`);
    } catch {
      setSortText(text);
    }
  };
  const [permission, setPermission] = useState(true);
  const [undo, setUndo] = useState<{ id: string; key: string; title: string } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 알림 준비
  const [notifReady, setNotifReady] = useState(false);
  useEffect(() => {
    setupNotifications().then((ok) => {
      setPermission(ok || !ENABLED);
      setNotifReady(true);
    });
  }, []);

  // 로그인하면 이 폰을 서버 알림 대상으로 등록
  useEffect(() => {
    if (!userId || !notifReady) return;
    registerDevice().then(() => {
      const l = latest.current;
      if (l.ready) scheduleAll(l.tasks, l.groups, l.settings, l.planSlots);
    });
  }, [userId, notifReady]);

  // 로그인 상태면 앱을 열 때와 1분마다 동기화
  useEffect(() => {
    if (!userId) return;
    store.sync();
    const t = setInterval(() => AppState.currentState === 'active' && store.sync(), 60_000);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && store.sync());
    return () => {
      clearInterval(t);
      sub.remove();
    };
  }, [userId, store.sync]); // eslint-disable-line react-hooks/exhaustive-deps

  // 데이터가 바뀌거나 앱이 다시 열릴 때마다 알림 재예약
  const planSlots = store.dayPlan?.slots.filter((x) => !x.fixed) ?? [];
  const latest = useRef({ tasks, groups, ready, settings, planSlots });
  latest.current = { tasks, groups, ready, settings, planSlots };
  useEffect(() => {
    if (ready) scheduleAll(tasks, groups, settings, planSlots);
  }, [tasks, groups, ready, settings, store.dayPlan]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      const l = latest.current;
      if (st === 'active' && l.ready) scheduleAll(l.tasks, l.groups, l.settings, l.planSlots);
    });
    return () => sub.remove();
  }, []);

  // 알림 버튼(완료 / 1시간 뒤) 처리
  const pending = useRef<Notifications.NotificationResponse[]>([]);
  const handled = useRef(new Set<string>());
  const [respTick, setRespTick] = useState(0);
  useEffect(() => {
    if (!ENABLED) return;
    const push = (r: Notifications.NotificationResponse | null) => {
      if (!r) return;
      const id = r.notification.request.identifier + r.actionIdentifier + r.notification.date;
      if (handled.current.has(id)) return;
      handled.current.add(id);
      pending.current.push(r);
      setRespTick((x) => x + 1);
    };
    Notifications.getLastNotificationResponseAsync().then(push);
    const sub = Notifications.addNotificationResponseReceivedListener(push);
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!ready) return;
    const list = pending.current.splice(0);
    for (const r of list) {
      const data = r.notification.request.content.data as { taskId?: string; occKey?: string; open?: string; prompt?: string };
      if (data?.open === 'assistant' && r.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
        openAssistant(data.prompt ?? null);
        continue;
      }
      if (data?.open === 'calls' && r.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
        setCallFocus((data as { callId?: string }).callId ?? null);
        setCallsOpen(true);
        continue;
      }
      if (data?.open === 'tcs' && r.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
        setTab('tcs');
        continue;
      }
      if (data?.open === 'team' && r.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
        store.sync();
        setTab('team');
        continue;
      }
      if (!data?.taskId) continue;
      if (r.actionIdentifier === ACTION_DONE) {
        store.complete(data.taskId, data.occKey);
        tellDone(data.taskId);
        dismissDelivered(data.taskId);
      } else if (r.actionIdentifier === ACTION_SNOOZE) {
        store.snooze(data.taskId, data.occKey);
        dismissDelivered(data.taskId);
      }
    }
  }, [respTick, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const items: Item[] = useMemo(
    () =>
      tasks
        .map((task) => ({ task, ...(bucketOf(task, now) ?? { bucket: null as unknown as Bucket, occ: null }) }))
        .filter((x) => x.bucket),
    [tasks, now],
  );

  const overdueCount = items.filter((x) => x.bucket === 'overdue').length;

  // 오늘 캘린더 일정 (켜 둔 경우)
  const dayStart = startOfDay(now);
  const todayEvents = useCalendarEvents(settings.showCalendar, dayStart, dayStart + DAY);
  const enableCalendar = async () => {
    if (await calendarAllowed(true)) store.updateSettings({ showCalendar: true });
  };

  // 장소 알림: 할 일이 걸린 장소만 지켜봄
  useEffect(() => {
    if (ready) syncGeofences(settings.places, tasks, userId);
  }, [ready, settings.places, tasks, userId]);

  // 홈 화면 위젯
  useEffect(() => {
    if (ready) updateWidget(tasks, groups, now);
  }, [ready, tasks, groups, now]);

  const nudges = useMemo(
    () => [
      ...teamNudges(allTasks, groups, userId, names, now, store.dismissed),
      ...computeNudges(tasks, groups, settings, now, store.dismissed, !!store.dayPlan),
    ],
    [allTasks, tasks, groups, settings, now, store.dismissed, store.dayPlan, userId, names],
  );
  const onNudge = (n: Nudge, a: NudgeAction) => {
    switch (a.kind) {
      case 'complete':
        store.complete(a.taskId);
        tellDone(a.taskId);
        store.dismiss(n.id);
        dismissDelivered(a.taskId);
        haptic();
        break;
      case 'tomorrow':
        store.moveToTomorrow(a.taskIds);
        store.dismiss(n.id);
        break;
      case 'lead':
        store.updateTask(a.taskId, (t) => ({ ...t, leadDays: 1 }));
        store.dismiss(n.id);
        break;
      case 'plan':
        setPlanOpen(true);
        break;
      case 'review':
        setReviewOpen(true);
        store.dismiss(n.id);
        break;
      case 'call': {
        const t = allTasks.find((x) => x.id === a.taskId);
        if (t)
          setCallSeed({
            taskId: t.id,
            spaceId: t.spaceId,
            goal: t.title,
            memberId: t.assignee,
            questions: [`'${t.title}' 지금 어디까지 진행됐나요?`, '언제쯤 끝낼 수 있을까요?', '도움이 필요한 부분이 있나요?'],
          });
        break;
      }
      case 'remind':
        tell('remind', allTasks.find((t) => t.id === a.taskId));
        store.dismiss(n.id);
        break;
      case 'dismiss':
        store.dismiss(n.id);
        break;
    }
  };
  const next = store.dayPlan?.slots.find((x) => !x.fixed && x.at + x.minutes * 60_000 > now && items.some((i) => i.task.id === x.taskId && i.bucket !== 'done'));
  const nextPlan = next
    ? { time: `${String(new Date(next.at).getHours()).padStart(2, '0')}:${String(new Date(next.at).getMinutes()).padStart(2, '0')}`, title: tasks.find((t) => t.id === next.taskId)?.title ?? '' }
    : null;

  const toggle = useCallback(
    (it: Item) => {
      if (it.bucket === 'done') {
        store.uncomplete(it.task.id, it.occ?.key);
        return;
      }
      const key = it.occ?.key ?? completeKey(it.task, Date.now());
      store.complete(it.task.id, key);
      tellDone(it.task.id);
      haptic();
      dismissDelivered(it.task.id);
      setUndo({ id: it.task.id, key, title: it.task.title });
      if (undoTimer.current) clearTimeout(undoTimer.current);
      undoTimer.current = setTimeout(() => setUndo(null), 4000);
    },
    [store],
  );

  const callSheet = (
    <CallSheet
      seed={callSeed}
      loggedIn={!!userId}
      me={userId}
      members={store.members}
      onClose={() => setCallSeed(null)}
      onStarted={(to) => {
        setCallSeed(null);
        setToast(`📞 ${to}에게 전화 거는 중이에요. 끝나면 결과를 알려드려요`);
        setTimeout(() => setToast(null), 3500);
      }}
    />
  );

  const placesSheet = (
    <PlacesSheet
      visible={placesOpen}
      places={settings.places ?? []}
      tasks={allTasks}
      onChange={(places) => store.updateSettings({ places })}
      onClose={() => setPlacesOpen(false)}
    />
  );

  return (
    <LinearGradient colors={C.grad} locations={[0, 0.55, 1]} style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <StatusBar style="dark" />
        {redoing ? (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <OnboardingFlow
              onFinish={(g, t, st) => {
                store.applySetup(g, t, st);
                setRedoing(false);
                setTab('today');
                haptic();
              }}
            />
          </KeyboardAvoidingView>
        ) : (
        <>
        <View style={{ flex: 1, flexDirection: desktop ? 'row' : 'column' }}>
        {desktop && <SideNav tab={tab} onChange={setTab} badge={overdueCount} aiBadge={nudges.length} />}
        <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'center' }}>
        <KeyboardAvoidingView style={desktop ? { flex: 1, maxWidth: 780 } : { flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {tab === 'today' && (
            <TodayScreen
              items={items}
              groups={groups}
              now={now}
              ready={ready}
              permission={permission}
              undo={undo}
              onUndo={() => {
                if (undo) store.uncomplete(undo.id, undo.key);
                setUndo(null);
              }}
              onToggle={toggle}
              onOpen={(task: Task) => setEditing({ ...task })}
              onSub={(it, sid) => {
                store.toggleSub(it.task.id, it.occ?.key ?? 'any', sid);
                haptic();
              }}
              focusAdd={focusAdd}
              addText={addText}
              onExample={(tx) => { setAddText(tx); setFocusAdd((n) => n + 1); }}
              onTcs={() => setTab('tcs')}
              onSort={(text) => autoSort(text)}
              onAdd={(draft) => {
                const id = store.saveDraft(draft);
                const spaceId = groups.find((g) => g.id === draft.groupId)?.spaceId;
                if (spaceId && draft.assignee && draft.assignee !== userId) tell('assigned', { spaceId, id });
                haptic();
              }}
              onMore={(draft) => setEditing(draft)}
              onAi={(text) => openAssistant(text)}
              onAssistant={() => openAssistant()}
              defaultStrong={settings.defaultStrength === 'strong'}
              onPlan={() => setPlanOpen(true)}
              nextPlan={nextPlan}
              names={names}
              members={store.members}
              me={userId}
              events={todayEvents}
              onCalendar={() => setTab('calendar')}
            />
          )}
          {tab === 'calendar' && (
            <CalendarScreen tasks={tasks} groups={groups} now={now} onOpen={(task) => setEditing({ ...task })} showCalendar={settings.showCalendar} onEnableCalendar={enableCalendar} />
          )}
          {tab === 'assistant' && (
            <AssistantSheet
              inline
              visible
              session={session}
              tasks={tasks}
              groups={groups}
              store={store}
              initialPrompt={aiPrompt}
              nudges={nudges}
              autoApply={settings.autoApply !== false}
              memory={settings.aiMemory !== false}
              onNudgeAction={onNudge}
              onClose={() => setTab('today')}
              onLogin={() => setAccountOpen(true)}
              onCall={!CALLS_ENABLED ? undefined : (a, t) =>
                setCallSeed({
                  taskId: t?.id,
                  spaceId: t?.spaceId,
                  goal: a.goal ?? t?.title ?? '',
                  questions: a.questions?.length ? a.questions : undefined,
                  memberId: t?.spaceId && t.assignee && t.assignee !== userId && !a.phone ? t.assignee : undefined,
                  name: a.name,
                  phone: a.phone,
                })
              }
            />
          )}
          {tab === 'tcs' && (
            <TcsSheet inline visible me={userId} onClose={() => setTab('today')} onLogin={() => setAccountOpen(true)} />
          )}
          {tab === 'team' && (
            <TeamScreen
              loggedIn={!!userId}
              me={userId}
              displayName={settings.displayName}
              groups={groups}
              tasks={allTasks}
              members={store.members}
              names={names}
              now={now}
              initialCode={userId ? joinCode : null}
              onCodeUsed={() => setJoinCode(null)}
              onLogin={() => setAccountOpen(true)}
              onOpenTask={(t) => setEditing({ ...t })}
              onToggle={(t) => {
                store.complete(t.id);
                tellDone(t.id);
                haptic();
              }}
              setDisplayName={store.setDisplayName}
              shareGroup={store.shareGroup}
              createSharedList={store.createSharedList}
              joinByCode={store.joinByCode}
              leaveSpace={store.leaveSpace}
              createInvite={store.createInvite}
              removeMember={store.removeMember}
            />
          )}
          {tab === 'more' && (
            <MoreScreen
              session={session}
              syncing={store.syncing}
              groups={groups}
              tasks={tasks}
              onAccount={() => setAccountOpen(true)}
              onGroups={() => setGroupsOpen(true)}
              settings={settings}
              onRedoSetup={() => setRedoing(true)}
              onSettings={() => setSettingsOpen(true)}
              onReview={() => setReviewOpen(true)}
              onPlaces={() => setPlacesOpen(true)}
              onCalls={CALLS_ENABLED ? () => setCallsOpen(true) : undefined}
              onMatrix={() => setMatrixOpen(true)}
              onRoutines={() => setRoutinesOpen(true)}
              onMemory={() => setMemoryOpen(true)}
              onQuickGuide={() => setGuideOpen(true)}
            />
          )}
        </KeyboardAvoidingView>
        {desktop && tab === 'today' && (
          <View style={{ flex: 1, maxWidth: 520, borderLeftWidth: 1, borderLeftColor: 'rgba(23,23,26,0.08)' }}>
            <CalendarScreen tasks={tasks} groups={groups} now={now} onOpen={(task) => setEditing({ ...task })} showCalendar={settings.showCalendar} onEnableCalendar={enableCalendar} />
          </View>
        )}
        </View>
        </View>
        {!desktop && <TabBar tab={tab} onChange={setTab} badge={overdueCount} aiBadge={nudges.length} />}
        </>
        )}
      </SafeAreaView>

      <EditSheet
        draft={editing}
        groups={groups}
        now={now}
        onClose={() => setEditing(null)}
        members={store.members}
        me={userId}
        places={settings.places ?? []}
        onManagePlaces={() => setPlacesOpen(true)}
        onCall={!CALLS_ENABLED ? undefined : (d) => setCallSeed({ taskId: d.id, spaceId: groups.find((g) => g.id === d.groupId)?.spaceId, goal: d.title, memberId: d.assignee && d.assignee !== userId ? d.assignee : undefined })}
        onSave={(draft) => {
          const before = allTasks.find((t) => t.id === draft.id);
          const id = store.saveDraft(draft);
          const spaceId = groups.find((g) => g.id === draft.groupId)?.spaceId;
          if (spaceId && draft.assignee && draft.assignee !== userId && draft.assignee !== before?.assignee) tell('assigned', { spaceId, id });
          setEditing(null);
        }}
        onDelete={(id) => {
          store.deleteTask(id);
          dismissDelivered(id);
          setEditing(null);
        }}
      >
        {placesSheet}
        {callSheet}
      </EditSheet>
      <AccountSheet
        visible={accountOpen}
        session={session}
        syncing={store.syncing}
        syncError={store.syncError}
        onSync={store.sync}
        onClose={() => setAccountOpen(false)}
        onDeleted={() => store.resetLocal()}
      />
      <PlanSheet
        visible={planOpen}
        tasks={tasks}
        groups={groups}
        settings={settings}
        current={store.dayPlan}
        onConfirm={(p) => {
          store.setDayPlan(p);
          setPlanOpen(false);
          haptic();
        }}
        onClear={() => store.setDayPlan(null)}
        events={todayEvents}
        onClose={() => setPlanOpen(false)}
      />
      <ReviewSheet
        visible={reviewOpen}
        tasks={tasks}
        groups={groups}
        onDraftReport={(prompt) => {
          setReviewOpen(false);
          openAssistant(prompt);
        }}
        onClose={() => setReviewOpen(false)}
      />
      <SettingsSheet
        visible={settingsOpen}
        settings={settings}
        onChange={store.updateSettings}
        onClose={() => setSettingsOpen(false)}
        onPlaces={() => {
          setSettingsOpen(false);
          setTimeout(() => setPlacesOpen(true), 350);
        }}
      />
      {!editing && placesSheet}
      {!editing && callSheet}
      <CallsSheet
        visible={callsOpen}
        me={userId}
        focusId={callFocus}
        onClose={() => {
          setCallsOpen(false);
          setCallFocus(null);
        }}
        onLogin={() => {
          setCallsOpen(false);
          setTimeout(() => setAccountOpen(true), 350);
        }}
        onNewCall={() => {
          setCallsOpen(false);
          setTimeout(() => setCallSeed({ goal: '' }), 350);
        }}
      />
      <QuickGuideSheet visible={guideOpen} onClose={() => setGuideOpen(false)} />
      <SortSheet
        visible={sortText !== null}
        initialText={sortText ?? ''}
        groups={groups}
        tasks={tasks}
        loggedIn={!!userId}
        onClose={() => setSortText(null)}
        onLogin={() => {
          setSortText(null);
          setTimeout(() => setAccountOpen(true), 350);
        }}
        onAddMany={(drafts) => {
          for (const d of drafts) store.saveDraft(d);
          haptic();
          showToast(`✨ ${drafts.length}개 추가했어요`);
        }}
        onMove={(moves) => {
          for (const m of moves) store.updateTask(m.id, (t) => ({ ...t, groupId: m.groupId, updatedAt: Date.now() }));
          showToast(`그룹 ${moves.length}개 정리했어요`);
        }}
        onEnsureGroups={ensureGroups}
      />
      <RoutinesSheet
        visible={routinesOpen}
        loggedIn={!!userId}
        onClose={() => setRoutinesOpen(false)}
        onLogin={() => {
          setRoutinesOpen(false);
          setTimeout(() => setAccountOpen(true), 350);
        }}
      />
      <MemorySheet
        visible={memoryOpen}
        loggedIn={!!userId}
        enabled={settings.aiMemory !== false}
        onToggle={(on) => store.updateSettings({ aiMemory: on })}
        onClose={() => setMemoryOpen(false)}
        onLogin={() => {
          setMemoryOpen(false);
          setTimeout(() => setAccountOpen(true), 350);
        }}
      />
      <MatrixSheet
        visible={matrixOpen}
        tasks={tasks}
        groups={groups}
        now={now}
        about={settings.about}
        loggedIn={!!userId}
        onClose={() => setMatrixOpen(false)}
        onLogin={() => {
          setMatrixOpen(false);
          setTimeout(() => setAccountOpen(true), 350);
        }}
        onOpen={(task) => {
          setMatrixOpen(false);
          setTimeout(() => setEditing({ ...task }), 350);
        }}
        onSetQuad={(id, q: Quad | null) =>
          store.updateTask(id, (t) => ({
            ...t,
            quadFix: q ?? undefined,
            imp: q ? importantOf(q) : t.imp,
            updatedAt: Date.now(),
          }))
        }
        onMarks={(marks) => {
          for (const m of marks) store.updateTask(m.id, (t) => ({ ...t, imp: m.important, updatedAt: Date.now() }));
          if (marks.length) showToast(`중요도 ${marks.length}개 분류했어요`);
        }}
      />
      {toast && (
        <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, bottom: 100, backgroundColor: C.ink, borderRadius: 14, padding: 14 }}>
          <Text style={{ color: '#fff', fontSize: 14, textAlign: 'center' }}>{toast}</Text>
        </View>
      )}
      <GroupsSheet
        visible={groupsOpen}
        groups={groups}
        tasks={tasks}
        setGroups={store.setGroups}
        removeGroup={store.removeGroup}
        onClose={() => setGroupsOpen(false)}
      />
    </LinearGradient>
  );
}


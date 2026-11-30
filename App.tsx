import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, SectionList, StyleSheet, Text, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import * as Haptics from 'expo-haptics';

import { useStore } from './src/store';
import { Draft, Task } from './src/types';
import { Bucket, bucketOf, completeKey, Occ } from './src/logic';
import { WD } from './src/dates';
import { ACTION_DONE, ACTION_SNOOZE, ENABLED, registerDevice, scheduleAll, setupNotifications } from './src/notify';
import { useSession } from './src/auth';
import { AccountSheet } from './src/ui/AccountSheet';
import { AssistantSheet } from './src/ui/AssistantSheet';
import { TaskRow } from './src/ui/TaskRow';
import { QuickAdd } from './src/ui/QuickAdd';
import { EditSheet } from './src/ui/EditSheet';
import { GroupsSheet } from './src/ui/GroupsSheet';
import { Chip } from './src/ui/Chip';
import { C } from './src/ui/theme';

const SECTIONS: { key: Bucket; title: string }[] = [
  { key: 'overdue', title: '🔴 밀린 일' },
  { key: 'today', title: '📌 오늘' },
  { key: 'week', title: '🗓 이번 주' },
  { key: 'later', title: '📆 나중에' },
  { key: 'anytime', title: '📝 언제든' },
  { key: 'done', title: '✅ 완료' },
];

type Item = { task: Task; occ: Occ | null; bucket: Bucket };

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
  const { tasks, groups, ready } = store;
  const [accountOpen, setAccountOpen] = useState(false);
  const [assistant, setAssistant] = useState<{ open: boolean; prompt: string | null }>({ open: false, prompt: null });
  const openAssistant = (prompt: string | null = null) => setAssistant({ open: true, prompt });
  const now = useNow();
  const [filter, setFilter] = useState<string>('all');
  const [editing, setEditing] = useState<Draft | null>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [showDone, setShowDone] = useState(false);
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
      if (l.ready) scheduleAll(l.tasks, l.groups);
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
  const latest = useRef({ tasks, groups, ready });
  latest.current = { tasks, groups, ready };
  useEffect(() => {
    if (ready) scheduleAll(tasks, groups);
  }, [tasks, groups, ready]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      const l = latest.current;
      if (st === 'active' && l.ready) scheduleAll(l.tasks, l.groups);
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
      if (!data?.taskId) continue;
      if (r.actionIdentifier === ACTION_DONE) {
        store.complete(data.taskId, data.occKey);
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

  const visible = filter === 'all' ? items : items.filter((x) => x.task.groupId === filter);

  const sections = SECTIONS.map((sec) => {
    const data = visible
      .filter((x) => x.bucket === sec.key)
      .sort((a, b) => (a.occ?.dueAt ?? Infinity) - (b.occ?.dueAt ?? Infinity) || a.task.createdAt - b.task.createdAt);
    return { ...sec, count: data.length, data: sec.key === 'done' && !showDone ? [] : data };
  }).filter((s) => s.count > 0);

  const overdueCount = items.filter((x) => x.bucket === 'overdue').length;
  const todayCount = items.filter((x) => x.bucket === 'today').length;

  const toggle = useCallback(
    (it: Item) => {
      if (it.bucket === 'done') {
        store.uncomplete(it.task.id, it.occ?.key);
        return;
      }
      const key = it.occ?.key ?? completeKey(it.task, Date.now());
      store.complete(it.task.id, key);
      haptic();
      dismissDelivered(it.task.id);
      setUndo({ id: it.task.id, key, title: it.task.title });
      if (undoTimer.current) clearTimeout(undoTimer.current);
      undoTimer.current = setTimeout(() => setUndo(null), 4000);
    },
    [store],
  );

  const defaultGroupId = filter !== 'all' ? filter : groups[0]?.id;
  const d = new Date(now);

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.header}>
          <View style={{ flex: 1 }}>
            <Text style={s.date}>{`${d.getMonth() + 1}월 ${d.getDate()}일 ${WD[d.getDay()]}요일`}</Text>
            <Text style={s.h1}>
              {overdueCount > 0 ? `밀린 일 ${overdueCount}개 · 오늘 ${todayCount}개` : todayCount > 0 ? `오늘 할 일 ${todayCount}개` : '오늘 할 일 끝! 🎉'}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Pressable onPress={() => openAssistant()} style={[s.gear, { backgroundColor: C.accent }]} hitSlop={6}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: '#fff' }}>✨ 비서</Text>
            </Pressable>
            <Pressable onPress={() => setGroupsOpen(true)} style={s.gear} hitSlop={6}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: C.accent }}>그룹</Text>
            </Pressable>
            <Pressable onPress={() => setAccountOpen(true)} style={s.gear} hitSlop={6}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: userId ? C.text : C.accent }}>{userId ? (store.syncing ? '⟳' : '☁︎') : '로그인'}</Text>
            </Pressable>
          </View>
        </View>

        {!permission && (
          <Pressable onPress={() => Linking.openSettings()} style={s.permission}>
            <Text style={{ color: '#fff', fontWeight: '600' }}>⚠️ 알림이 꺼져 있어요. 눌러서 설정에서 켜주세요</Text>
          </Pressable>
        )}

        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4 }}>
            <Chip small label={`전체 ${items.filter((x) => x.bucket !== 'done').length}`} active={filter === 'all'} color={C.text} onPress={() => setFilter('all')} />
            {groups.map((g) => {
              const n = items.filter((x) => x.task.groupId === g.id && x.bucket !== 'done').length;
              return <Chip key={g.id} small label={`${g.name} ${n}`} active={filter === g.id} color={g.color} onPress={() => setFilter(g.id)} />;
            })}
          </ScrollView>
        </View>

        <SectionList
          style={{ flex: 1 }}
          sections={sections}
          keyExtractor={(x) => x.task.id}
          keyboardShouldPersistTaps="handled"
          stickySectionHeadersEnabled={false}
          contentContainerStyle={{ paddingBottom: 24 }}
          renderSectionHeader={({ section }) =>
            section.key === 'done' ? (
              <Pressable onPress={() => setShowDone(!showDone)}>
                <Text style={s.section}>
                  {section.title} {section.count} {showDone ? '▾' : '▸'}
                </Text>
              </Pressable>
            ) : (
              <Text style={[s.section, section.key === 'overdue' && { color: C.danger }]}>
                {section.title} {section.count}
              </Text>
            )
          }
          renderItem={({ item }) => (
            <TaskRow
              task={item.task}
              occ={item.occ}
              bucket={item.bucket}
              group={groups.find((g) => g.id === item.task.groupId)}
              now={now}
              onToggle={() => toggle(item)}
              onOpen={() => setEditing({ ...item.task })}
            />
          )}
          ListEmptyComponent={
            ready ? (
              <View style={s.empty}>
                <Text style={{ fontSize: 40 }}>📝</Text>
                <Text style={s.emptyText}>아래 칸에 할 일을 적어보세요{'\n'}예) “매주 금요일 주간보고!”</Text>
              </View>
            ) : undefined
          }
        />

        {undo && (
          <View style={s.toast}>
            <Text style={s.toastText} numberOfLines={1}>✓ {undo.title}</Text>
            <Pressable
              onPress={() => {
                store.uncomplete(undo.id, undo.key);
                setUndo(null);
              }}
              hitSlop={10}
            >
              <Text style={s.toastBtn}>되돌리기</Text>
            </Pressable>
          </View>
        )}

        <SafeAreaView edges={['bottom']} style={{ backgroundColor: C.card }}>
          <QuickAdd
            groups={groups}
            defaultGroupId={defaultGroupId}
            now={now}
            onAdd={(draft) => {
              store.saveDraft(draft);
              haptic();
            }}
            onMore={(draft) => setEditing(draft)}
            onAi={(text) => openAssistant(text)}
          />
        </SafeAreaView>
      </KeyboardAvoidingView>

      <EditSheet
        draft={editing}
        groups={groups}
        now={now}
        onClose={() => setEditing(null)}
        onSave={(draft) => {
          store.saveDraft(draft);
          setEditing(null);
        }}
        onDelete={(id) => {
          store.deleteTask(id);
          dismissDelivered(id);
          setEditing(null);
        }}
      />
      <AccountSheet
        visible={accountOpen}
        session={session}
        syncing={store.syncing}
        syncError={store.syncError}
        onSync={store.sync}
        onClose={() => setAccountOpen(false)}
      />
      <AssistantSheet
        visible={assistant.open}
        session={session}
        tasks={tasks}
        groups={groups}
        store={store}
        initialPrompt={assistant.prompt}
        onClose={() => setAssistant({ open: false, prompt: null })}
        onLogin={() => {
          setAssistant({ open: false, prompt: null });
          setTimeout(() => setAccountOpen(true), 400);
        }}
      />
      <GroupsSheet
        visible={groupsOpen}
        groups={groups}
        tasks={tasks}
        setGroups={store.setGroups}
        removeGroup={store.removeGroup}
        onClose={() => setGroupsOpen(false)}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10 },
  date: { fontSize: 14, color: C.sub, fontWeight: '600' },
  h1: { fontSize: 22, fontWeight: '800', color: C.text, marginTop: 2 },
  gear: { backgroundColor: C.card, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 16 },
  permission: { backgroundColor: C.danger, marginHorizontal: 16, padding: 12, borderRadius: 12, marginBottom: 8 },
  section: { fontSize: 14, fontWeight: '700', color: C.sub, marginHorizontal: 20, marginTop: 18, marginBottom: 8 },
  empty: { alignItems: 'center', marginTop: 80, gap: 12 },
  emptyText: { textAlign: 'center', color: C.sub, fontSize: 15, lineHeight: 22 },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 120, backgroundColor: '#1C1C1E', borderRadius: 14, paddingHorizontal: 16, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', gap: 12 },
  toastText: { color: '#fff', flex: 1, fontSize: 15 },
  toastBtn: { color: '#7FB0FF', fontWeight: '700', fontSize: 15 },
});

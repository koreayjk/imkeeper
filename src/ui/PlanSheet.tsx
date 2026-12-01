import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Group, Settings, Task } from '../types';
import { buildPlan, DayPlan } from '../planner';
import { bucketOf } from '../logic';
import { C } from './theme';
import type { CalEvent } from '../calendar';

interface Props {
  visible: boolean;
  tasks: Task[];
  groups: Group[];
  settings: Settings;
  current: DayPlan | null;
  onConfirm: (p: DayPlan) => void;
  onClear: () => void;
  onClose: () => void;
  /** 오늘 캘린더 일정: 비워 두고 함께 보여줌 */
  events?: CalEvent[];
}

const hm = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export function PlanSheet({ visible, tasks, groups, settings, current, onConfirm, onClear, onClose, events = [] }: Props) {
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const timed = events.filter((e) => !e.allDay && e.end > Date.now());
  const build = () => buildPlan(tasks, settings, Date.now(), timed);
  useEffect(() => {
    if (visible) setPlan(current ?? build());
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const find = (id: string) => tasks.find((t) => t.id === id);
  const now = Date.now();
  const free = plan
    ? Math.max(0, Math.round(((settings.quietStart === 0 ? 24 : settings.quietStart) * 60 - new Date(now).getHours() * 60 - new Date(now).getMinutes() - plan.slots.filter((s) => s.at > now).reduce((a, s) => a + s.minutes, 0)) / 30) * 30)
    : 0;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={s.wrap}>
        <View style={s.header}>
          <Pressable onPress={onClose} hitSlop={10}><Text style={s.link}>닫기</Text></Pressable>
          <Text style={s.hTitle}>오늘 계획</Text>
          <View style={{ width: 40 }} />
        </View>
        {plan && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: 30 }}>
            <View style={s.summary}>
              <Text style={s.summaryText}>
                {current ? '확정한 계획이에요. 블록이 시작할 때 알려드려요.' : `밀린 일과 강한 알림을 먼저, 시간이 정해진 일${timed.length ? '과 캘린더 일정' : ''}은 그대로 두고 빈 시간에 넣었어요.`}
              </Text>
              <Text style={s.summarySub}>할 일 {plan.slots.length}개 · 남는 시간 약 {Math.floor(free / 60)}시간 {free % 60 ? `${free % 60}분` : ''}</Text>
            </View>
            {plan.slots.length === 0 && <Text style={s.empty}>오늘 남은 일이 없어요</Text>}
            {[...plan.slots.map((sl) => ({ at: sl.at, sl, ev: null as CalEvent | null })), ...timed.map((ev) => ({ at: ev.start, sl: null, ev }))]
              .sort((a, b) => a.at - b.at)
              .map(({ sl, ev }) => {
              if (ev) {
                return (
                  <View key={'ev' + ev.id + ev.start} style={s.row}>
                    <Text style={s.time}>{hm(ev.start)}</Text>
                    <View style={[s.block, s.event, { borderLeftColor: ev.color ?? C.sub }]}>
                      <Text style={s.bTitle}>📅 {ev.title}</Text>
                      <Text style={s.bSub}>캘린더 · {hm(ev.start)}~{hm(ev.end)}</Text>
                    </View>
                  </View>
                );
              }
              if (!sl) return null;
              const t = find(sl.taskId);
              if (!t) return null;
              const g = groups.find((x) => x.id === t.groupId);
              const b = bucketOf(t, now);
              const late = b?.bucket === 'overdue';
              const done = b?.bucket === 'done';
              const focus = !sl.fixed && sl === plan.slots.find((x) => !x.fixed);
              return (
                <View key={sl.taskId} style={s.row}>
                  <Text style={s.time}>{hm(sl.at)}</Text>
                  <View style={[s.block, { minHeight: sl.minutes >= 60 ? 60 : 46 }, focus && s.blockFocus, late && !focus && { backgroundColor: C.warnBg }, done && { opacity: 0.5 }]}>
                    <Text style={[s.bTitle, focus && { color: '#fff' }, done && { textDecorationLine: 'line-through' }]}>{t.title}</Text>
                    <Text style={[s.bSub, focus && { color: '#C9C6C1' }]}>
                      {g?.name}{sl.fixed ? ' · 정해진 시간' : ''}{late ? ' · 밀림' : ''} · {sl.minutes}분{focus ? ' · 가장 먼저' : ''}
                    </Text>
                  </View>
                </View>
              );
              })}
            {plan.overflow.length > 0 && (
              <Text style={s.overflow}>오늘 안에 못 넣은 일 {plan.overflow.length}개: {plan.overflow.map((id) => find(id)?.title).filter(Boolean).join(', ')}</Text>
            )}
          </ScrollView>
        )}
        <View style={s.footer}>
          {current ? (
            <>
              <Pressable onPress={() => { onClear(); setPlan(build()); }} style={[s.btn, s.btnLight]}><Text style={s.btnText}>계획 지우기</Text></Pressable>
              <Pressable onPress={() => { const p = build(); setPlan(p); onConfirm(p); }} style={[s.btn, s.btnDark]}><Text style={[s.btnText, { color: '#fff' }]}>지금 기준으로 새로 짜기</Text></Pressable>
            </>
          ) : (
            <>
              <Pressable onPress={() => setPlan(build())} style={[s.btn, s.btnLight]}><Text style={s.btnText}>새로 짜기</Text></Pressable>
              <Pressable onPress={() => plan && onConfirm(plan)} style={[s.btn, s.btnDark, { flex: 2 }]}><Text style={[s.btnText, { color: '#fff' }]}>이대로 확정</Text></Pressable>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, backgroundColor: C.cardSolid },
  hTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  link: { fontSize: 16, color: C.accent },
  summary: { backgroundColor: C.cardSolid, borderRadius: 18, padding: 14, gap: 4, marginBottom: 4 },
  summaryText: { fontSize: 14, color: C.text, lineHeight: 20 },
  summarySub: { fontSize: 12.5, color: C.sub2 },
  empty: { textAlign: 'center', color: C.sub2, marginTop: 30 },
  row: { flexDirection: 'row', gap: 10 },
  time: { width: 44, fontSize: 12.5, color: C.sub, paddingTop: 10 },
  block: { flex: 1, backgroundColor: C.cardSolid, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, justifyContent: 'center' },
  event: { backgroundColor: '#F7F5F2', borderLeftWidth: 3 },
  blockFocus: { backgroundColor: C.ink },
  bTitle: { fontSize: 14.5, fontWeight: '500', color: C.text },
  bSub: { fontSize: 12, color: C.sub2, marginTop: 1 },
  overflow: { fontSize: 13, color: C.dangerText, marginTop: 6, lineHeight: 19 },
  footer: { flexDirection: 'row', gap: 10, padding: 16, paddingBottom: 30 },
  btn: { flex: 1, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  btnDark: { backgroundColor: C.ink },
  btnLight: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#E4E1DD' },
  btnText: { fontSize: 14.5, fontWeight: '600', color: C.text },
});

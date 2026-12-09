import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Group, Task } from '../types';
import { occurrencesBetween } from '../logic';
import { addDays, fmtHHMM, startOfDay, WD, weekStart } from '../dates';
import { C } from '../ui/theme';
import { CALENDAR_OK, CalEvent, fmtTime, useCalendarEvents } from '../calendar';

interface Props {
  tasks: Task[];
  groups: Group[];
  now: number;
  onOpen: (t: Task) => void;
  showCalendar?: boolean;
  onEnableCalendar?: () => void;
}

export function CalendarScreen({ tasks, groups, now, onOpen, showCalendar, onEnableCalendar }: Props) {
  const today = startOfDay(now);
  const [weekOffset, setWeekOffset] = useState(0);
  const [day, setDay] = useState(today);
  // 'week' = 1주일을 한눈에, 'day' = 하루씩 자세히
  const [mode, setMode] = useState<'week' | 'day'>('week');
  const ws = addDays(weekStart(now), weekOffset * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const events = useCalendarEvents(showCalendar, ws, addDays(ws, 7));
  const dayEvents = (d: number) => events.filter((e) => e.start < addDays(d, 1) && e.end > d);

  const counts = useMemo(
    () => days.map((d) => tasks.filter((t) => occurrencesBetween(t, d, d).some((o) => o.dayStart === d)).length + dayEvents(d).length),
    [tasks, ws, events], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const list = useMemo(() => {
    const out: { task: Task; at: number; hasTime: boolean; done: boolean; overdue: boolean }[] = [];
    for (const t of tasks) {
      for (const o of occurrencesBetween(t, day, day)) {
        if (o.dayStart !== day) continue;
        const done = t.done[o.key] !== undefined;
        out.push({ task: t, at: o.dueAt, hasTime: o.hasTime, done, overdue: !done && o.dueAt < now });
      }
    }
    return out.sort((a, b) => Number(a.hasTime ? 0 : 1) - Number(b.hasTime ? 0 : 1) || a.at - b.at);
  }, [tasks, day, now]);

  const week = useMemo(
    () =>
      days.map((d) => {
        const rows: { task: Task; hasTime: boolean; done: boolean; overdue: boolean; at: number }[] = [];
        for (const t of tasks) {
          for (const o of occurrencesBetween(t, d, d)) {
            if (o.dayStart !== d) continue;
            const done = t.done[o.key] !== undefined;
            rows.push({ task: t, hasTime: o.hasTime, done, overdue: !done && o.dueAt < now, at: o.dueAt });
          }
        }
        rows.sort((a, b) => Number(a.done) - Number(b.done) || Number(a.hasTime ? 0 : 1) - Number(b.hasTime ? 0 : 1) || a.at - b.at);
        return rows;
      }),
    [tasks, ws, now], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const weekOpen = week.reduce((n, r) => n + r.filter((x) => !x.done).length, 0);

  const first = new Date(ws);
  const last = new Date(addDays(ws, 6));

  return (
    <View style={{ flex: 1 }}>
      <View style={s.header}>
        <Text style={s.sub}>{`${first.getMonth() + 1}월 ${first.getDate()}일 ~ ${last.getMonth() + 1}월 ${last.getDate()}일`}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={[s.h1, { flex: 1 }]} accessibilityRole="header">캘린더</Text>
          <Pressable onPress={() => setWeekOffset(weekOffset - 1)} style={s.nav} accessibilityLabel="지난주"><Text style={s.navText}>‹</Text></Pressable>
          <Pressable onPress={() => { setWeekOffset(0); setDay(today); }} style={[s.nav, { paddingHorizontal: 12, width: 'auto' }]}><Text style={{ fontSize: 13, fontWeight: '600' }}>오늘</Text></Pressable>
          <Pressable onPress={() => setWeekOffset(weekOffset + 1)} style={s.nav} accessibilityLabel="다음주"><Text style={s.navText}>›</Text></Pressable>
        </View>
      </View>

      <View style={s.modes}>
        {(['week', 'day'] as const).map((m) => (
          <Pressable key={m} onPress={() => setMode(m)} style={[s.mode, mode === m && { backgroundColor: C.ink }]} accessibilityRole="tab" accessibilityState={{ selected: mode === m }}>
            <Text style={[s.modeText, mode === m && { color: '#fff' }]}>{m === 'week' ? '주간 한눈에' : '하루씩'}</Text>
          </Pressable>
        ))}
        {mode === 'week' && <Text style={s.weekCount}>이번 주 할 일 {weekOpen}개</Text>}
      </View>

      {mode === 'week' ? (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 24, gap: 8 }}>
          <View style={s.wGrid}>
            {days.map((d, i) => {
              const isToday = d === today;
              const evs = dayEvents(d);
              const rows = week[i];
              const dt = new Date(d);
              return (
                <View key={d} style={[s.wCol, isToday && { borderColor: C.ink, borderWidth: 1.5 }]}>
                  <Pressable onPress={() => { setDay(d); setMode('day'); }} style={s.wColHead} accessibilityLabel={`${dt.getMonth() + 1}월 ${dt.getDate()}일 자세히`}>
                    <Text style={[s.wColWd, dt.getDay() === 0 && { color: C.dangerText }]}>{WD[dt.getDay()]}</Text>
                    <Text style={[s.wColNum, isToday && s.wColNumToday]}>{dt.getDate()}</Text>
                  </Pressable>
                  {rows.length + evs.length === 0 && <Text style={s.wColEmpty}>–</Text>}
                  {evs.map((e) => (
                    <View key={e.id + e.start} style={[s.wChip, { borderLeftColor: e.color ?? C.sub, backgroundColor: '#F7F5F2' }]}>
                      <Text style={s.wChipTime}>{e.allDay ? '종일' : fmtTime(e.start)}</Text>
                      <Text style={[s.wChipTitle, { color: C.sub2 }]} numberOfLines={3}>{e.title}</Text>
                    </View>
                  ))}
                  {rows.map(({ task, hasTime, done, overdue }) => {
                    const g = groups.find((x) => x.id === task.groupId);
                    return (
                      <Pressable key={task.id} onPress={() => onOpen(task)} style={[s.wChip, { borderLeftColor: g?.color ?? C.sub }, overdue && { backgroundColor: C.warnBg }]}>
                        <Text style={s.wChipTime}>{hasTime ? fmtHHMM(task.time!).replace('오전 ', '').replace('오후 ', '') : '종일'}</Text>
                        <Text style={[s.wChipTitle, done && { color: C.sub, textDecorationLine: 'line-through' }, overdue && { color: C.dangerText, fontWeight: '600' }]} numberOfLines={3}>
                          {task.urgent ? '🚩' : ''}{task.title}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              );
            })}
          </View>
          <View style={s.legend}>
            {groups.filter((g) => week.some((r) => r.some((x) => x.task.groupId === g.id))).map((g) => (
              <View key={g.id} style={s.legendItem}><View style={[s.wDot, { backgroundColor: g.color }]} /><Text style={s.evSub}>{g.name}</Text></View>
            ))}
          </View>
        </ScrollView>
      ) : (
      <>
      <View style={s.strip}>
        {days.map((d, i) => {
          const on = d === day;
          const isToday = d === today;
          return (
            <Pressable key={d} onPress={() => setDay(d)} style={[s.day, on && { backgroundColor: C.ink }]} accessibilityLabel={`${new Date(d).getDate()}일`}>
              <Text style={[s.dayWd, on && { color: '#fff' }]}>{WD[new Date(d).getDay()]}</Text>
              <Text style={[s.dayNum, on && { color: '#fff' }, isToday && !on && { color: C.dangerText }]}>{new Date(d).getDate()}</Text>
              <View style={[s.dayDot, { opacity: counts[i] ? 1 : 0 }, on && { backgroundColor: '#fff' }]} />
            </Pressable>
          );
        })}
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 8 }}>
        {dayEvents(day).map((e: CalEvent) => (
          <View key={e.id + e.start} style={s.row}>
            <Text style={s.time}>{e.allDay ? '종일' : fmtTime(e.start)}</Text>
            <View style={[s.ev, s.cal, { borderLeftColor: e.color ?? C.sub }]}>
              <Text style={s.evTitle} numberOfLines={1}>📅 {e.title}</Text>
              <Text style={s.evSub}>{e.calendar}{e.allDay ? '' : ` · ${fmtTime(e.start)}~${fmtTime(e.end)}`}</Text>
            </View>
          </View>
        ))}
        {list.length === 0 && dayEvents(day).length === 0 && <Text style={s.empty}>이날은 할 일이 없어요</Text>}
        {list.map(({ task, at, hasTime, done, overdue }) => {
          const g = groups.find((x) => x.id === task.groupId);
          return (
            <Pressable key={task.id} onPress={() => onOpen(task)} style={s.row}>
              <Text style={s.time}>{hasTime ? fmtHHMM(task.time!).replace('오전 ', '').replace('오후 ', '') : '종일'}</Text>
              <View style={[s.ev, overdue && { backgroundColor: C.warnBg }, done && { backgroundColor: 'rgba(255,255,255,0.55)' }]}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[s.evTitle, done && { color: C.sub, textDecorationLine: 'line-through' }]} numberOfLines={1}>{task.title}</Text>
                  <Text style={[s.tag, overdue && { color: C.dangerText, fontWeight: '600' }]}>{done ? '완료' : overdue ? '밀림' : hasTime ? fmtHHMM(task.time!) : ''}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 }}>
                  <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: g?.color ?? C.sub }} />
                  <Text style={s.evSub}>{g?.name ?? ''}{task.strength === 'strong' ? ' · 강한 알림' : ''}</Text>
                </View>
              </View>
            </Pressable>
          );
        })}
        {!CALENDAR_OK ? (
          <Text style={s.note}>아이폰 앱에서는 캘린더 일정(구글 캘린더 포함)도 여기 함께 보여요.</Text>
        ) : !showCalendar ? (
          <Pressable onPress={onEnableCalendar} style={s.enable}>
            <Text style={s.enableTitle}>📅 아이폰 캘린더 일정 함께 보기</Text>
            <Text style={s.enableSub}>구글·iCloud·Outlook 일정을 할 일과 같이 보고, 하루 계획을 짤 때 그 시간은 비워 둬요.</Text>
          </Pressable>
        ) : (
          <Text style={s.note}>구글 캘린더가 안 보이면: 아이폰 설정 › 캘린더 › 계정에서 구글 계정을 추가하세요.</Text>
        )}
      </ScrollView>
      </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  header: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 12 },
  sub: { fontSize: 13, color: C.sub },
  h1: { fontSize: 26, fontWeight: '700', color: C.text, marginTop: 4, letterSpacing: -0.5 },
  nav: { height: 36, width: 36, borderRadius: 18, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
  navText: { fontSize: 20, color: C.text, marginTop: -2 },
  strip: { flexDirection: 'row', gap: 4, paddingHorizontal: 16, paddingBottom: 12 },
  day: { flex: 1, alignItems: 'center', gap: 3, paddingVertical: 8, borderRadius: 14 },
  dayWd: { fontSize: 11.5, color: C.sub },
  dayNum: { fontSize: 16, fontWeight: '700', color: C.text },
  dayDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: C.coral },
  row: { flexDirection: 'row', gap: 10 },
  time: { width: 44, fontSize: 12.5, color: C.sub, paddingTop: 12 },
  ev: { flex: 1, backgroundColor: '#fff', borderRadius: 14, paddingVertical: 10, paddingHorizontal: 14 },
  evTitle: { fontSize: 14.5, fontWeight: '500', color: C.text, flexShrink: 1 },
  tag: { fontSize: 12, color: C.sub2 },
  evSub: { fontSize: 12, color: C.sub2 },
  empty: { textAlign: 'center', color: C.sub2, marginTop: 40, fontSize: 15 },
  cal: { backgroundColor: '#F7F5F2', borderLeftWidth: 3 },
  enable: { backgroundColor: C.card, borderRadius: 16, padding: 14, gap: 4, marginTop: 12 },
  enableTitle: { fontSize: 15, fontWeight: '600', color: C.text },
  enableSub: { fontSize: 13, color: C.sub2, lineHeight: 19 },
  note: { textAlign: 'center', color: C.sub, fontSize: 12, marginTop: 12 },
  modes: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingBottom: 10 },
  mode: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, backgroundColor: C.card },
  modeText: { fontSize: 13, fontWeight: '600', color: C.text },
  weekCount: { marginLeft: 'auto', fontSize: 12.5, color: C.sub2 },
  wDay: { backgroundColor: '#fff', borderRadius: 14, paddingVertical: 8, paddingHorizontal: 12, gap: 2, borderWidth: 1.5, borderColor: 'transparent' },
  wHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  wDate: { fontSize: 14.5, fontWeight: '700', color: C.text },
  wToday: { fontSize: 11, fontWeight: '700', color: '#fff', backgroundColor: C.ink, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
  wN: { marginLeft: 'auto', fontSize: 12, color: C.sub2 },
  wEmpty: { fontSize: 12.5, color: C.sub, paddingVertical: 2 },
  wRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5, minHeight: 30 },
  wDot: { width: 8, height: 8, borderRadius: 4 },
  wTime: { width: 40, fontSize: 12, color: C.sub },
  wTitle: { flex: 1, fontSize: 14, color: C.text },
  wGrid: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  wCol: { flex: 1, minWidth: 0, backgroundColor: '#fff', borderRadius: 12, paddingVertical: 6, paddingHorizontal: 4, gap: 4, borderWidth: 1.5, borderColor: 'transparent' },
  wColHead: { alignItems: 'center', paddingVertical: 2, gap: 1 },
  wColWd: { fontSize: 11, color: C.sub },
  wColNum: { fontSize: 15, fontWeight: '700', color: C.text, minWidth: 24, textAlign: 'center' },
  wColNumToday: { color: '#fff', backgroundColor: C.ink, borderRadius: 12, overflow: 'hidden', paddingVertical: 1 },
  wColEmpty: { textAlign: 'center', color: C.sub, fontSize: 12, paddingVertical: 6 },
  wChip: { backgroundColor: '#FAF8F5', borderLeftWidth: 3, borderRadius: 6, paddingVertical: 3, paddingHorizontal: 4, gap: 1 },
  wChipTime: { fontSize: 9.5, color: C.sub },
  wChipTitle: { fontSize: 11, lineHeight: 14, color: C.text },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingTop: 6, paddingHorizontal: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
});

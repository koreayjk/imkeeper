import React, { useEffect, useState } from 'react';
import { Linking, Pressable, ScrollView, SectionList, StyleSheet, Text, View } from 'react-native';
import { Draft, Group, Member, Task } from '../types';
import { Bucket, Occ } from '../logic';
import { fmtHHMM, WD } from '../dates';
import { TaskRow } from '../ui/TaskRow';
import { QuickAdd } from '../ui/QuickAdd';
import { Chip } from '../ui/Chip';
import { Icon } from '../ui/Icon';
import { C } from '../ui/theme';
import { CalEvent, fmtTime } from '../calendar';
import { tcsStatus, hhmm } from '../tcs';

export type Item = { task: Task; occ: Occ | null; bucket: Bucket };

const SECTIONS: { key: Bucket; title: string }[] = [
  { key: 'overdue', title: '밀린 일' },
  { key: 'today', title: '오늘' },
  { key: 'week', title: '이번 주' },
  { key: 'later', title: '나중에' },
  { key: 'anytime', title: '언제든' },
  { key: 'done', title: '완료' },
];

interface Props {
  items: Item[];
  groups: Group[];
  now: number;
  ready: boolean;
  permission: boolean;
  undo: { title: string } | null;
  onUndo: () => void;
  onToggle: (it: Item) => void;
  onOpen: (task: Task) => void;
  onAdd: (d: Draft) => void;
  onMore: (d: Draft) => void;
  onAi: (text: string) => void;
  onAssistant: () => void;
  defaultStrong?: boolean;
  onPlan: () => void;
  nextPlan?: { time: string; title: string } | null;
  names?: Record<string, string>;
  members?: Member[];
  me?: string | null;
  /** 오늘 캘린더 일정 */
  events?: CalEvent[];
  onCalendar?: () => void;
  /** 하위 항목 체크 */
  onSub?: (it: Item, subId: string) => void;
  /** 바뀔 때마다 아래 입력칸에 바로 커서 (잠금화면 위젯·단축어로 열었을 때) */
  focusAdd?: number;
  addText?: string;
  onSort?: (text: string) => void;
  /** 예시 문장을 입력칸에 채움 */
  onExample?: (text: string) => void;
  /** TCS 보고 화면으로 */
  onTcs?: () => void;
}

/** 함께 쓰는 목록의 일: 내 일이면 누가 맡겼는지, 아니면 누가 맡았는지 */
function whoOf(t: Task, me?: string | null, names?: Record<string, string>) {
  if (!t.spaceId || !t.assignee) return undefined;
  if (t.assignee === me) return t.assignedBy && t.assignedBy !== me ? `${names?.[t.assignedBy] ?? '팀원'}님이 맡김` : undefined;
  return names?.[t.assignee];
}

export function TodayScreen(p: Props) {
  // TCS 연결돼 있으면: 내가 아직 안 낸 보고(마감 임박)를 홈 위에 보여 줌
  const [tcsDue, setTcsDue] = useState<string | null>(null);
  useEffect(() => {
    if (!p.me) { setTcsDue(null); return; }
    let live = true;
    tcsStatus().then((r) => {
      if (!live || !r.linked || !r.status) return;
      const st = r.status;
      const myId = st.me.id;
      const d = st.daily.find((x) => x.missing.some((m) => m.id === myId));
      if (d) return setTcsDue(`${d.icon} ${d.name} · 마감 ${hhmm(d.due)} · 아직 안 썼어요`);
      const rp = (st.reports ?? []).find((x) => x.mine && (x.mine.status === 'none' || x.mine.status === 'draft'));
      setTcsDue(rp ? `📝 ${rp.title} · ${rp.mine!.status === 'draft' ? '작성 중' : '미작성'}` : null);
    }).catch(() => {});
    return () => { live = false; };
  }, [p.me]);
  const [filter, setFilter] = useState<string>('all');
  const [showDone, setShowDone] = useState(false);
  const d = new Date(p.now);

  const visible =
    filter === 'all' ? p.items :
    filter === 'urgent' ? p.items.filter((x) => x.task.urgent && x.bucket !== 'done') :
    p.items.filter((x) => x.task.groupId === filter);
  const urgentN = p.items.filter((x) => x.task.urgent && x.bucket !== 'done').length;
  const sections = SECTIONS.map((sec) => {
    const data = visible
      .filter((x) => x.bucket === sec.key)
      .sort((a, b) => (a.occ?.dueAt ?? Infinity) - (b.occ?.dueAt ?? Infinity) || a.task.createdAt - b.task.createdAt);
    return { ...sec, count: data.length, data: sec.key === 'done' && !showDone ? [] : data };
  }).filter((s) => s.count > 0);

  const count = (b: Bucket) => p.items.filter((x) => x.bucket === b).length;
  const overdue = count('overdue');
  const today = count('today');
  const week = count('week');
  const doneToday = count('done');
  const defaultGroupId = filter !== 'all' && filter !== 'urgent' ? filter : p.groups[0]?.id;

  const title = overdue + today > 0 ? `오늘 할 일 ${overdue + today}개` : doneToday ? '오늘 할 일 완료' : '할 일이 없어요';

  return (
    <View style={{ flex: 1 }}>
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={s.date}>{`${d.getMonth() + 1}월 ${d.getDate()}일 ${WD[d.getDay()]}요일`}</Text>
          <Text style={s.h1} accessibilityRole="header">{title}</Text>
        </View>
        <Pressable onPress={p.onPlan} style={s.planBtn} accessibilityLabel="오늘 계획">
          <Icon name="calendar" size={15} color={C.ink} strokeWidth={2} />
          <Text style={s.planText}>계획</Text>
        </Pressable>
        <Pressable onPress={p.onAssistant} style={s.aiBtn} accessibilityLabel="비서 열기">
          <Text style={s.aiText}>비서</Text>
        </Pressable>
      </View>

      {!p.permission && (
        <Pressable onPress={() => Linking.openSettings()} style={s.permission}>
          <Text style={{ color: '#fff', fontWeight: '600' }}>알림이 꺼져 있어요. 눌러서 설정에서 켜주세요</Text>
        </Pressable>
      )}

      {(() => {
        const nextUp = p.items
          .filter((x) => x.bucket === 'overdue' || x.bucket === 'today')
          .sort((a, b) => (a.occ?.dueAt ?? Infinity) - (b.occ?.dueAt ?? Infinity) || a.task.createdAt - b.task.createdAt)[0];
        if (!nextUp) return null;
        const late = nextUp.bucket === 'overdue';
        const when = nextUp.task.time ? fmtHHMM(nextUp.task.time) : '오늘 중';
        return (
          <Pressable onPress={() => p.onOpen(nextUp.task)} style={s.hero} accessibilityLabel={`지금 할 일 ${nextUp.task.title}`}>
            <View style={{ flex: 1 }}>
              <Text style={[s.heroLabel, late && { color: C.dangerText }]}>{late ? '밀렸어요 · 가장 먼저' : '지금 할 일'}</Text>
              <Text style={s.heroTitle} numberOfLines={2}>{nextUp.task.urgent ? '긴급 · ' : ''}{nextUp.task.title}</Text>
              {/* 시그니처: 마감까지 남은 시간만큼 잉크 밑줄이 줄어듦 (12시간 기준) */}
              <View style={s.heroTrack}>
                <View style={[s.heroInk, { width: `${late ? 100 : Math.round(Math.max(0.08, Math.min(1, (((nextUp.occ?.dueAt ?? p.now + 43200000) - p.now) / 43200000))) * 100)}%`, backgroundColor: late ? C.danger : C.accent }]} />
              </View>
              <Text style={s.heroSub}>{when}{overdue + today > 1 ? `  ·  이어서 ${overdue + today - 1}개` : ''}</Text>
            </View>
            <Pressable onPress={() => p.onToggle(nextUp)} style={s.heroDone} accessibilityRole="button" accessibilityLabel="완료">
              <Icon name="check" size={20} color="#fff" strokeWidth={2.4} />
              <Text style={s.heroDoneText}>완료</Text>
            </Pressable>
          </Pressable>
        );
      })()}

      {(() => {
        // 오늘 순서 제안: 긴급 > 밀린 일 > 중요 > 시간 — 안 중요·안 급한 일은 '미뤄도 돼요'
        const pool = p.items.filter((x) => x.bucket === 'overdue' || x.bucket === 'today');
        if (pool.length < 3) return null;
        const score = (x: Item) => (x.task.urgent ? 100 : 0) + (x.bucket === 'overdue' ? 50 : 0) + (x.task.imp ? 30 : 0) + (x.task.time ? 10 : 0);
        const ranked = [...pool].sort((a, b) => score(b) - score(a) || (a.occ?.dueAt ?? 0) - (b.occ?.dueAt ?? 0));
        const top = ranked.slice(0, 3);
        const later = ranked.slice(3).filter((x) => !x.task.urgent && !x.task.imp && !x.task.time && x.bucket !== 'overdue');
        return (
          <View style={s.planCard}>
            <Text style={s.planTitle}>오늘은 이 순서로 해 보세요</Text>
            {top.map((x, i) => (
              <Pressable key={x.task.id} onPress={() => p.onOpen(x.task)} style={s.planRow}>
                <Text style={s.planNum}>{i + 1}</Text>
                <Text style={s.planItem} numberOfLines={1}>{x.task.title}</Text>
                {x.bucket === 'overdue' && <Text style={s.planTag}>밀림</Text>}
              </Pressable>
            ))}
            {later.length > 0 && <Text style={s.planLater}>미뤄도 돼요: {later.slice(0, 3).map((x) => x.task.title).join(', ')}{later.length > 3 ? ` 외 ${later.length - 3}개` : ''}</Text>}
          </View>
        );
      })()}

      {tcsDue && (
        <Pressable onPress={p.onTcs} style={s.tcsCard} accessibilityRole="button">
          <Text style={s.tcsLabel}>TCS 보고</Text>
          <Text style={s.tcsText} numberOfLines={2}>{tcsDue}</Text>
          <Text style={s.tcsGo}>쓰러 가기 ›</Text>
        </Pressable>
      )}

      {p.nextPlan && (
        <Pressable onPress={p.onPlan} style={s.next}>
          <Text style={s.nextLabel}>계획 · 다음</Text>
          <Text style={s.nextText} numberOfLines={1}>{p.nextPlan.time}  {p.nextPlan.title}</Text>
        </Pressable>
      )}

      {(() => {
        const left = (p.events ?? []).filter((e) => e.allDay || e.end > p.now);
        if (!left.length) return null;
        const label = left
          .slice(0, 3)
          .map((e) => (e.allDay ? `종일 ${e.title}` : `${fmtTime(e.start)} ${e.title}`))
          .join('  ·  ');
        return (
          <Pressable onPress={p.onCalendar} style={s.cal}>
            <Text style={s.calLabel}>📅 일정 {left.length}</Text>
            <Text style={s.calText} numberOfLines={1}>{label}</Text>
          </Pressable>
        );
      })()}

      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 2 }}>
          <Chip small label="전체" active={filter === 'all'} color={C.ink} onPress={() => setFilter('all')} />
          {(urgentN > 0 || filter === 'urgent') && (
            <Chip small label={`긴급 ${urgentN}`} active={filter === 'urgent'} color="#D9483B" onPress={() => setFilter(filter === 'urgent' ? 'all' : 'urgent')} />
          )}
          {p.groups.map((g) => {
            const n = p.items.filter((x) => x.task.groupId === g.id && x.bucket !== 'done').length;
            return <Chip key={g.id} small label={n > 0 ? `${g.name} ${n}` : g.name} active={filter === g.id} color={g.color} onPress={() => setFilter(g.id)} />;
          })}
        </ScrollView>
      </View>

      <SectionList
        style={{ flex: 1 }}
        sections={sections}
        keyExtractor={(x) => x.task.id}
        keyboardShouldPersistTaps="handled"
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: 16 }}
        renderSectionHeader={({ section }) =>
          section.key === 'done' ? (
            <Pressable onPress={() => setShowDone(!showDone)} accessibilityRole="button">
              <Text style={s.section}>
                완료 {section.count} {showDone ? '▾' : '▸'}
              </Text>
            </Pressable>
          ) : (
            <Text style={[s.section, section.key === 'overdue' && { color: C.dangerText }]}>
              {section.title} {section.count}
            </Text>
          )
        }
        renderItem={({ item }) => (
          <TaskRow
            task={item.task}
            occ={item.occ}
            bucket={item.bucket}
            group={p.groups.find((g) => g.id === item.task.groupId)}
            now={p.now}
            who={whoOf(item.task, p.me, p.names)}
            onToggle={() => p.onToggle(item)}
            onOpen={() => p.onOpen(item.task)}
            onSub={(sid) => p.onSub?.(item, sid)}
          />
        )}
        ListEmptyComponent={
          p.ready ? (
            doneToday || p.items.length ? (
              <View style={s.empty}>
                <View style={s.emptyIcon}>
                  <Icon name="check" size={40} color="#fff" strokeWidth={2.4} />
                </View>
                <Text style={s.emptyTitle}>{doneToday ? '오늘 할 일 완료' : '비어 있어요'}</Text>
                <Text style={s.emptyText}>{doneToday ? `${doneToday}개 모두 완료했어요.` : '아래 칸에 적어보세요.'}</Text>
              </View>
            ) : (
              <View style={s.start}>
                <Text style={s.startTitle}>말하듯이 적으면 돼요</Text>
                <Text style={s.startText}>날짜·시간·반복은 알아서 읽어요.</Text>
                <View style={s.exampleBox}>
                  {['내일 3시 학부모 상담', '매주 금요일 주간 보고', '금요일까지 주보 정리 긴급'].map((ex, i) => (
                    <Pressable key={ex} onPress={() => p.onExample?.(ex)} style={[s.example, i > 0 && s.exampleLine]}>
                      <Text style={s.exampleText}>{ex}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={s.startText}>길게 적으면 AI가 나눠서 정리해요.</Text>
              </View>
            )
          ) : undefined
        }
      />

      {p.undo && (
        <View style={s.toast}>
          <Text style={s.toastText} numberOfLines={1}>완료: {p.undo.title}</Text>
          <Pressable onPress={p.onUndo} hitSlop={10}>
            <Text style={s.toastBtn}>되돌리기</Text>
          </Pressable>
        </View>
      )}

      <QuickAdd groups={p.groups} defaultGroupId={defaultGroupId} now={p.now} onAdd={p.onAdd} onMore={p.onMore} onAi={p.onAi} defaultStrong={p.defaultStrong} members={p.members} names={p.names} focusSignal={p.focusAdd} initialText={p.addText} defaultUrgent={filter === 'urgent'} onSort={p.onSort} />
    </View>
  );
}

const s = StyleSheet.create({
  cal: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginBottom: 10, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.7)' },
  calLabel: { fontSize: 12.5, fontWeight: '700', color: '#0E7490' },
  calText: { flex: 1, fontSize: 13.5, color: C.text },
  header: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 22, paddingTop: 12, paddingBottom: 12, gap: 10 },
  date: { fontSize: 13, color: C.sub },
  h1: { fontSize: 26, fontWeight: '700', color: C.text, marginTop: 4, letterSpacing: -0.5 },
  aiBtn: { height: 38, paddingHorizontal: 16, borderRadius: 12, backgroundColor: C.accent, flexDirection: 'row', alignItems: 'center', gap: 6 },
  planBtn: { height: 38, paddingHorizontal: 8, borderRadius: 12, backgroundColor: 'transparent', flexDirection: 'row', alignItems: 'center', gap: 5 },
  planText: { color: C.ink, fontSize: 13.5, fontWeight: '600' },
  next: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginBottom: 10, backgroundColor: C.ink, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 14 },
  nextLabel: { color: '#F7C3AA', fontSize: 12, fontWeight: '700' },
  nextText: { color: '#fff', fontSize: 14, flex: 1 },
  aiText: { color: '#fff', fontSize: 13.5, fontWeight: '600' },
  permission: { backgroundColor: C.danger, marginHorizontal: 16, padding: 12, borderRadius: 14, marginBottom: 8 },
  cards: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  card: { flex: 1, backgroundColor: C.card, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginBottom: 12, backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(23,23,26,0.12)' },
  heroLabel: { color: C.accent, fontSize: 12.5, fontWeight: '500' },
  heroTitle: { color: C.text, fontSize: 20, fontWeight: '700', marginTop: 4, letterSpacing: -0.2 },
  heroTrack: { height: 2, marginTop: 8, borderRadius: 1, backgroundColor: 'rgba(23,23,26,0.08)' },
  heroInk: { height: 2, borderRadius: 1 },
  heroSub: { color: C.sub, fontSize: 13, marginTop: 8 },
  heroDone: { alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: C.accent, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 16 },
  heroDoneText: { fontSize: 12, fontWeight: '500', color: '#fff' },
  start: { marginTop: 24, paddingHorizontal: 22, gap: 10 },
  startTitle: { fontSize: 22, fontWeight: '700', color: C.text },
  startText: { fontSize: 14.5, color: C.sub2, lineHeight: 21 },
  exampleBox: { backgroundColor: '#fff', borderRadius: 16, overflow: 'hidden' },
  example: { paddingVertical: 14, paddingHorizontal: 16 },
  exampleLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(23,23,26,0.1)' },
  exampleText: { fontSize: 15.5, color: C.text, fontWeight: '500' },
  planCard: { marginHorizontal: 16, marginBottom: 12, backgroundColor: '#fff', borderRadius: 16, padding: 14, gap: 8 },
  planTitle: { fontSize: 13, fontWeight: '700', color: C.sub2 },
  planRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  planNum: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.ink, color: '#fff', textAlign: 'center', lineHeight: 22, fontSize: 12.5, fontWeight: '700', overflow: 'hidden' },
  planItem: { flex: 1, fontSize: 15.5, color: C.text, fontWeight: '500' },
  planTag: { fontSize: 11.5, fontWeight: '700', color: '#C0392B' },
  planLater: { fontSize: 13, color: C.sub2, marginTop: 2 },
  tcsCard: { marginHorizontal: 16, marginBottom: 12, backgroundColor: '#FFF4E5', borderRadius: 16, padding: 14, gap: 4 },
  tcsLabel: { fontSize: 12, fontWeight: '700', color: '#B45F06' },
  tcsText: { fontSize: 15.5, fontWeight: '600', color: C.text },
  tcsGo: { fontSize: 13, fontWeight: '700', color: '#B45F06', marginTop: 2 },
  cardLabel: { fontSize: 12, color: C.sub2, fontWeight: '600' },
  cardNum: { fontSize: 22, fontWeight: '700', color: C.text, marginTop: 2 },
  section: { fontSize: 13.5, fontWeight: '700', color: C.sub2, marginHorizontal: 22, marginTop: 14, marginBottom: 8 },
  empty: { alignItems: 'center', marginTop: 60, gap: 10, paddingHorizontal: 28 },
  emptyIcon: { width: 84, height: 84, borderRadius: 42, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  emptyTitle: { fontSize: 22, fontWeight: '700', color: C.text },
  emptyText: { textAlign: 'center', color: C.sub2, fontSize: 15, lineHeight: 22 },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 80, backgroundColor: C.ink, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', gap: 12 },
  toastText: { color: '#fff', flex: 1, fontSize: 15 },
  toastBtn: { color: '#F7C3AA', fontWeight: '700', fontSize: 15 },
});

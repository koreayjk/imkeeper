import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Group, Task } from '../types';
import { weekStats } from '../insights';
import { C } from './theme';

interface Props {
  visible: boolean;
  tasks: Task[];
  groups: Group[];
  onDraftReport: (prompt: string) => void;
  onClose: () => void;
}

const md = (t: number) => `${new Date(t).getMonth() + 1}월 ${new Date(t).getDate()}일`;

export function ReviewSheet({ visible, tasks, groups, onDraftReport, onClose }: Props) {
  const [offset, setOffset] = useState(0);
  const now = Date.now();
  const st = useMemo(() => weekStats(tasks, groups, now, offset), [tasks, groups, offset, visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const prev = useMemo(() => weekStats(tasks, groups, now, offset + 1), [tasks, groups, offset, visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
  const diff = st.done - prev.done;

  const report = () => {
    const lines = [
      `${md(st.from)}~${md(st.to)} 주간 보고서 초안을 써 주세요.`,
      '형식: 위쪽은 총괄 리더에게 드리는 이번 주 보고, 아래쪽은 다음 주 계획.',
      `이번 주 완료 ${st.done}/${st.total} (${pct}%).`,
      `그룹별: ${st.byGroup.map((g) => `${g.name} ${g.done}/${g.total}`).join(', ') || '없음'}.`,
      `완료한 일: ${st.doneTitles.slice(0, 15).join(', ') || '없음'}.`,
      `남은 일: ${st.openTitles.slice(0, 15).join(', ') || '없음'}.`,
      st.lateOnes.length ? `자주 밀린 일: ${st.lateOnes.map((x) => x.title).join(', ')}.` : '',
      '다음 주 계획은 남은 일과 다음 주 마감을 보고 우선순위대로 제안해 주세요. 할 일로 추가할 것은 추가 버튼으로 주세요.',
    ].filter(Boolean);
    onDraftReport(lines.join('\n'));
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={s.header}>
          <Pressable onPress={onClose} hitSlop={10}><Text style={s.link}>닫기</Text></Pressable>
          <Text style={s.hTitle}>주간 돌아보기</Text>
          <View style={{ width: 40 }} />
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 30 }}>
          <View style={s.weekRow}>
            <Pressable onPress={() => setOffset(offset + 1)} style={s.nav} accessibilityLabel="지난주"><Text style={s.navText}>‹</Text></Pressable>
            <Text style={s.week}>{md(st.from)} ~ {md(st.to)}</Text>
            <Pressable onPress={() => setOffset(Math.max(0, offset - 1))} style={[s.nav, offset === 0 && { opacity: 0.3 }]} disabled={offset === 0} accessibilityLabel="다음주"><Text style={s.navText}>›</Text></Pressable>
          </View>

          <View style={[s.card, { flexDirection: 'row', alignItems: 'center', gap: 16 }]}>
            <Text style={s.big}>{pct}%</Text>
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>{st.total}개 중 {st.done}개 완료</Text>
              <Text style={s.sub}>{diff > 0 ? `지난주보다 ${diff}개 더 끝냈어요` : diff < 0 ? `지난주보다 ${-diff}개 적어요` : '지난주와 같아요'}</Text>
            </View>
          </View>

          {st.byGroup.length > 0 && (
            <View style={s.card}>
              <Text style={s.cardTitle}>그룹별</Text>
              {st.byGroup.map((g) => {
                const p = g.total ? Math.round((g.done / g.total) * 100) : 0;
                return (
                  <View key={g.id} style={s.barRow}>
                    <Text style={s.barName} numberOfLines={1}>{g.name}</Text>
                    <View style={s.barTrack}><View style={[s.barFill, { width: `${p}%`, backgroundColor: g.color }]} /></View>
                    <Text style={s.barPct}>{p}%</Text>
                  </View>
                );
              })}
            </View>
          )}

          {(st.streaks.length > 0 || st.lateOnes.length > 0) && (
            <View style={[s.card, { gap: 6 }]}>
              {st.streaks.map((x) => (
                <Text key={x.title} style={s.line}><Text style={{ fontWeight: '700' }}>{x.title}</Text> {x.days}일 연속</Text>
              ))}
              {st.lateOnes.length > 0 && <Text style={[s.line, { color: C.dangerText }]}>자주 밀린 일: {st.lateOnes.map((x) => x.title).join(', ')}</Text>}
            </View>
          )}

          {st.total === 0 && <Text style={s.empty}>이 주에는 기록이 없어요</Text>}
        </ScrollView>
        <View style={{ padding: 16, paddingBottom: 30 }}>
          <Pressable onPress={report} style={s.btn}><Text style={s.btnText}>주간 보고서 초안 만들기 (비서)</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, backgroundColor: C.cardSolid },
  hTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  link: { fontSize: 16, color: C.accent },
  weekRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  week: { fontSize: 15, fontWeight: '600', color: C.text },
  nav: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.cardSolid, alignItems: 'center', justifyContent: 'center' },
  navText: { fontSize: 20, color: C.text, marginTop: -2 },
  card: { backgroundColor: C.cardSolid, borderRadius: 18, padding: 14 },
  big: { fontSize: 42, fontWeight: '700', color: C.text, letterSpacing: -1 },
  cardTitle: { fontSize: 15, fontWeight: '600', color: C.text, marginBottom: 4 },
  sub: { fontSize: 12.5, color: C.sub2 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  barName: { width: 76, fontSize: 13.5, color: C.text },
  barTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: '#ECEAE6' },
  barFill: { height: 8, borderRadius: 4 },
  barPct: { width: 40, textAlign: 'right', fontSize: 13, color: C.sub2 },
  line: { fontSize: 14, color: C.text },
  empty: { textAlign: 'center', color: C.sub2, marginTop: 20 },
  btn: { height: 50, borderRadius: 25, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});

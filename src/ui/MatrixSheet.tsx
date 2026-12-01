import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { aiImportance } from '../sort';
import { bucketOf, whenLabel } from '../logic';
import { importantOf, Quad, QUADS, quadOf } from '../eisenhower';
import type { Group, Task } from '../types';
import { C } from './theme';

interface Props {
  visible: boolean;
  tasks: Task[];
  groups: Group[];
  now: number;
  about?: string;
  loggedIn: boolean;
  onClose: () => void;
  onLogin: () => void;
  onOpen: (t: Task) => void;
  /** 칸을 직접 고름 (null = AI 자동으로 되돌리기) */
  onSetQuad: (id: string, q: Quad | null) => void;
  /** AI가 판단한 중요함을 저장 */
  onMarks: (marks: { id: string; important: boolean }[]) => void;
}

const ORDER: Quad[] = [1, 2, 3, 4];

export function MatrixSheet(p: Props) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const autoTried = useRef(false);

  // 지금 해야 할(끝나지 않은) 할 일
  const open = useMemo(() => p.tasks.filter((t) => {
    const b = bucketOf(t, p.now);
    return b && b.bucket !== 'done';
  }), [p.tasks, p.now]);
  const rows = useMemo(() => open.map((t) => ({ t, ...quadOf(t, p.now) })), [open, p.now]);
  const pending = rows.filter((r) => r.q === null);

  const classify = async () => {
    const targets = pending.map((r) => r.t).slice(0, 80);
    if (!targets.length) return;
    setBusy(true);
    setErr(null);
    try {
      p.onMarks(await aiImportance(targets, p.about));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // 열 때 한 번, 분류 안 된 일이 있으면 AI가 자동으로 나눔
  useEffect(() => {
    if (!p.visible) { autoTried.current = false; setSel(null); setErr(null); return; }
    if (p.loggedIn && pending.length && !autoTried.current) {
      autoTried.current = true;
      classify();
    }
  }, [p.visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const gcolor = (t: Task) => p.groups.find((g) => g.id === t.groupId)?.color ?? C.sub;

  const moveBar = (t: Task, q: Quad | null, fixed: boolean) => (
    <View style={s.move}>
      <View style={s.moveBtns}>
        {ORDER.map((n) => (
          <Pressable key={n} onPress={() => { p.onSetQuad(t.id, n); setSel(null); }} style={[s.mBtn, { borderColor: QUADS[n].color }, n === q && { backgroundColor: QUADS[n].color }]} accessibilityLabel={`${QUADS[n].name}(으)로 옮기기`}>
            <Text style={[s.mBtnText, { color: n === q ? '#fff' : QUADS[n].color }]}>{n}</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => { p.onOpen(t); }} style={s.openBtn}><Text style={s.openText}>열기</Text></Pressable>
      </View>
      {fixed && (
        <Pressable onPress={() => { p.onSetQuad(t.id, null); setSel(null); }}>
          <Text style={s.auto}>AI 자동 분류로 되돌리기</Text>
        </Pressable>
      )}
    </View>
  );

  const cell = (q: Quad) => {
    const meta = QUADS[q];
    const list = rows.filter((r) => r.q === q).sort((a, b) => Number(b.urgent) - Number(a.urgent));
    return (
      <View key={q} style={[s.cell, { backgroundColor: meta.bg }]}>
        <View style={s.cellHead}>
          <Text style={[s.cellName, { color: meta.color }]}>{meta.name}</Text>
          <Text style={s.cellCount}>{list.length}</Text>
        </View>
        <Text style={s.cellSub}>{meta.sub}</Text>
        {list.length === 0 && <Text style={s.empty}>비어 있어요</Text>}
        {list.map(({ t, fixed }) => {
          const on = sel === t.id;
          const b = bucketOf(t, p.now);
          return (
            <View key={t.id} style={s.task}>
              <Pressable onPress={() => setSel(on ? null : t.id)} style={s.taskRow} accessibilityLabel={`${t.title} 칸 바꾸기`}>
                <View style={[s.dot, { backgroundColor: gcolor(t) }]} />
                <View style={{ flex: 1 }}>
                  <Text style={s.title} numberOfLines={2}>{t.urgent ? '🚩 ' : ''}{t.title}</Text>
                  <Text style={s.when}>{b?.occ ? whenLabel(t, b.occ, p.now) : '날짜 없음'}{fixed ? ' · 내가 정함' : ''}</Text>
                </View>
              </Pressable>
              {on && moveBar(t, q, fixed)}
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <Modal visible={p.visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={p.onClose}>
      <View style={s.header}>
        <View style={{ width: 40 }} />
        <Text style={s.hTitle}>중요도 매트릭스</Text>
        <Pressable onPress={p.onClose} hitSlop={10}><Text style={s.link}>닫기</Text></Pressable>
      </View>
      <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: 60 }}>
        <Text style={s.lead}>중요함은 AI가 판단하고, 급함은 마감으로 자동 계산해요. 할 일을 누르면 칸을 직접 옮길 수 있어요.</Text>

        {!p.loggedIn && pending.length > 0 && (
          <Pressable onPress={p.onLogin} style={s.banner}>
            <Text style={s.bannerText}>로그인하면 AI가 중요한 일을 자동으로 나눠 줘요 ›</Text>
          </Pressable>
        )}
        {p.loggedIn && pending.length > 0 && (
          <Pressable onPress={classify} disabled={busy} style={s.banner}>
            {busy ? <ActivityIndicator /> : <Text style={s.bannerText}>분류 안 된 일 {pending.length}개 · AI로 분류하기 ›</Text>}
          </Pressable>
        )}
        {!!err && <Text style={s.err}>{err}</Text>}

        <View style={s.axisRow}>
          <Text style={s.axis}>◀ 급함</Text>
          <Text style={s.axis}>안 급함 ▶</Text>
        </View>
        <View style={s.grid}>{cell(1)}{cell(2)}</View>
        <View style={s.grid}>{cell(3)}{cell(4)}</View>
        <Text style={s.axisFoot}>위 줄 = 중요 · 아래 줄 = 안 중요</Text>

        {pending.length > 0 && (
          <View style={s.pending}>
            <Text style={s.pTitle}>분류 전 ({pending.length})</Text>
            <Text style={s.pHint}>누르면 칸을 직접 고를 수 있어요 (1 지금 하기 · 2 계획하기 · 3 빨리 처리 · 4 줄이기)</Text>
            {pending.slice(0, 20).map(({ t }) => (
              <View key={t.id}>
                <Pressable onPress={() => setSel(sel === t.id ? null : t.id)} style={s.pRow}>
                  <View style={[s.dot, { backgroundColor: gcolor(t) }]} />
                  <Text style={s.title} numberOfLines={1}>{t.title}</Text>
                </Pressable>
                {sel === t.id && moveBar(t, null, false)}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </Modal>
  );
}

// 칸을 옮길 때 중요함도 맞춰 저장하는 헬퍼 (App 에서 사용)
export const impForQuad = importantOf;

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: C.bg },
  hTitle: { fontSize: 17, fontWeight: '700', color: C.text },
  link: { fontSize: 15, color: C.coral, fontWeight: '600' },
  lead: { fontSize: 13, color: C.sub2, lineHeight: 19, paddingHorizontal: 2 },
  banner: { backgroundColor: C.card, borderRadius: 14, paddingVertical: 12, alignItems: 'center' },
  bannerText: { fontSize: 14, fontWeight: '600', color: C.coral },
  err: { color: C.coral, fontSize: 13, textAlign: 'center' },
  axisRow: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 2 },
  axis: { fontSize: 11.5, color: C.sub },
  axisFoot: { fontSize: 11.5, color: C.sub, textAlign: 'center' },
  grid: { flexDirection: 'row', gap: 10 },
  cell: { flex: 1, borderRadius: 16, padding: 11, gap: 3, minHeight: 140 },
  cellHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cellName: { fontSize: 15, fontWeight: '800' },
  cellCount: { fontSize: 13, fontWeight: '700', color: C.sub2 },
  cellSub: { fontSize: 11.5, color: C.sub2, marginBottom: 4 },
  empty: { fontSize: 12.5, color: C.sub, paddingVertical: 6 },
  task: { backgroundColor: '#fff', borderRadius: 11, marginTop: 5, overflow: 'hidden' },
  taskRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, paddingVertical: 8, paddingHorizontal: 9 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  title: { fontSize: 13.5, fontWeight: '600', color: C.text, flex: 1 },
  when: { fontSize: 11.5, color: C.sub, marginTop: 1 },
  move: { paddingHorizontal: 9, paddingBottom: 9, gap: 6 },
  moveBtns: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mBtn: { width: 32, height: 32, borderRadius: 16, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  mBtnText: { fontSize: 14, fontWeight: '800' },
  openBtn: { marginLeft: 'auto', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, backgroundColor: C.chip },
  openText: { fontSize: 12.5, fontWeight: '600', color: C.text },
  auto: { fontSize: 12, color: C.coral, fontWeight: '600' },
  pending: { backgroundColor: C.card, borderRadius: 16, padding: 12, gap: 4, marginTop: 4 },
  pHint: { fontSize: 11.5, color: C.sub, marginBottom: 4 },
  pTitle: { fontSize: 13.5, fontWeight: '700', color: C.text, marginBottom: 2 },
  pRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
});

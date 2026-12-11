import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { aiOrganize, aiRegroup, aiSort, Organized, SortItem, toDraft } from '../sort';
import { fmtDay, fmtHHMM, parseDateKey } from '../dates';
import { repeatLabel } from '../logic';
import type { Draft, Group, Task } from '../types';
import { Chip } from './Chip';
import { C } from './theme';

interface Props {
  visible: boolean;
  initialText?: string;
  groups: Group[];
  tasks: Task[];
  loggedIn: boolean;
  onClose: () => void;
  onLogin: () => void;
  onAddMany: (drafts: Draft[]) => void;
  onMove: (moves: { id: string; groupId: string }[]) => void;
  /** 새 그룹 이름들 → 만들어서 이름→id 돌려줌 (이미 있으면 그 id) */
  onEnsureGroups: (names: string[]) => Record<string, string>;
}

type Card = SortItem & { on: boolean; groupId: string; useNew: boolean };

export function SortSheet(p: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [moves, setMoves] = useState<{ id: string; groupId: string; on: boolean }[] | null>(null);
  const [plan, setPlan] = useState<Organized | null>(null);
  const now = Date.now();

  useEffect(() => {
    if (!p.visible) return;
    setText(p.initialText ?? '');
    setCards(null);
    setMoves(null);
    setPlan(null);
    setErr(null);
  }, [p.visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const groupOf = (name: string) => p.groups.find((g) => g.name === name)?.id ?? p.groups[0]?.id ?? '';

  const run = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setErr(null);
    setMoves(null);
    try {
      const items = await aiSort(text, p.groups, p.tasks);
      if (!items.length) setErr('할 일을 찾지 못했어요. 조금만 더 적어 주세요.');
      setCards(items.map((x) => ({ ...x, on: true, groupId: x.group ? groupOf(x.group) : '', useNew: !x.group && !!x.newGroup })));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const regroup = async () => {
    const mine = p.tasks.filter((t) => !t.spaceId);
    if (!mine.length) return setErr('다시 나눌 할 일이 없어요');
    setBusy(true);
    setErr(null);
    setCards(null);
    try {
      const r = await aiRegroup(mine.slice(0, 120), p.groups.filter((g) => !g.spaceId));
      const list = r
        .map((m) => ({ id: m.id, groupId: groupOf(m.group), on: true }))
        .filter((m) => mine.find((t) => t.id === m.id && t.groupId !== m.groupId));
      if (!list.length) setErr('지금 그룹이 이미 잘 맞아요 👍');
      setMoves(list);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const organize = async () => {
    const mine = p.tasks.filter((t) => !t.spaceId);
    if (mine.length < 4) return setErr('할 일이 4개 이상 있을 때 분류를 새로 정리할 수 있어요');
    setBusy(true);
    setErr(null);
    setCards(null);
    setMoves(null);
    try {
      setPlan(await aiOrganize(mine.slice(0, 150), p.groups.filter((g) => !g.spaceId)));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const planCounts = (plan?.groups ?? []).map((name) => ({ name, n: (plan?.assign ?? []).filter((a) => a.group === name).length, isNew: !p.groups.some((g) => g.name === name) }));

  const set = (i: number, patch: Partial<Card>) => setCards((cs) => cs!.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const picked = (cards ?? []).filter((c) => c.on && c.title.trim());
  const newNames = [...new Set(picked.filter((c) => c.useNew && c.newGroup).map((c) => c.newGroup!))];
  const pickedMoves = (moves ?? []).filter((m) => m.on);

  const whenOf = (c: Card) =>
    c.repeat === 'once'
      ? c.date ? `${fmtDay(parseDateKey(c.date), now)}${c.time ? ' ' + fmtHHMM(c.time) : ''}` : c.urgent ? '오늘' : '날짜 없음'
      : `${repeatLabel(c)}${c.time ? ' ' + fmtHHMM(c.time) : ''}`;
  const earlyOf = (m: number) => (m === 1440 ? '하루 전' : m >= 1440 ? `${m / 1440}일 전` : m >= 60 ? `${m / 60}시간 전` : `${m}분 전`);
  const gName = (id: string) => p.groups.find((g) => g.id === id);

  return (
    <Modal visible={p.visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={p.onClose}>
      <View style={s.header}>
        <Pressable onPress={p.onClose} hitSlop={10}><Text style={s.link}>취소</Text></Pressable>
        <Text style={s.hTitle}>✨ AI 정리</Text>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        {!p.loggedIn ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>로그인하면 쓸 수 있어요</Text>
            <Text style={s.small}>대충 적은 업무를 AI가 나눠서 그룹 · 날짜 · 긴급 · 하위 항목까지 채워 드려요.</Text>
            <Pressable style={s.dark} onPress={p.onLogin}><Text style={s.darkText}>로그인</Text></Pressable>
          </View>
        ) : (
          <>
            <Text style={s.lead}>생각나는 대로 적으세요. 여러 일을 한꺼번에 적어도 돼요.</Text>
            <TextInput
              value={text}
              onChangeText={setText}
              multiline
              placeholder={'예) 금요일까지 수련회 장소 알아보고 간식이랑 차량도 챙기고\n다음주 화욜 학부모 상담 2시, 선교회 회계보고 급함'}
              placeholderTextColor={C.sub}
              style={s.area}
              textAlignVertical="top"
              autoFocus={!p.initialText}
            />
            <Pressable style={[s.dark, (!text.trim() || busy) && { opacity: 0.4 }]} disabled={!text.trim() || busy} onPress={run}>
              <Text style={s.darkText}>{busy && !moves ? '정리하는 중…' : '✨ 정리하기'}</Text>
            </Pressable>
            {busy && <ActivityIndicator style={{ marginTop: 6 }} />}
            {!!err && <Text style={s.err}>{err}</Text>}

            {cards?.map((c, i) => {
              const g = gName(c.groupId);
              return (
                <View key={i} style={[s.card, !c.on && { opacity: 0.45 }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Pressable onPress={() => set(i, { on: !c.on })} style={[s.box, c.on && { backgroundColor: g?.color ?? C.ink, borderColor: g?.color ?? C.ink }]} accessibilityRole="checkbox" accessibilityState={{ checked: c.on }}>
                      {c.on && <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>✓</Text>}
                    </Pressable>
                    <TextInput value={c.title} onChangeText={(title) => set(i, { title })} style={s.title} />
                    <Pressable onPress={() => set(i, { urgent: !c.urgent })} hitSlop={6}>
                      <Text style={[s.flag, !c.urgent && { opacity: 0.25 }]}>🚩</Text>
                    </Pressable>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 6 }} keyboardShouldPersistTaps="always">
                    {!!c.newGroup && <Chip small label={`＋ ${c.newGroup}`} active={c.useNew} color={C.ink} onPress={() => set(i, { useNew: true })} />}
                    {p.groups.map((gr) => (
                      <Chip key={gr.id} small label={gr.name} active={!c.useNew && gr.id === c.groupId} color={gr.color} onPress={() => set(i, { groupId: gr.id, useNew: false })} />
                    ))}
                  </ScrollView>
                  <Text style={s.meta}>
                    📅 {whenOf(c)}
                    {c.strong && !c.urgent ? ' · 🔔 강하게' : ''}
                    {c.early.length ? ` · ⏳ ${c.early.map(earlyOf).join(', ')}` : ''}
                  </Text>
                  {c.subtasks.length > 0 && <Text style={s.meta}>☐ {c.subtasks.join(' · ')}</Text>}
                  {!!c.note && <Text style={s.small}>📝 {c.note}</Text>}
                </View>
              );
            })}

            {moves && moves.length > 0 && (
              <View style={s.card}>
                <Text style={s.cardTitle}>그룹을 이렇게 바꿀까요?</Text>
                {moves.map((m, i) => {
                  const t = p.tasks.find((x) => x.id === m.id);
                  if (!t) return null;
                  return (
                    <Pressable key={m.id} style={s.moveRow} onPress={() => setMoves((ms) => ms!.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))}>
                      <Text style={[s.check, !m.on && { opacity: 0.25 }]}>✓</Text>
                      <Text style={[s.moveText, !m.on && { opacity: 0.45 }]} numberOfLines={2}>
                        {t.title}  <Text style={s.small}>{gName(t.groupId)?.name ?? ''} → </Text>
                        <Text style={{ color: gName(m.groupId)?.color ?? C.text, fontWeight: '700' }}>{gName(m.groupId)?.name}</Text>
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {plan && (
              <View style={s.card}>
                <Text style={s.cardTitle}>이렇게 {plan.groups.length}개 분류로 정리할까요?</Text>
                <Text style={s.small}>너무 잘게 나누지도, 너무 뭉치지도 않게 묶었어요.</Text>
                {planCounts.map((g) => (
                  <View key={g.name} style={s.moveRow}>
                    <Text style={[s.moveText, { fontWeight: '700' }]}>{g.name}{g.isNew ? '  ✨새 그룹' : ''}</Text>
                    <Text style={s.small}>{g.n}개</Text>
                  </View>
                ))}
              </View>
            )}

            {!cards && !moves && !plan && (
              <Pressable onPress={organize} disabled={busy} style={{ alignSelf: 'center', padding: 10 }}>
                <Text style={[s.small, { color: C.coral, fontWeight: '600' }]}>내 업무 전체 분류 새로 정리하기 ›</Text>
              </Pressable>
            )}
            {!cards && !moves && !plan && (
              <Pressable onPress={regroup} disabled={busy} style={{ alignSelf: 'center', padding: 10 }}>
                <Text style={[s.small, { color: C.coral, fontWeight: '600' }]}>이미 있는 할 일도 그룹 다시 나누기 ›</Text>
              </Pressable>
            )}
          </>
        )}
      </ScrollView>
      {(picked.length > 0 || pickedMoves.length > 0 || !!plan) && (
        <View style={s.footer}>
          <Pressable
            style={s.dark}
            onPress={() => {
              if (plan) {
                const ids = p.onEnsureGroups(plan.groups);
                p.onMove(plan.assign.filter((a) => ids[a.group]).map((a) => ({ id: a.id, groupId: ids[a.group] })));
              } else if (cards) {
                const ids = p.onEnsureGroups(newNames);
                p.onAddMany(picked.map((c) => toDraft({ ...c, title: c.title.trim() }, c.useNew && c.newGroup ? ids[c.newGroup] ?? c.groupId : c.groupId || p.groups[0]?.id || '')));
              } else p.onMove(pickedMoves.map(({ id, groupId }) => ({ id, groupId })));
              p.onClose();
            }}
          >
            <Text style={s.darkText}>{plan ? '이 분류로 정리하기' : cards ? `${picked.length}개 추가` : `${pickedMoves.length}개 그룹 바꾸기`}</Text>
          </Pressable>
        </View>
      )}
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: C.bg },
  hTitle: { fontSize: 17, fontWeight: '700', color: C.text },
  link: { fontSize: 15, color: C.coral, fontWeight: '600' },
  lead: { fontSize: 14, color: C.sub2, paddingHorizontal: 2 },
  area: { minHeight: 120, backgroundColor: C.card, borderRadius: 16, padding: 14, fontSize: 16, color: C.text, lineHeight: 23 },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 14, gap: 4 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: C.text, marginBottom: 4 },
  small: { fontSize: 12.5, color: C.sub2, lineHeight: 18 },
  meta: { fontSize: 13, color: C.text, marginTop: 4 },
  dark: { backgroundColor: C.ink, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  darkText: { color: '#fff', fontWeight: '700', fontSize: 15.5 },
  err: { color: C.coral, fontSize: 13.5, textAlign: 'center' },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.6, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 16, fontWeight: '600', color: C.text, paddingVertical: 4 },
  flag: { fontSize: 18 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: 28, backgroundColor: C.bg },
  moveRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  check: { fontSize: 15, fontWeight: '800', color: C.ink, width: 16 },
  moveText: { flex: 1, fontSize: 14.5, color: C.text },
});

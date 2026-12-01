import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { deleteRoutine, listRoutines, MAX_ROUTINES, parseRoutine, Routine, RoutineDraft, runRoutineNow, saveRoutine, updateRoutine } from '../routines';
import { fmtHHMM, WD } from '../dates';
import { C } from './theme';

interface Props {
  visible: boolean;
  loggedIn: boolean;
  onClose: () => void;
  onLogin: () => void;
}

const EXAMPLES = [
  '매일 아침 7시에 동아일보 중요한 뉴스 5개 알려줘',
  '평일 아침 6시에 오늘 날씨와 옷차림 알려줘',
  '매주 토요일 저녁에 다음 주일 설교 본문을 묵상할 질문 3개 알려줘',
];

const when = (r: { time: string; weekdays: number[] }) => {
  const w = r.weekdays ?? [];
  const day = !w.length || w.length === 7 ? '매일' : [...w].sort().join() === '1,2,3,4,5' ? '평일' : [...w].sort().join() === '0,6' ? '주말' : w.map((d) => WD[d]).join('·');
  return `${day} ${fmtHHMM(r.time)}`;
};

const toast = (m: string) => (Platform.OS === 'web' && typeof window !== 'undefined' ? window.alert(m) : Alert.alert(m));

export function RoutinesSheet(p: Props) {
  const [list, setList] = useState<Routine[]>([]);
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<RoutineDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [running, setRunning] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setList(await listRoutines());
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    if (!p.visible) return;
    setText('');
    setDraft(null);
    setErr(null);
    setOpenId(null);
    if (p.loggedIn) load();
  }, [p.visible, p.loggedIn, load]);

  const parse = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setErr(null);
    setDraft(null);
    try {
      const r = await parseRoutine(text);
      if (!r.ok) setErr(r.reason);
      else setDraft({ title: r.title, instruction: r.instruction, time: r.time, weekdays: r.weekdays, needsWeb: r.needsWeb, domains: r.domains ?? [] });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setErr(null);
    try {
      await saveRoutine(draft);
      setDraft(null);
      setText('');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const run = async (r: Routine) => {
    setRunning(r.id);
    setErr(null);
    try {
      const out = await runRoutineNow(r.id);
      if (!out.ok) setErr(out.error ?? '실행하지 못했어요');
      await load();
      setOpenId(r.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(null);
    }
  };

  const del = (r: Routine) => {
    const go = async () => {
      try { await deleteRoutine(r.id); await load(); } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
    };
    if (Platform.OS === 'web') return typeof window !== 'undefined' && window.confirm(`'${r.title}' 루틴을 지울까요?`) && go();
    Alert.alert(`'${r.title}' 루틴 삭제`, '지우면 더 이상 알려주지 않아요.', [{ text: '취소', style: 'cancel' }, { text: '삭제', style: 'destructive', onPress: go }]);
  };

  const toggle = async (r: Routine, enabled: boolean) => {
    setList((l) => l.map((x) => (x.id === r.id ? { ...x, enabled } : x)));
    try { await updateRoutine(r.id, { enabled }); } catch (e) { toast(e instanceof Error ? e.message : String(e)); load(); }
  };

  return (
    <Modal visible={p.visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={p.onClose}>
      <View style={s.header}>
        <View style={{ width: 40 }} />
        <Text style={s.hTitle}>맞춤 루틴</Text>
        <Pressable onPress={p.onClose} hitSlop={10}><Text style={s.link}>닫기</Text></Pressable>
      </View>
      <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        {!p.loggedIn ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>로그인하면 쓸 수 있어요</Text>
            <Text style={s.small}>"매일 아침 ○○ 알려줘"처럼 말로 적으면, 정해진 시간에 AI가 찾아서 알려드려요.</Text>
            <Pressable style={s.dark} onPress={p.onLogin}><Text style={s.darkText}>로그인</Text></Pressable>
          </View>
        ) : (
          <>
            <Text style={s.lead}>원하는 알림을 말로 적으세요. 정해진 시간에 AI가 정보를 찾아서 정리해 알려드려요. (찾아서 알려주는 일만 해요. 메시지 보내기·결제 같은 건 못 해요)</Text>

            {list.length < MAX_ROUTINES && (
              <>
                <TextInput
                  value={text}
                  onChangeText={setText}
                  multiline
                  placeholder={EXAMPLES[0]}
                  placeholderTextColor={C.sub}
                  style={s.area}
                  textAlignVertical="top"
                />
                <Pressable style={[s.dark, (!text.trim() || busy) && { opacity: 0.4 }]} disabled={!text.trim() || busy} onPress={parse}>
                  <Text style={s.darkText}>{busy && !draft ? '정리하는 중…' : '루틴 만들기'}</Text>
                </Pressable>
                {!text && !draft && EXAMPLES.map((e) => (
                  <Pressable key={e} onPress={() => setText(e)}><Text style={s.example}>예) {e}</Text></Pressable>
                ))}
              </>
            )}
            {list.length >= MAX_ROUTINES && <Text style={s.small}>루틴은 {MAX_ROUTINES}개까지 만들 수 있어요. 하나를 지우면 새로 만들 수 있어요.</Text>}
            {busy && <ActivityIndicator style={{ marginTop: 6 }} />}
            {!!err && <Text style={s.err}>{err}</Text>}

            {draft && (
              <View style={s.card}>
                <Text style={s.cardTitle}>이렇게 만들까요?</Text>
                <TextInput value={draft.title} onChangeText={(title) => setDraft({ ...draft, title })} style={s.titleIn} maxLength={14} />
                <Text style={s.meta}>⏰ {when(draft)}{draft.needsWeb ? (draft.domains.length ? ` · 🌐 ${draft.domains.join(', ')}에서 찾아요` : ' · 🌐 웹에서 찾아요') : ''}</Text>
                <Text style={s.small}>AI에게 이렇게 시켜요</Text>
                <TextInput value={draft.instruction} onChangeText={(instruction) => setDraft({ ...draft, instruction })} multiline style={s.instr} />
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                  <Pressable style={[s.ghost, { flex: 1 }]} onPress={() => setDraft(null)}><Text style={s.ghostText}>취소</Text></Pressable>
                  <Pressable style={[s.dark, { flex: 2 }, busy && { opacity: 0.4 }]} disabled={busy} onPress={save}><Text style={s.darkText}>저장</Text></Pressable>
                </View>
              </View>
            )}

            {list.map((r) => (
              <View key={r.id} style={s.card}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Pressable style={{ flex: 1 }} onPress={() => setOpenId(openId === r.id ? null : r.id)}>
                    <Text style={s.cardTitle}>{r.title}</Text>
                    <Text style={s.meta}>{when(r)}</Text>
                  </Pressable>
                  <Switch value={r.enabled} onValueChange={(v) => toggle(r, v)} />
                </View>
                {openId === r.id && (
                  <View style={{ gap: 6, marginTop: 4 }}>
                    <Text style={s.small}>{r.instruction}</Text>
                    {!!r.last_error && <Text style={s.err}>마지막 실행 오류: {r.last_error}</Text>}
                    {!!r.last_result && (
                      <View style={s.result}>
                        <Text style={s.small}>마지막 결과{r.last_run_at ? ` · ${new Date(r.last_run_at).toLocaleString('ko-KR')}` : ''}</Text>
                        <Text style={s.resultText}>{r.last_result}</Text>
                      </View>
                    )}
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable style={[s.ghost, { flex: 1 }]} disabled={running === r.id} onPress={() => run(r)}>
                        <Text style={s.ghostText}>{running === r.id ? '실행 중… (최대 1분)' : '지금 실행해 보기'}</Text>
                      </Pressable>
                      <Pressable style={s.ghost} onPress={() => del(r)}><Text style={[s.ghostText, { color: C.dangerText }]}>삭제</Text></Pressable>
                    </View>
                  </View>
                )}
              </View>
            ))}
            {list.length === 0 && !draft && <Text style={s.small}>아직 만든 루틴이 없어요.</Text>}
          </>
        )}
      </ScrollView>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: C.bg },
  hTitle: { fontSize: 17, fontWeight: '700', color: C.text },
  link: { fontSize: 15, color: C.coral, fontWeight: '600' },
  lead: { fontSize: 13.5, color: C.sub2, lineHeight: 20, paddingHorizontal: 2 },
  area: { minHeight: 90, backgroundColor: C.card, borderRadius: 16, padding: 14, fontSize: 16, color: C.text, lineHeight: 23 },
  example: { fontSize: 13, color: C.coral, paddingHorizontal: 4, paddingVertical: 3 },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 14, gap: 4 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  titleIn: { fontSize: 16, fontWeight: '700', color: C.text, paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  meta: { fontSize: 13, color: C.sub2, marginTop: 2 },
  small: { fontSize: 12.5, color: C.sub2, lineHeight: 18 },
  instr: { minHeight: 70, backgroundColor: '#fff', borderRadius: 12, padding: 10, fontSize: 14, color: C.text, lineHeight: 20 },
  err: { color: C.coral, fontSize: 13, lineHeight: 19 },
  dark: { backgroundColor: C.ink, borderRadius: 14, paddingVertical: 14, alignItems: 'center' },
  darkText: { color: '#fff', fontWeight: '700', fontSize: 15.5 },
  ghost: { backgroundColor: C.chip, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center' },
  ghostText: { fontSize: 14, fontWeight: '600', color: C.text },
  result: { backgroundColor: '#fff', borderRadius: 12, padding: 10, gap: 4 },
  resultText: { fontSize: 13.5, color: C.text, lineHeight: 20 },
});

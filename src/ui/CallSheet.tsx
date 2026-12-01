import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import type { Member } from '../types';
import { callableMembers, normPhone, startCall } from '../calls';
import { Chip } from './Chip';
import { C } from './theme';

export interface CallSeed {
  taskId?: string;
  spaceId?: string;
  goal: string;
  questions?: string[];
  /** 이 팀원에게 바로 (맡긴 일 확인) */
  memberId?: string;
  /** 업무용 번호 미리 채우기 (AI 비서 제안) */
  name?: string;
  phone?: string;
}

interface Props {
  seed: CallSeed | null;
  loggedIn: boolean;
  me: string | null;
  members: Member[];
  onClose: () => void;
  onStarted: (to: string) => void;
}

export function CallSheet({ seed, loggedIn, me, members, onClose, onStarted }: Props) {
  const [kind, setKind] = useState<'member' | 'business'>('business');
  const [memberId, setMemberId] = useState<string | null>(null);
  const [callable, setCallable] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [isBiz, setIsBiz] = useState(false);
  const [lang, setLang] = useState<'ko' | 'en'>('ko');
  const [goal, setGoal] = useState('');
  const [qs, setQs] = useState<string[]>(['']);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!seed) return;
    setGoal(seed.goal);
    setQs(seed.questions?.length ? seed.questions : ['']);
    setErr(null);
    setBusy(false);
    setMemberId(seed.memberId ?? null);
    setName(seed.name ?? '');
    setPhone(seed.phone ?? '');
    setIsBiz(false);
    setKind(seed.memberId ? 'member' : seed.spaceId && !seed.phone ? 'member' : 'business');
    setCallable([]);
    if (seed.spaceId && loggedIn) callableMembers(seed.spaceId).then(setCallable).catch(() => setCallable([]));
  }, [seed, loggedIn]);

  if (!seed) return null;
  const people = members.filter((m) => m.spaceId === seed.spaceId && m.userId !== me);
  const phoneOk = !!normPhone(phone);
  const questions = qs.map((q) => q.trim()).filter(Boolean);
  const ready =
    loggedIn &&
    goal.trim() &&
    questions.length > 0 &&
    (kind === 'member' ? !!memberId && callable.includes(memberId) : phoneOk && name.trim() && isBiz);

  const go = async () => {
    if (!ready) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await startCall({
        target: kind === 'member' ? { kind: 'member', userId: memberId! } : { kind: 'business', name: name.trim(), phone },
        lang,
        goal: goal.trim(),
        questions,
        taskId: seed.taskId,
        spaceId: seed.spaceId,
        businessConfirmed: kind === 'business' ? isBiz : undefined,
      });
      onStarted(r.to);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={s.header}>
        <Pressable onPress={onClose} hitSlop={10}>
          <Text style={s.link}>취소</Text>
        </Pressable>
        <Text style={s.hTitle}>비서에게 전화 맡기기</Text>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Text style={s.lead}>비서가 AI 비서라고 밝히고 전화해서 아래 질문을 묻고, 받은 답을 정리해서 알려드려요. 통화는 녹음돼요.</Text>

        <View style={s.card}>
          <Text style={s.label}>누구에게</Text>
          <View style={s.wrap}>
            {!!seed.spaceId && <Chip label="함께 쓰는 사람" active={kind === 'member'} onPress={() => setKind('member')} />}
            <Chip label="학교·업체·기관" active={kind === 'business'} onPress={() => setKind('business')} />
          </View>
          {kind === 'member' ? (
            <>
              <View style={s.wrap}>
                {people.map((m) => {
                  const ok = callable.includes(m.userId);
                  return <Chip key={m.userId} label={`${m.name || '이름 없음'}${ok ? '' : ' (꺼짐)'}`} active={memberId === m.userId} color="#0E7490" onPress={() => ok && setMemberId(m.userId)} />;
                })}
              </View>
              <Text style={s.small}>본인이 '비서 전화 받기'를 켠 사람에게만 걸 수 있어요. (더보기 › 전화 비서)</Text>
            </>
          ) : (
            <>
              <TextInput value={name} onChangeText={setName} placeholder="이름 (예: BVCCA 입학처)" placeholderTextColor={C.sub} style={s.input} />
              <TextInput value={phone} onChangeText={setPhone} placeholder="전화번호 (미국·한국)" placeholderTextColor={C.sub} keyboardType="phone-pad" style={s.input} />
              {!!phone && !phoneOk && <Text style={[s.small, { color: C.dangerText }]}>번호를 확인해 주세요</Text>}
              <View style={s.switchRow}>
                <Text style={[s.small, { flex: 1 }]}>학교·업체·기관의 업무용 번호예요 (개인 휴대폰 아님)</Text>
                <Switch value={isBiz} onValueChange={setIsBiz} accessibilityLabel="업무용 번호 확인" />
              </View>
            </>
          )}
        </View>

        <View style={s.card}>
          <Text style={s.label}>무슨 일로</Text>
          <TextInput value={goal} onChangeText={setGoal} placeholder="예) 12월 입학 서류" placeholderTextColor={C.sub} style={s.input} />
          <Text style={s.label}>물어볼 것 (최대 5개)</Text>
          {qs.map((q, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
              <TextInput
                value={q}
                onChangeText={(v) => setQs(qs.map((x, j) => (j === i ? v : x)))}
                placeholder={i === 0 ? '예) 서류 마감일이 언제인가요?' : '질문'}
                placeholderTextColor={C.sub}
                style={[s.input, { flex: 1 }]}
              />
              {qs.length > 1 && (
                <Pressable hitSlop={8} onPress={() => setQs(qs.filter((_, j) => j !== i))}>
                  <Text style={{ color: C.sub, fontSize: 16 }}>✕</Text>
                </Pressable>
              )}
            </View>
          ))}
          {qs.length < 5 && <Chip small label="＋ 질문 추가" onPress={() => setQs([...qs, ''])} />}
          <Text style={s.label}>통화 언어</Text>
          <View style={s.wrap}>
            <Chip small label="한국어" active={lang === 'ko'} onPress={() => setLang('ko')} />
            <Chip small label="English" active={lang === 'en'} onPress={() => setLang('en')} />
          </View>
        </View>

        {!loggedIn && <Text style={s.err}>전화 비서는 로그인해야 쓸 수 있어요.</Text>}
        {!!err && <Text style={s.err}>{err}</Text>}
        <Pressable style={[s.dark, !ready && { opacity: 0.4 }]} disabled={!ready || busy} onPress={go}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.darkText}>📞 전화 걸어서 물어봐 줘</Text>}
        </Pressable>
        <Text style={[s.small, { textAlign: 'center' }]}>오전 8시~오후 9시 · 하루 10통까지 · 한 통 최대 5분</Text>
      </ScrollView>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, backgroundColor: C.cardSolid, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  hTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  link: { fontSize: 16, color: C.accent },
  lead: { fontSize: 13.5, color: C.sub2, lineHeight: 20 },
  card: { backgroundColor: C.cardSolid, borderRadius: 18, padding: 14, gap: 8 },
  label: { fontSize: 13, fontWeight: '700', color: C.sub, marginTop: 2 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  input: { backgroundColor: '#F6F4F1', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15.5, color: C.text },
  small: { fontSize: 12.5, color: C.sub2, lineHeight: 18 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  err: { color: C.dangerText, fontSize: 13.5, textAlign: 'center' },
  dark: { backgroundColor: C.ink, borderRadius: 24, height: 50, alignItems: 'center', justifyContent: 'center' },
  darkText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});

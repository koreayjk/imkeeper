import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { ACTIVE, CallRow, deleteCall, getProfile, listCalls, normPhone, saveProfile, STATUS_KO } from '../calls';
import { Chip } from './Chip';
import { C } from './theme';

interface Props {
  visible: boolean;
  me: string | null;
  focusId?: string | null;
  onClose: () => void;
  onLogin: () => void;
  onNewCall: () => void;
}

const when = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export function CallsSheet({ visible, me, focusId, onClose, onLogin, onNewCall }: Props) {
  const [tab, setTab] = useState<'log' | 'me'>('log');
  const [calls, setCalls] = useState<CallRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [ok, setOk] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!me) return;
    listCalls()
      .then((c) => {
        setCalls(c);
        setErr(null);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [me]);

  useEffect(() => {
    if (!visible || !me) return;
    load();
    getProfile(me).then((p) => {
      setPhone(p.phone);
      setOk(p.call_ok);
    }).catch(() => {});
    if (focusId) setOpen(focusId);
  }, [visible, me, focusId, load]);

  // 통화 중인 게 있으면 5초마다 새로 봄
  const live = calls?.some((c) => ACTIVE.includes(c.status));
  useEffect(() => {
    if (!visible || !live) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [visible, live, load]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={s.header}>
        <View style={{ width: 40 }} />
        <Text style={s.hTitle}>전화 비서</Text>
        <Pressable onPress={onClose} hitSlop={10}>
          <Text style={s.link}>닫기</Text>
        </Pressable>
      </View>
      <View style={s.tabs}>
        <Chip label="통화 기록" active={tab === 'log'} color={C.ink} onPress={() => setTab('log')} />
        <Chip label="내 번호 · 전화 받기" active={tab === 'me'} color={C.ink} onPress={() => setTab('me')} />
      </View>
      <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {!me ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>로그인하면 쓸 수 있어요</Text>
            <Text style={s.small}>비서가 학교·업체나 팀원에게 대신 전화해서 묻고, 답을 정리해서 알려드려요.</Text>
            <Pressable style={s.dark} onPress={onLogin}>
              <Text style={s.darkText}>로그인</Text>
            </Pressable>
          </View>
        ) : tab === 'log' ? (
          <>
            <Pressable style={s.dark} onPress={onNewCall}>
              <Text style={s.darkText}>📞 새 전화 맡기기</Text>
            </Pressable>
            {calls === null && !err && <ActivityIndicator style={{ marginTop: 20 }} />}
            {!!err && <Text style={s.err}>{err}</Text>}
            {calls?.length === 0 && <Text style={[s.small, { textAlign: 'center', marginTop: 20 }]}>아직 맡긴 전화가 없어요. 할 일 편집 화면에서도 '📞 비서가 전화로 물어보기'를 누를 수 있어요.</Text>}
            {calls?.map((c) => {
              const active = ACTIVE.includes(c.status);
              const expanded = open === c.id;
              return (
                <Pressable key={c.id} style={s.card} onPress={() => setOpen(expanded ? null : c.id)}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={[s.badge, c.status === 'done' ? s.bDone : active ? s.bLive : s.bFail]}>
                      <Text style={[s.badgeText, c.status === 'done' ? { color: '#1C6B4C' } : active ? { color: '#1F5FD1' } : { color: C.dangerText }]}>{STATUS_KO[c.status]}</Text>
                    </View>
                    <Text style={[s.cardTitle, { flex: 1 }]} numberOfLines={1}>{c.to_name}</Text>
                    <Text style={s.small}>{when(c.created_at)}</Text>
                  </View>
                  <Text style={s.small} numberOfLines={expanded ? undefined : 1}>{c.goal}</Text>
                  {active && <Text style={s.small}>통화가 끝나면 결과를 알려드려요…</Text>}
                  {!!c.summary && <Text style={s.summary}>{c.summary}</Text>}
                  {expanded && (
                    <View style={{ gap: 6, marginTop: 4 }}>
                      {(c.answers?.answers ?? []).map((a, i) => (
                        <View key={i} style={s.qa}>
                          <Text style={s.q}>Q. {a.question}</Text>
                          <Text style={[s.a, !a.answered && { color: C.sub }]}>{a.answered ? a.answer : '답을 못 받았어요'}</Text>
                        </View>
                      ))}
                      {!c.answers?.answers?.length && c.questions.map((q, i) => <Text key={i} style={s.small}>• {q}</Text>)}
                      {!!c.answers?.followUp && <Text style={s.small}>다음 할 일: {c.answers.followUp}</Text>}
                      {c.status === 'failed' && !!c.ended_reason && <Text style={s.err}>{c.ended_reason}</Text>}
                      {!!c.transcript && (
                        <View style={s.tr}>
                          <Text style={s.trText}>{c.transcript}</Text>
                        </View>
                      )}
                      <View style={s.wrap}>
                        {!!c.recording_url && <Chip small label="🎧 녹음 듣기" onPress={() => Linking.openURL(c.recording_url!)} />}
                        {!active && (
                          <Chip
                            small
                            label="기록 지우기"
                            onPress={async () => {
                              await deleteCall(c.id);
                              load();
                            }}
                          />
                        )}
                      </View>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </>
        ) : (
          <View style={s.card}>
            <Text style={s.cardTitle}>팀원 비서의 전화 받기</Text>
            <Text style={s.small}>
              켜 두면, 함께 쓰는 목록의 사람이 맡긴 일을 확인할 때 그 사람의 AI 비서가 이 번호로 전화할 수 있어요. 번호는 다른 사람에게 보이지 않아요.
            </Text>
            <TextInput value={phone} onChangeText={setPhone} placeholder="내 휴대폰 번호" placeholderTextColor={C.sub} keyboardType="phone-pad" style={s.input} />
            {!!phone && !normPhone(phone) && <Text style={[s.small, { color: C.dangerText }]}>미국(+1)·한국(+82) 번호만 돼요</Text>}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={[s.small, { flex: 1, color: C.text, fontSize: 14 }]}>비서 전화 받기</Text>
              <Switch value={ok} onValueChange={setOk} accessibilityLabel="비서 전화 받기" />
            </View>
            <Pressable
              style={[s.dark, ok && !normPhone(phone) && { opacity: 0.4 }]}
              disabled={ok && !normPhone(phone)}
              onPress={async () => {
                try {
                  await saveProfile(me, { phone: normPhone(phone) ?? '', call_ok: ok && !!normPhone(phone) });
                  setSaved('저장했어요');
                } catch (e) {
                  setSaved(e instanceof Error ? e.message : String(e));
                }
              }}
            >
              <Text style={s.darkText}>저장</Text>
            </Pressable>
            {!!saved && <Text style={[s.small, { textAlign: 'center' }]}>{saved}</Text>}
          </View>
        )}
      </ScrollView>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, backgroundColor: C.cardSolid },
  hTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  link: { fontSize: 16, color: C.accent, fontWeight: '600' },
  tabs: { flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 8, backgroundColor: C.cardSolid, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  card: { backgroundColor: C.cardSolid, borderRadius: 16, padding: 14, gap: 6 },
  cardTitle: { fontSize: 15.5, fontWeight: '700', color: C.text },
  small: { fontSize: 12.5, color: C.sub2, lineHeight: 18 },
  summary: { fontSize: 14, color: C.text, lineHeight: 20 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 9 },
  badgeText: { fontSize: 11.5, fontWeight: '700' },
  bDone: { backgroundColor: '#E3F4EC' },
  bLive: { backgroundColor: '#E6EEFC' },
  bFail: { backgroundColor: '#FDE7E3' },
  qa: { backgroundColor: '#F6F4F1', borderRadius: 10, padding: 10, gap: 2 },
  q: { fontSize: 12.5, color: C.sub2 },
  a: { fontSize: 14, color: C.text, fontWeight: '500' },
  tr: { backgroundColor: '#F6F4F1', borderRadius: 10, padding: 10, maxHeight: 260 },
  trText: { fontSize: 12.5, color: C.sub2, lineHeight: 18 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  input: { backgroundColor: '#F6F4F1', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15.5, color: C.text },
  err: { color: C.dangerText, fontSize: 13, textAlign: 'center' },
  dark: { backgroundColor: C.ink, borderRadius: 22, height: 46, alignItems: 'center', justifyContent: 'center' },
  darkText: { color: '#fff', fontSize: 15, fontWeight: '600' },
});

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { dial, hhmm, REPORT_STATE_KO, ROLE_KO, tcsCommunities, tcsLink, tcsSettings, tcsStatus, tcsUnlink, TcsStatus, textMsg } from '../tcs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from './theme';

interface Props {
  visible: boolean;
  me: string | null;
  onClose: () => void;
  onLogin: () => void;
  /** 탭 화면으로 쓸 때: 모달 없이 그 자리에 그린다 */
  inline?: boolean;
}

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const shift = (date: string, d: number) => {
  const t = new Date(date + 'T12:00:00');
  t.setDate(t.getDate() + d);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};
const label = (date: string, dow: number) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}(${WD[dow]})`;

function Shell({ inline, visible, onClose, children }: { inline: boolean; visible: boolean; onClose: () => void; children: React.ReactNode }) {
  if (inline) return <View style={{ flex: 1, backgroundColor: C.bg }}>{children}</View>;
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {children}
    </Modal>
  );
}

export function TcsSheet({ visible, me, onClose, onLogin, inline }: Props) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(false);
  const [linked, setLinked] = useState<boolean | null>(null);
  const [alerts, setAlerts] = useState(true);
  const [st, setSt] = useState<TcsStatus | null>(null);
  const [date, setDate] = useState<string | undefined>(undefined);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [comms, setComms] = useState<{ id: string; name: string }[] | null>(null);

  const load = useCallback(async (d?: string) => {
    if (!me) return;
    setLoading(true);
    try {
      const r = await tcsStatus(d);
      setLinked(r.linked);
      if (r.alerts != null) setAlerts(r.alerts);
      setSt(r.status ?? null);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [me]);

  useEffect(() => {
    if (visible) {
      setDate(undefined);
      setComms(null);
      load();
    }
  }, [visible, load]);

  const link = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await tcsLink(code);
      setCode('');
      setLinked(true);
      setSt(r.status);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const move = (d: number) => {
    if (!st) return;
    const next = shift(st.date, d);
    setDate(next);
    load(next);
  };

  const pickCommunity = async () => {
    try {
      const r = await tcsCommunities();
      setComms(r.communities);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const unlink = () =>
    Alert.alert('TCS 연결 끊기', '제출 현황 알림도 멈춥니다. 다시 연결하려면 TCS에서 새 코드를 받아야 해요.', [
      { text: '취소', style: 'cancel' },
      {
        text: '끊기', style: 'destructive', onPress: async () => {
          await tcsUnlink().catch(() => {});
          setLinked(false);
          setSt(null);
        },
      },
    ]);

  const nudge = (name: string, what: string) => `${name}님, 오늘 ${what} 아직 안 올라와서 연락드려요. TCS 노트에 올려 주세요 🙏`;

  return (
    <Shell inline={!!inline} visible={visible} onClose={onClose}>
      <View style={[s.header, inline ? { paddingTop: insets.top + 14 } : null]}>
        <View style={{ width: 40 }} />
        <Text style={s.hTitle}>TCS 제출 현황</Text>
        {inline ? (
          <Pressable onPress={() => load(date)} hitSlop={10}>
            <Text style={s.link}>새로고침</Text>
          </Pressable>
        ) : (
          <Pressable onPress={onClose} hitSlop={10}>
            <Text style={s.link}>닫기</Text>
          </Pressable>
        )}
      </View>
      <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {!me ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>로그인하면 쓸 수 있어요</Text>
            <Text style={s.small}>TCS에 올라온 데일리보고서와 미팅 기록을 비서가 대신 확인해서, 안 낸 사람을 알려드려요.</Text>
            <Pressable style={s.dark} onPress={onLogin}>
              <Text style={s.darkText}>로그인</Text>
            </Pressable>
          </View>
        ) : linked === null ? (
          <ActivityIndicator style={{ marginTop: 40 }} />
        ) : !linked ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>TCS와 연결하기</Text>
            <Text style={s.small}>
              1. TCS → 내 정보 → 「🤝 IM Keeper 연결」을 누르세요.{'\n'}
              2. 나온 6자리 코드를 아래에 넣으세요. (10분 안에){'\n\n'}
              선교사님들은 아무것도 설치하지 않아요. 지금처럼 TCS 노트에 쓰면 비서가 확인합니다.
            </Text>
            <TextInput
              value={code}
              onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              keyboardType="number-pad"
              style={s.code}
              maxLength={6}
              placeholderTextColor="#C9C6C0"
            />
            {!!err && <Text style={s.err}>{err}</Text>}
            <Pressable style={[s.dark, (code.length !== 6 || busy) && { opacity: 0.4 }]} disabled={code.length !== 6 || busy} onPress={link}>
              <Text style={s.darkText}>{busy ? '연결 중…' : '연결'}</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={s.card}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={s.cardTitle}>{st?.community?.name ?? 'TCS'}</Text>
                  <Text style={s.small}>{st ? `${st.me.name} · ${ROLE_KO[st.me.role] ?? st.me.role}` : ''}</Text>
                </View>
                {st?.me.role === 'super_admin' && (
                  <Pressable onPress={pickCommunity} hitSlop={8}>
                    <Text style={s.link}>공동체 바꾸기</Text>
                  </Pressable>
                )}
              </View>
              {comms && (
                <View style={{ marginTop: 8, gap: 4 }}>
                  {comms.length === 0 && <Text style={s.small}>보고·기록 양식이 있는 공동체가 없어요</Text>}
                  {comms.map((c) => (
                    <Pressable key={c.id} style={s.pick} onPress={async () => {
                      setComms(null);
                      await tcsSettings({ community: c.id, communityName: c.name }).catch(() => {});
                      load(date);
                    }}>
                      <Text style={[s.rowText, c.id === st?.community?.id && { fontWeight: '700' }]}>{c.name}</Text>
                    </Pressable>
                  ))}
                </View>
              )}
              <View style={s.toggle}>
                <Text style={s.rowText}>마감·미팅 뒤 알림</Text>
                <Switch value={alerts} onValueChange={(v) => { setAlerts(v); tcsSettings({ alerts: v }).catch(() => {}); }} />
              </View>
            </View>

            {st && (
              <View style={s.dateBar}>
                <Pressable onPress={() => move(-1)} hitSlop={10}><Text style={s.link}>‹ 전날</Text></Pressable>
                <Text style={s.dateText}>{label(st.date, st.dow)}</Text>
                <Pressable onPress={() => move(1)} hitSlop={10}><Text style={s.link}>다음날 ›</Text></Pressable>
              </View>
            )}
            {loading && <ActivityIndicator />}
            {!!err && <Text style={s.err}>{err}</Text>}

            {st?.daily.map((d) => (
              <View key={d.id} style={s.card}>
                <Text style={s.cardTitle}>{d.icon} {d.name}</Text>
                <Text style={s.small}>마감 {d.due} · 제출 {d.wrote.length}명 · 미제출 {d.missing.length}명</Text>
                {d.missing.map((p) => (
                  <View key={p.id} style={s.row}>
                    <Text style={[s.mark, { color: C.coral }]}>✕</Text>
                    <Text style={s.rowText}>{p.name}</Text>
                    {p.phone ? (
                      <>
                        <Pressable style={s.btn} onPress={() => textMsg(p.phone!, nudge(p.name, d.name))}><Text style={s.btnText}>💬 문자</Text></Pressable>
                        <Pressable style={s.btn} onPress={() => dial(p.phone!)}><Text style={s.btnText}>📞 전화</Text></Pressable>
                      </>
                    ) : (
                      <Text style={s.small}>번호 없음</Text>
                    )}
                  </View>
                ))}
                {d.wrote.map((p) => (
                  <Pressable key={p.id} style={s.row} onPress={() => p.url && Linking.openURL(p.url).catch(() => {})}>
                    <Text style={[s.mark, { color: '#3C8D5A' }]}>✓</Text>
                    <Text style={s.rowText}>{p.name}</Text>
                    <Text style={s.small}>{p.at ? hhmm(p.at) : ''} 보기 ›</Text>
                  </Pressable>
                ))}
              </View>
            ))}

            {st?.reports?.map((r) => {
              const due = new Date(r.due);
              const overdue = due.getTime() < Date.now();
              const col = (x: string) => (x === 'submitted' ? '#3C8D5A' : x === 'late' ? '#B45309' : C.coral);
              return (
                <View key={r.id} style={s.card}>
                  <Text style={s.cardTitle}>📤 {r.title}</Text>
                  <Text style={s.small}>마감 {due.getMonth() + 1}/{due.getDate()} {hhmm(r.due)}{overdue ? ' · 마감 지남' : ''}</Text>
                  {r.mine && (
                    <Pressable style={s.row} onPress={() => r.mine?.url && Linking.openURL(r.mine.url).catch(() => {})}>
                      <Text style={[s.mark, { color: col(r.mine.status) }]}>{r.mine.status === 'none' || r.mine.status === 'draft' ? '✕' : '✓'}</Text>
                      <Text style={s.rowText}>내 보고 · {REPORT_STATE_KO[r.mine.status]}{r.mine.edited ? ' · 수정됨' : ''}</Text>
                    </Pressable>
                  )}
                  {r.who?.map((w) => (
                    <Pressable key={w.id} style={s.row} onPress={() => w.url && Linking.openURL(w.url).catch(() => {})}>
                      <Text style={[s.mark, { color: col(w.status) }]}>{w.status === 'none' || w.status === 'draft' ? '✕' : '✓'}</Text>
                      <Text style={s.rowText}>{w.name}</Text>
                      <Text style={s.small}>{REPORT_STATE_KO[w.status]}{w.edited ? ' · 수정됨' : ''}</Text>
                    </Pressable>
                  ))}
                </View>
              );
            })}

            {st && (
              <View style={s.card}>
                <Text style={s.cardTitle}>🗓 이날 미팅</Text>
                {!st.meetings.length && <Text style={s.small}>이 요일에는 정기 미팅이 없어요</Text>}
                {st.meetings.map((m) => (
                  <View key={m.id} style={{ paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={[s.mark, { color: m.records.length ? '#3C8D5A' : C.sub2 }]}>{m.records.length ? '✓' : '·'}</Text>
                      <Text style={s.rowText}>{m.name}</Text>
                      <Text style={s.small}>{m.start ?? '시간 미정'}</Text>
                    </View>
                    {m.records.length ? (
                      m.records.map((r, i) => (
                        <Pressable key={i} onPress={() => Linking.openURL(r.url).catch(() => {})}>
                          <Text style={[s.small, { marginLeft: 24 }]}>기록: {r.by} · {hhmm(r.at)} 보기 ›</Text>
                        </Pressable>
                      ))
                    ) : (
                      <Text style={[s.small, { marginLeft: 24 }]}>아직 기록이 없어요</Text>
                    )}
                  </View>
                ))}
              </View>
            )}

            <Pressable onPress={unlink} style={{ alignSelf: 'center', padding: 10 }}>
              <Text style={[s.small, { color: C.coral }]}>TCS 연결 끊기</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </Shell>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: C.bg },
  hTitle: { fontSize: 17, fontWeight: '700', color: C.text },
  link: { fontSize: 15, color: C.coral, fontWeight: '600' },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 14, gap: 4 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  small: { fontSize: 12.5, color: C.sub2, lineHeight: 18 },
  dark: { backgroundColor: C.ink, borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginTop: 10 },
  darkText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  code: { fontSize: 28, letterSpacing: 8, textAlign: 'center', paddingVertical: 10, marginTop: 10, borderRadius: 12, backgroundColor: C.bg, color: C.text, fontWeight: '700' },
  err: { color: C.coral, fontSize: 13, marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  rowText: { flex: 1, fontSize: 15, color: C.text },
  mark: { width: 16, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  btn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: C.bg },
  btnText: { fontSize: 12.5, color: C.text, fontWeight: '600' },
  toggle: { flexDirection: 'row', alignItems: 'center', marginTop: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  dateBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6 },
  dateText: { fontSize: 15, fontWeight: '700', color: C.text },
  pick: { paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: C.bg },
});

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { clearMemories, deleteMemory, listMemories, Memory } from '../memory';
import { C } from './theme';

interface Props {
  visible: boolean;
  loggedIn: boolean;
  /** 기억 기능 켜짐 */
  enabled: boolean;
  onToggle: (on: boolean) => void;
  onClose: () => void;
  onLogin: () => void;
}

const confirm = (msg: string, ok: () => void) => {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    if (window.confirm(msg)) ok();
    return;
  }
  Alert.alert(msg, undefined, [{ text: '취소', style: 'cancel' }, { text: '지우기', style: 'destructive', onPress: ok }]);
};

export function MemorySheet({ visible, loggedIn, enabled, onToggle, onClose, onLogin }: Props) {
  const [list, setList] = useState<Memory[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
      setList(await listMemories());
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (visible && loggedIn) load();
  }, [visible, loggedIn, load]);

  const remove = async (id: string) => {
    try {
      await deleteMemory(id);
      setList((l) => l.filter((m) => m.id !== id));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={s.header}>
          <View style={{ width: 40 }} />
          <Text style={s.title}>비서가 기억하는 것</Text>
          <Pressable onPress={onClose} hitSlop={10}><Text style={s.link}>완료</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
          <View style={s.card}>
            <View style={s.switchRow}>
              <Text style={[s.label, { flex: 1 }]}>대화에서 알게 된 것 기억하기</Text>
              <Switch value={enabled} onValueChange={onToggle} accessibilityLabel="비서 기억" />
            </View>
            <Text style={s.note}>
              하는 일, 일과 방식, 함께 일하는 사람처럼 오래 가는 사실만 기억해서 더 맞춤으로 도와요. 건강·재산·비밀번호 같은 민감한 정보는 저장하지 않아요. 끄면 새로 저장하지도, 답에 쓰지도 않아요(저장된 것은 아래에서 지울 수 있어요). 채팅에서 「그건 잊어줘」라고 해도 돼요.
            </Text>
          </View>
          {!loggedIn ? (
            <View style={s.card}>
              <Text style={s.note}>로그인하면 비서가 기억을 쌓아요.</Text>
              <Pressable onPress={onLogin} style={s.primary}><Text style={s.primaryText}>로그인하기</Text></Pressable>
            </View>
          ) : busy ? (
            <ActivityIndicator style={{ marginTop: 20 }} />
          ) : (
            <>
              {!!err && <Text style={[s.note, { color: C.danger }]}>{err}</Text>}
              {list.length === 0 ? (
                <Text style={[s.note, { textAlign: 'center', marginTop: 20 }]}>아직 기억하는 것이 없어요.{'\n'}예) 채팅에서 “나는 금요일 오전에 설교 준비를 해, 기억해줘”</Text>
              ) : (
                <View style={s.card}>
                  {list.map((m) => (
                    <View key={m.id} style={s.item}>
                      <Text style={s.fact}>{m.fact}</Text>
                      <Pressable onPress={() => remove(m.id)} hitSlop={8} accessibilityLabel="지우기">
                        <Text style={s.del}>지우기</Text>
                      </Pressable>
                    </View>
                  ))}
                  <Pressable onPress={() => confirm('기억을 모두 지울까요?', async () => { try { await clearMemories(list.map((m) => m.id)); setList([]); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } })} style={{ paddingTop: 12 }}>
                    <Text style={[s.del, { textAlign: 'center' }]}>모두 지우기</Text>
                  </Pressable>
                </View>
              )}
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, backgroundColor: C.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  title: { fontSize: 16, fontWeight: '700', color: C.text },
  link: { fontSize: 16, color: C.accent },
  card: { backgroundColor: C.card, borderRadius: 14, padding: 14, gap: 6 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  label: { fontSize: 15.5, fontWeight: '600', color: C.text },
  note: { fontSize: 13.5, lineHeight: 20, color: C.sub },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  fact: { flex: 1, fontSize: 15, lineHeight: 21, color: C.text },
  del: { fontSize: 14, color: C.danger, fontWeight: '600' },
  primary: { backgroundColor: C.ink, borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginTop: 8 },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});

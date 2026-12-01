import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { Place, Task } from '../types';
import { findAddress, hereNow, PLACES_OK, placePermission } from '../places';
import { Chip } from './Chip';
import { C } from './theme';

interface Props {
  visible: boolean;
  places: Place[];
  tasks: Task[];
  onChange: (places: Place[]) => void;
  onClose: () => void;
}

const RADII = [100, 200, 500];
const SUGGEST = ['집', '센터', '교회', '마트', '학교'];
const rid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

export function PlacesSheet({ visible, places, tasks, onChange, onClose }: Props) {
  const [name, setName] = useState('');
  const [addr, setAddr] = useState('');
  const [radius, setRadius] = useState(200);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const add = async (how: 'here' | 'addr') => {
    if (!name.trim()) return setMsg('장소 이름을 먼저 적어 주세요');
    setBusy(how);
    setMsg(null);
    try {
      const pos = how === 'here' ? await hereNow() : await findAddress(addr);
      if (!pos) {
        setMsg(how === 'here' ? '위치 권한이 필요해요 (설정 › IM Keeper › 위치)' : '주소를 찾지 못했어요');
        return;
      }
      onChange([...places, { id: rid(), name: name.trim(), lat: pos.lat, lng: pos.lng, radius }]);
      setName('');
      setAddr('');
      const perm = await placePermission(true);
      setMsg(
        perm === 'always'
          ? `저장했어요. 할 일에 '${name.trim()}'을 고르면 도착·출발 때 알려드려요.`
          : '저장했어요. 앱이 꺼져 있을 때도 알리려면 위치 권한을 "항상"으로 바꿔 주세요.',
      );
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={s.header}>
        <View style={{ width: 40 }} />
        <Text style={s.hTitle}>장소</Text>
        <Pressable onPress={onClose} hitSlop={10}>
          <Text style={s.link}>완료</Text>
        </Pressable>
      </View>
      <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Text style={s.lead}>장소를 저장해 두고 할 일에 고르면, 그곳에 도착하거나 떠날 때 알려드려요. 위치는 폰 안에서만 쓰고 서버로 보내지 않아요.</Text>

        {places.map((p) => {
          const n = tasks.filter((t) => t.placeId === p.id).length;
          return (
            <View key={p.id} style={s.row}>
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>📍 {p.name}</Text>
                <Text style={s.rowSub}>반경 {p.radius}m{n ? ` · 할 일 ${n}개` : ''}</Text>
              </View>
              <Pressable hitSlop={10} onPress={() => onChange(places.filter((x) => x.id !== p.id))}>
                <Text style={{ color: C.danger, fontSize: 14 }}>삭제</Text>
              </Pressable>
            </View>
          );
        })}

        <View style={s.card}>
          <Text style={s.cardTitle}>새 장소</Text>
          <TextInput value={name} onChangeText={setName} placeholder="이름 (예: 센터)" placeholderTextColor={C.sub} style={s.input} />
          <View style={s.wrap}>
            {SUGGEST.filter((x) => !places.some((p) => p.name === x)).map((x) => (
              <Chip key={x} small label={x} active={name === x} onPress={() => setName(x)} />
            ))}
          </View>
          <Text style={s.small}>알림 범위</Text>
          <View style={s.wrap}>
            {RADII.map((r) => (
              <Chip key={r} small label={`${r}m`} active={radius === r} onPress={() => setRadius(r)} />
            ))}
          </View>
          {PLACES_OK ? (
            <>
              <Pressable style={s.dark} onPress={() => add('here')} disabled={!!busy}>
                {busy === 'here' ? <ActivityIndicator color="#fff" /> : <Text style={s.darkText}>지금 있는 곳으로 저장</Text>}
              </Pressable>
              <Text style={[s.small, { textAlign: 'center' }]}>또는 주소로 찾기</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput value={addr} onChangeText={setAddr} placeholder="예) 408 E 24th St, Bryan, TX" placeholderTextColor={C.sub} style={[s.input, { flex: 1 }]} />
                <Pressable style={[s.light]} onPress={() => add('addr')} disabled={!!busy || !addr.trim()}>
                  {busy === 'addr' ? <ActivityIndicator /> : <Text style={s.lightText}>찾기</Text>}
                </Pressable>
              </View>
            </>
          ) : (
            <Text style={s.small}>장소 저장과 알림은 아이폰 앱에서 할 수 있어요. 아이폰에서 저장한 장소는 여기서도 할 일에 고를 수 있어요.</Text>
          )}
          {!!msg && <Text style={[s.small, { color: C.accent }]}>{msg}</Text>}
        </View>
      </ScrollView>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, backgroundColor: C.cardSolid, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  hTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  link: { fontSize: 16, color: C.accent, fontWeight: '600' },
  lead: { fontSize: 13.5, color: C.sub2, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.cardSolid, borderRadius: 14, padding: 14 },
  rowTitle: { fontSize: 15.5, fontWeight: '600', color: C.text },
  rowSub: { fontSize: 12.5, color: C.sub, marginTop: 2 },
  card: { backgroundColor: C.cardSolid, borderRadius: 18, padding: 14, gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  input: { backgroundColor: '#F6F4F1', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15.5, color: C.text },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  small: { fontSize: 12.5, color: C.sub2, lineHeight: 18 },
  dark: { backgroundColor: C.ink, borderRadius: 22, height: 46, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  darkText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  light: { backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line },
  lightText: { fontSize: 15, fontWeight: '600', color: C.text },
});

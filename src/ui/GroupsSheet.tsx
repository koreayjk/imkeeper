import React, { useState } from 'react';
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Group, Task } from '../types';
import { COLORS, uid } from '../store';
import { C } from './theme';

interface Props {
  visible: boolean;
  groups: Group[];
  tasks: Task[];
  setGroups: (fn: (g: Group[]) => Group[]) => void;
  removeGroup: (id: string) => void;
  onClose: () => void;
}

export function GroupsSheet({ visible, groups, tasks, setGroups, removeGroup, onClose }: Props) {
  const [name, setName] = useState('');

  const add = () => {
    const n = name.trim();
    if (!n) return;
    setGroups((g) => [...g, { id: uid(), name: n, color: COLORS[g.length % COLORS.length] }]);
    setName('');
  };

  const rename = (id: string, n: string) => setGroups((gs) => gs.map((g) => (g.id === id ? { ...g, name: n } : g)));
  const nextColor = (id: string) =>
    setGroups((gs) => gs.map((g) => (g.id === id ? { ...g, color: COLORS[(COLORS.indexOf(g.color) + 1) % COLORS.length] } : g)));

  const del = (g: Group) => {
    if (groups.length <= 1) return;
    if (g.spaceId) {
      const m = `'${g.name}'은 함께 쓰는 목록이에요. 팀 화면에서 '나가기'로 정리해 주세요.`;
      if (Platform.OS === 'web') return typeof window !== 'undefined' && window.alert(m);
      return Alert.alert('함께 쓰는 목록', m);
    }
    const count = tasks.filter((t) => t.groupId === g.id).length;
    const msg = count ? `할 일 ${count}개는 '${groups.find((x) => x.id !== g.id)?.name}'(으)로 옮겨져요.` : '';
    if (Platform.OS === 'web') return removeGroup(g.id);
    Alert.alert(`'${g.name}' 그룹 삭제`, msg, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => removeGroup(g.id) },
    ]);
  };

  const move = (i: number, dir: -1 | 1) =>
    setGroups((gs) => {
      const j = i + dir;
      if (j < 0 || j >= gs.length) return gs;
      const copy = [...gs];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={s.header}>
        <View style={{ width: 40 }} />
        <Text style={s.headerTitle}>그룹 관리</Text>
        <Pressable onPress={onClose} hitSlop={10}>
          <Text style={s.headerBtn}>완료</Text>
        </Pressable>
      </View>
      <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
        {groups.map((g, i) => (
          <View key={g.id} style={s.row}>
            <Pressable onPress={() => nextColor(g.id)} hitSlop={8} style={[s.color, { backgroundColor: g.color }]} />
            <TextInput value={g.name} onChangeText={(t) => rename(g.id, t)} style={s.name} />
            <Text style={s.count}>{tasks.filter((t) => t.groupId === g.id).length}</Text>
            <Pressable onPress={() => move(i, -1)} hitSlop={6}><Text style={s.icon}>↑</Text></Pressable>
            <Pressable onPress={() => move(i, 1)} hitSlop={6}><Text style={s.icon}>↓</Text></Pressable>
            <Pressable onPress={() => del(g)} hitSlop={6}><Text style={[s.icon, { color: C.danger }]}>✕</Text></Pressable>
          </View>
        ))}
        <View style={[s.row, { marginTop: 12 }]}>
          <TextInput value={name} onChangeText={setName} placeholder="새 그룹 이름" placeholderTextColor={C.sub} style={s.name} onSubmitEditing={add} returnKeyType="done" />
          <Pressable onPress={add}><Text style={[s.headerBtn, { fontWeight: '700' }]}>추가</Text></Pressable>
        </View>
        <Text style={s.tip}>색 동그라미를 누르면 색이 바뀌어요. 할 일을 적을 때 “#그룹이름”을 붙이면 바로 그 그룹으로 들어가요.</Text>
      </ScrollView>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, backgroundColor: C.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  headerTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  headerBtn: { fontSize: 16, color: C.accent },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8, gap: 12 },
  color: { width: 22, height: 22, borderRadius: 11 },
  name: { flex: 1, fontSize: 16, color: C.text, paddingVertical: 4 },
  count: { fontSize: 13, color: C.sub },
  icon: { fontSize: 17, color: C.sub, paddingHorizontal: 2 },
  tip: { fontSize: 12.5, color: C.sub, marginTop: 14, lineHeight: 18 },
});

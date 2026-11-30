import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Draft, Group } from '../types';
import { parseQuick } from '../parse';
import { repeatLabel } from '../logic';
import { fmtDay, fmtHHMM, parseDateKey } from '../dates';
import { Chip } from './Chip';
import { C } from './theme';

interface Props {
  groups: Group[];
  defaultGroupId: string;
  now: number;
  onAdd: (d: Draft) => void;
  onMore: (d: Draft) => void;
  onAi: (text: string) => void;
}

function matchGroup(groups: Group[], name?: string): string | undefined {
  if (!name) return undefined;
  const n = name.toLowerCase();
  return groups.find((g) => g.name.toLowerCase() === n || g.name.toLowerCase().startsWith(n) || n.startsWith(g.name.toLowerCase()))?.id;
}

export function QuickAdd({ groups, defaultGroupId, now, onAdd, onMore, onAi }: Props) {
  const [text, setText] = useState('');
  const [groupPick, setGroupPick] = useState<string | null>(null);
  const [strongPick, setStrongPick] = useState<boolean | null>(null);

  const parsed = useMemo(() => parseQuick(text, now), [text, now]);
  const groupId = groupPick ?? matchGroup(groups, parsed.groupName) ?? defaultGroupId;
  const strong = strongPick ?? parsed.strong;

  const draft: Draft = {
    title: parsed.title,
    groupId,
    repeat: parsed.repeat,
    date: parsed.date,
    time: parsed.time,
    weekdays: parsed.weekdays,
    weekday: parsed.weekday,
    monthDay: parsed.monthDay,
    strength: strong ? 'strong' : 'normal',
  };

  const when =
    draft.repeat === 'once'
      ? draft.date
        ? `📅 ${fmtDay(parseDateKey(draft.date), now)}${draft.time ? ' ' + fmtHHMM(draft.time) : ''}`
        : '📅 날짜 없음'
      : `🔁 ${repeatLabel(draft)}${draft.time ? ' ' + fmtHHMM(draft.time) : ''}`;

  const reset = () => {
    setText('');
    setGroupPick(null);
    setStrongPick(null);
  };

  const submit = () => {
    if (!text.trim()) return;
    onAdd(draft);
    reset();
  };

  const open = text.trim().length > 0;

  return (
    <View style={s.wrap}>
      {open && (
        <View style={s.preview}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always">
            {groups.map((g) => (
              <Chip key={g.id} small label={g.name} active={g.id === groupId} color={g.color} onPress={() => setGroupPick(g.id)} />
            ))}
          </ScrollView>
          <View style={s.row}>
            <Chip small label={when} onPress={() => { onMore(draft); reset(); }} />
            <Chip small label={strong ? '🔔 강하게' : '🔔 보통'} active={strong} color={C.danger} onPress={() => setStrongPick(!strong)} />
            <Chip small label="⋯ 자세히" onPress={() => { onMore(draft); reset(); }} />
            <Chip small label="✨ 비서에게" onPress={() => { onAi(text); reset(); }} />
          </View>
        </View>
      )}
      <View style={s.bar}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="할 일 적기  예) 내일 3시 학부모 미팅"
          placeholderTextColor={C.sub}
          style={s.input}
          returnKeyType="done"
          submitBehavior="submit"
          onSubmitEditing={submit}
        />
        <Pressable onPress={submit} style={[s.send, !open && { opacity: 0.35 }]} disabled={!open}>
          <Text style={s.sendText}>＋</Text>
        </Pressable>
      </View>
      {!open && <Text style={s.hint}>“매일”, “매주 금요일”, “평일 9시”, “#사역”, 끝에 “!”는 강한 알림</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { backgroundColor: C.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6 },
  preview: { marginBottom: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, backgroundColor: C.bg, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 11, fontSize: 16, color: C.text },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  sendText: { color: '#fff', fontSize: 24, fontWeight: '700', marginTop: -2 },
  hint: { fontSize: 11.5, color: C.sub, textAlign: 'center', marginTop: 6 },
});

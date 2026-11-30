import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Group, Task } from '../types';
import { Bucket, Occ, repeatLabel, whenLabel } from '../logic';
import { C } from './theme';

interface Props {
  task: Task;
  occ: Occ | null;
  bucket: Bucket;
  group?: Group;
  now: number;
  onToggle: () => void;
  onOpen: () => void;
}

export function TaskRow({ task, occ, bucket, group, now, onToggle, onOpen }: Props) {
  const done = bucket === 'done';
  const overdue = bucket === 'overdue';
  const rep = repeatLabel(task);
  const when = whenLabel(task, occ, now);
  const color = group?.color ?? C.sub;

  return (
    <Pressable onPress={onOpen} style={({ pressed }) => [s.row, overdue && s.rowOverdue, pressed && { opacity: 0.6 }]}>
      <Pressable onPress={onToggle} hitSlop={12} style={[s.check, { borderColor: overdue ? C.danger : color }, done && { backgroundColor: color }]}>
        {done && <Text style={s.checkMark}>✓</Text>}
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text style={[s.title, done && s.titleDone]} numberOfLines={2}>
          {task.title}
        </Text>
        <View style={s.meta}>
          <View style={[s.dot, { backgroundColor: color }]} />
          <Text style={s.metaText}>{group?.name ?? ''}</Text>
          {!!when && <Text style={[s.metaText, overdue && { color: C.danger, fontWeight: '600' }]}>· {when}</Text>}
          {!!rep && <Text style={s.metaText}>· 🔁 {rep}</Text>}
          {task.strength === 'strong' && <Text style={s.metaText}>· 🔔강</Text>}
        </View>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: C.card,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  rowOverdue: { backgroundColor: C.warnBg },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  checkMark: { color: '#fff', fontWeight: '800', fontSize: 14 },
  title: { fontSize: 16, color: C.text, fontWeight: '500' },
  titleDone: { color: C.sub, textDecorationLine: 'line-through' },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 3, gap: 4 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  metaText: { fontSize: 12.5, color: C.sub },
});

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Group, Task } from '../types';
import { Bucket, Occ, repeatLabel, whenLabel } from '../logic';
import { Icon } from './Icon';
import { C, R } from './theme';

interface Props {
  task: Task;
  occ: Occ | null;
  bucket: Bucket;
  group?: Group;
  now: number;
  /** 함께 쓰는 목록에서 맡은 사람 이름 */
  who?: string;
  onToggle: () => void;
  onOpen: () => void;
  /** 하위 항목 체크 */
  onSub?: (subId: string) => void;
}

export function TaskRow({ task, occ, bucket, group, now, who, onToggle, onOpen, onSub }: Props) {
  const [open, setOpen] = useState(false);
  const subs = task.subtasks ?? [];
  const subDone = task.subDone?.[occ?.key ?? 'any'] ?? [];
  const subCount = subs.filter((x) => subDone.includes(x.id)).length;
  const done = bucket === 'done';
  const overdue = bucket === 'overdue';
  const rep = repeatLabel(task);
  const when = whenLabel(task, occ, now);
  const color = group?.color ?? C.sub;
  const ring = overdue ? C.danger : color;

  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [s.row, overdue && s.rowOverdue, done && s.rowDone, pressed && { opacity: 0.7 }]}
    >
      <Pressable
        onPress={onToggle}
        hitSlop={12}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel={done ? '완료 취소' : '완료'}
        style={[s.check, { borderColor: ring }, done && { backgroundColor: ring }, open && { alignSelf: 'flex-start', marginTop: 1 }]}
      >
        {done && <Icon name="check" size={14} color="#fff" strokeWidth={2.6} />}
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text style={[s.title, done && s.titleDone]} numberOfLines={2}>
          {task.urgent && !done ? <Text style={s.flag}>🚩 </Text> : null}
          {task.title}
        </Text>
        <View style={s.meta}>
          <View style={[s.dot, { backgroundColor: color }]} />
          <Text style={s.metaText}>{group?.name ?? ''}</Text>
          {!!when && <Text style={[s.metaText, overdue && s.metaOverdue]}>· {when}</Text>}
          {!!rep && <Text style={s.metaText}>· {rep}</Text>}
          {task.strength === 'strong' && <Text style={s.metaText}>· 강한 알림</Text>}
          {!!who && <Text style={[s.metaText, s.who]}>· 👤 {who}</Text>}
          {!!task.placeId && <Text style={s.metaText}>· 📍</Text>}
          {(task.links?.length ?? 0) + (task.files?.length ?? 0) > 0 && <Text style={s.metaText}>· 📎 {(task.links?.length ?? 0) + (task.files?.length ?? 0)}</Text>}
          {(task.early?.length ?? 0) > 0 && <Text style={s.metaText}>· ⏳</Text>}
        </View>
        {subs.length > 0 && (
          <Pressable onPress={() => setOpen(!open)} hitSlop={6} style={s.subToggle} accessibilityRole="button" accessibilityLabel={`하위 항목 ${subCount}/${subs.length} ${open ? '접기' : '펼치기'}`}>
            <View style={s.bar}>
              <View style={[s.barFill, { width: `${(subCount / subs.length) * 100}%`, backgroundColor: color }]} />
            </View>
            <Text style={s.subCount}>{subCount}/{subs.length} {open ? '▾' : '▸'}</Text>
          </Pressable>
        )}
        {open &&
          subs.map((st) => {
            const on = subDone.includes(st.id);
            return (
              <Pressable key={st.id} onPress={() => onSub?.(st.id)} style={s.sub} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                <View style={[s.subBox, { borderColor: color }, on && { backgroundColor: color }]}>
                  {on && <Icon name="check" size={10} color="#fff" strokeWidth={3} />}
                </View>
                <Text style={[s.subText, on && s.titleDone]} numberOfLines={2}>{st.title}</Text>
              </Pressable>
            );
          })}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: C.cardSolid,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: R.row,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  rowOverdue: { backgroundColor: C.warnBg },
  rowDone: { backgroundColor: 'rgba(255,255,255,0.55)' },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  flag: { color: '#D9483B' },
  subToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 7 },
  bar: { flex: 1, maxWidth: 120, height: 5, borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.07)', overflow: 'hidden' },
  barFill: { height: 5, borderRadius: 3 },
  subCount: { fontSize: 12, color: C.sub2, fontWeight: '600' },
  sub: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 6 },
  subBox: { width: 17, height: 17, borderRadius: 5, borderWidth: 1.6, alignItems: 'center', justifyContent: 'center' },
  subText: { flex: 1, fontSize: 14, color: C.text },
  title: { fontSize: 15.5, color: C.text, fontWeight: '500' },
  titleDone: { color: C.sub, textDecorationLine: 'line-through' },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 3, gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  metaText: { fontSize: 12.5, color: C.sub },
  who: { color: '#0E7490', fontWeight: '600' },
  metaOverdue: { color: C.dangerText, fontWeight: '600' },
});

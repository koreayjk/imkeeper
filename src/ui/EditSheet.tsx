import React, { useEffect, useState } from 'react';
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Draft, Group, Repeat } from '../types';
import { addDays, dateKey, fmtDay, fmtHHMM, parseDateKey, startOfDay, toHHMM, WD, weekStart } from '../dates';
import { Chip } from './Chip';
import { C } from './theme';

interface Props {
  draft: Draft | null;
  groups: Group[];
  now: number;
  onSave: (d: Draft) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

const REPEATS: { v: Repeat; label: string }[] = [
  { v: 'once', label: '한 번' },
  { v: 'daily', label: '매일' },
  { v: 'weekly', label: '매주' },
  { v: 'monthly', label: '매월' },
];
const WD_ORDER = [1, 2, 3, 4, 5, 6, 0];
const TIME_PRESETS = ['09:00', '12:00', '15:00', '18:00', '21:00'];

export function EditSheet({ draft, groups, now, onSave, onDelete, onClose }: Props) {
  const [d, setD] = useState<Draft | null>(draft);
  const [picker, setPicker] = useState<null | 'date' | 'time'>(null);
  useEffect(() => {
    setD(draft);
    setPicker(null);
  }, [draft]);
  if (!d) return null;

  const set = (p: Partial<Draft>) => setD({ ...d, ...p });
  const today = startOfDay(now);
  const dateOpts = [
    { label: '오늘', v: dateKey(today) },
    { label: '내일', v: dateKey(addDays(today, 1)) },
    { label: '모레', v: dateKey(addDays(today, 2)) },
    { label: '다음주 월', v: dateKey(addDays(weekStart(now), 7)) },
  ];

  const pickerValue = () => {
    const base = d.date ? parseDateKey(d.date) : today;
    const dt = new Date(base);
    if (d.time) {
      const [h, m] = d.time.split(':').map(Number);
      dt.setHours(h, m);
    } else dt.setHours(9, 0);
    return dt;
  };

  const save = () => {
    if (!d.title.trim()) return Alert.alert('할 일 이름을 적어주세요');
    onSave({ ...d, title: d.title.trim() });
  };

  const confirmDelete = () => {
    if (!d.id || !onDelete) return;
    const id = d.id;
    if (Platform.OS === 'web') return onDelete(id);
    Alert.alert('삭제할까요?', d.title, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => onDelete(id) },
    ]);
  };

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={s.header}>
        <Pressable onPress={onClose} hitSlop={10}>
          <Text style={s.headerBtn}>취소</Text>
        </Pressable>
        <Text style={s.headerTitle}>{d.id ? '할 일 수정' : '새 할 일'}</Text>
        <Pressable onPress={save} hitSlop={10}>
          <Text style={[s.headerBtn, { fontWeight: '700' }]}>저장</Text>
        </Pressable>
      </View>

      <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <TextInput value={d.title} onChangeText={(title) => set({ title })} placeholder="무엇을 해야 하나요?" style={s.titleInput} placeholderTextColor={C.sub} autoFocus={!d.id && !d.title} />

        <Text style={s.label}>그룹</Text>
        <View style={s.wrap}>
          {groups.map((g) => (
            <Chip key={g.id} label={g.name} active={d.groupId === g.id} color={g.color} onPress={() => set({ groupId: g.id })} />
          ))}
        </View>

        <Text style={s.label}>반복</Text>
        <View style={s.wrap}>
          {REPEATS.map((r) => (
            <Chip
              key={r.v}
              label={r.label}
              active={d.repeat === r.v}
              onPress={() =>
                set({
                  repeat: r.v,
                  weekday: r.v === 'weekly' ? d.weekday ?? new Date(now).getDay() : d.weekday,
                  monthDay: r.v === 'monthly' ? d.monthDay ?? new Date(now).getDate() : d.monthDay,
                })
              }
            />
          ))}
        </View>

        {d.repeat === 'daily' && (
          <>
            <Text style={s.sub}>요일 (안 고르면 매일)</Text>
            <View style={s.wrap}>
              {WD_ORDER.map((w) => {
                const on = (d.weekdays ?? []).includes(w);
                return (
                  <Chip
                    key={w}
                    small
                    label={WD[w]}
                    active={on}
                    onPress={() => set({ weekdays: on ? (d.weekdays ?? []).filter((x) => x !== w) : [...(d.weekdays ?? []), w] })}
                  />
                );
              })}
              <Chip small label="평일" onPress={() => set({ weekdays: [1, 2, 3, 4, 5] })} />
            </View>
          </>
        )}

        {d.repeat === 'weekly' && (
          <>
            <Text style={s.sub}>마감 요일 (그 주 안에 하면 완료)</Text>
            <View style={s.wrap}>
              {WD_ORDER.map((w) => (
                <Chip key={w} small label={WD[w]} active={d.weekday === w} onPress={() => set({ weekday: w })} />
              ))}
            </View>
          </>
        )}

        {d.repeat === 'monthly' && (
          <>
            <Text style={s.sub}>마감일 (그 달 안에 하면 완료)</Text>
            <View style={[s.wrap, { alignItems: 'center' }]}>
              <Chip label="－" onPress={() => set({ monthDay: Math.max(1, (d.monthDay ?? 1) - 1) })} />
              <Text style={s.big}>매월 {d.monthDay ?? 1}일</Text>
              <Chip label="＋" onPress={() => set({ monthDay: Math.min(31, (d.monthDay ?? 1) + 1) })} />
            </View>
          </>
        )}

        {d.repeat === 'once' && (
          <>
            <Text style={s.label}>날짜</Text>
            <View style={s.wrap}>
              <Chip label="없음" active={!d.date} onPress={() => set({ date: undefined })} />
              {dateOpts.map((o) => (
                <Chip key={o.label} label={o.label} active={d.date === o.v} onPress={() => set({ date: o.v })} />
              ))}
              <Chip
                label={d.date && !dateOpts.some((o) => o.v === d.date) ? fmtDay(parseDateKey(d.date), now) : '📅 선택'}
                active={!!d.date && !dateOpts.some((o) => o.v === d.date)}
                onPress={() => setPicker(picker === 'date' ? null : 'date')}
              />
            </View>
          </>
        )}

        <Text style={s.label}>시간</Text>
        <View style={s.wrap}>
          <Chip label={d.repeat === 'once' && !d.date ? '없음' : '하루 종일'} active={!d.time} onPress={() => set({ time: undefined })} />
          {TIME_PRESETS.map((t) => (
            <Chip key={t} label={fmtHHMM(t)} active={d.time === t} onPress={() => set({ time: t, date: d.repeat === 'once' && !d.date ? dateKey(today) : d.date })} />
          ))}
          <Chip
            label={d.time && !TIME_PRESETS.includes(d.time) ? fmtHHMM(d.time) : '🕘 선택'}
            active={!!d.time && !TIME_PRESETS.includes(d.time)}
            onPress={() => setPicker(picker === 'time' ? null : 'time')}
          />
        </View>
        {!d.time && <Text style={s.sub}>시간이 없으면 그날 아침 9시에 알려드려요</Text>}

        {picker && Platform.OS !== 'web' && (
          <DateTimePicker
            value={pickerValue()}
            mode={picker}
            display={Platform.OS === 'ios' ? (picker === 'date' ? 'inline' : 'spinner') : 'default'}
            locale="ko-KR"
            minuteInterval={5}
            onChange={(e, v) => {
              if (Platform.OS === 'android') setPicker(null);
              if (e.type !== 'set' || !v) return;
              if (picker === 'date') set({ date: dateKey(v.getTime()) });
              else set({ time: toHHMM(v.getHours(), v.getMinutes()), date: d.repeat === 'once' && !d.date ? dateKey(today) : d.date });
            }}
          />
        )}
        {picker && Platform.OS === 'web' && (
          <TextInput
            style={s.titleInput}
            placeholder={picker === 'date' ? 'YYYY-MM-DD' : 'HH:MM'}
            onSubmitEditing={(e) => {
              const v = e.nativeEvent.text.trim();
              if (picker === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(v)) set({ date: v });
              if (picker === 'time' && /^\d{2}:\d{2}$/.test(v)) set({ time: v });
              setPicker(null);
            }}
          />
        )}

        <Text style={s.label}>알림 강도</Text>
        <View style={s.wrap}>
          <Chip label="🔔 보통" active={d.strength === 'normal'} onPress={() => set({ strength: 'normal' })} />
          <Chip label="🚨 강하게" active={d.strength === 'strong'} color={C.danger} onPress={() => set({ strength: 'strong' })} />
        </View>
        <Text style={s.sub}>
          {d.strength === 'strong'
            ? '30분 전 + 정시 알림, 완료할 때까지 30분마다 다시 알림 (6시간 뒤부터는 2시간마다). 집중 모드에서도 울려요.'
            : '정시 알림, 안 하면 2시간마다 3번 더 알려드려요.'}
        </Text>

        <Text style={s.label}>메모</Text>
        <TextInput value={d.note ?? ''} onChangeText={(note) => set({ note })} placeholder="(선택)" multiline style={[s.titleInput, { minHeight: 70, fontSize: 15 }]} placeholderTextColor={C.sub} />

        {d.id && onDelete && (
          <Pressable onPress={confirmDelete} style={s.delete}>
            <Text style={{ color: C.danger, fontWeight: '600', fontSize: 15 }}>삭제</Text>
          </Pressable>
        )}
      </ScrollView>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, backgroundColor: C.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  headerTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  headerBtn: { fontSize: 16, color: C.accent },
  titleInput: { backgroundColor: C.card, borderRadius: 12, padding: 14, fontSize: 18, color: C.text },
  label: { fontSize: 13, fontWeight: '700', color: C.sub, marginTop: 22, marginBottom: 8 },
  sub: { fontSize: 12.5, color: C.sub, marginBottom: 6 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  big: { fontSize: 17, fontWeight: '700', color: C.text, marginRight: 8, marginBottom: 8 },
  delete: { marginTop: 30, backgroundColor: C.card, borderRadius: 12, padding: 14, alignItems: 'center' },
});

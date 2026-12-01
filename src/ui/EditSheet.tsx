import React, { useEffect, useState } from 'react';
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Draft, EARLY_OPTIONS, Group, Member, Place, Repeat } from '../types';
import { fileSize, linkLabel, normalizeUrl, openFile, openLink, pickAndUpload } from '../attach';
import { addTaskToCalendar, CALENDAR_OK } from '../calendar';
import { PLACES_OK } from '../places';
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
  members?: Member[];
  me?: string | null;
  places?: Place[];
  onManagePlaces?: () => void;
  /** 비서가 전화로 물어보기 */
  onCall?: (d: Draft) => void;
  /** 이 화면 위에 띄울 다른 시트 (iOS는 모달 위에 모달을 그 안에서 띄워야 함) */
  children?: React.ReactNode;
}

const REPEATS: { v: Repeat; label: string }[] = [
  { v: 'once', label: '한 번' },
  { v: 'daily', label: '매일' },
  { v: 'weekly', label: '매주' },
  { v: 'monthly', label: '매월' },
];
const WD_ORDER = [1, 2, 3, 4, 5, 6, 0];
const TIME_PRESETS = ['09:00', '12:00', '15:00', '18:00', '21:00'];

export function EditSheet({ draft, groups, now, onSave, onDelete, onClose, members = [], me = null, places = [], onManagePlaces, onCall, children }: Props) {
  const [d, setD] = useState<Draft | null>(draft);
  const [picker, setPicker] = useState<null | 'date' | 'time'>(null);
  const [linkInput, setLinkInput] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [subInput, setSubInput] = useState('');
  useEffect(() => {
    setD(draft);
    setPicker(null);
    setLinkInput('');
    setMsg(null);
    setSubInput('');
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
    // 적어 두고 엔터를 안 누른 하위 항목도 함께 저장
    const pending = subInput.trim();
    const subtasks = [...(d.subtasks ?? []), ...(pending ? [{ id: Math.random().toString(36).slice(2, 10), title: pending }] : [])]
      .map((x) => ({ ...x, title: x.title.trim() }))
      .filter((x) => x.title);
    onSave({ ...d, title: d.title.trim(), subtasks: subtasks.length ? subtasks : undefined });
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

        <Pressable onPress={() => set({ urgent: !d.urgent })} style={[s.urgent, d.urgent && s.urgentOn]} accessibilityRole="switch" accessibilityState={{ checked: !!d.urgent }}>
          <Text style={[s.urgentText, d.urgent && { color: '#fff' }]}>🚩 긴급</Text>
          <Text style={[s.sub, { marginTop: 0, flex: 1 }, d.urgent && { color: 'rgba(255,255,255,0.85)' }]}>
            {d.urgent ? '긴급 모아보기에 보이고, 끝낼 때까지 계속 알려요' : '꼭 오늘 챙겨야 하는 일이면 켜세요'}
          </Text>
        </Pressable>

        <Text style={s.label}>하위 항목</Text>
        {(d.subtasks ?? []).map((st, i) => (
          <View key={st.id} style={s.subRow}>
            <Text style={s.subDot}>☐</Text>
            <TextInput
              value={st.title}
              onChangeText={(title) => set({ subtasks: (d.subtasks ?? []).map((x) => (x.id === st.id ? { ...x, title } : x)) })}
              style={s.subInput}
            />
            <Pressable hitSlop={8} onPress={() => set({ subtasks: (d.subtasks ?? []).filter((x) => x.id !== st.id) })} accessibilityLabel={`${i + 1}번째 하위 항목 지우기`}>
              <Text style={s.subDel}>✕</Text>
            </Pressable>
          </View>
        ))}
        <View style={s.subRow}>
          <Text style={[s.subDot, { color: C.sub }]}>＋</Text>
          <TextInput
            value={subInput}
            onChangeText={setSubInput}
            placeholder="하위 항목 추가 (예: 장소 예약)"
            placeholderTextColor={C.sub}
            style={s.subInput}
            returnKeyType="done"
            submitBehavior="submit"
            onSubmitEditing={() => {
              const t = subInput.trim();
              if (!t) return;
              set({ subtasks: [...(d.subtasks ?? []), { id: Math.random().toString(36).slice(2, 10), title: t }] });
              setSubInput('');
            }}
          />
        </View>

        <Text style={s.label}>그룹</Text>
        <View style={s.wrap}>
          {groups.map((g) => (
            <Chip key={g.id} label={g.name} active={d.groupId === g.id} color={g.color} onPress={() => set({ groupId: g.id })} />
          ))}
        </View>

        {(() => {
          const spaceId = groups.find((g) => g.id === d.groupId)?.spaceId;
          if (!spaceId) return null;
          const people = members.filter((m) => m.spaceId === spaceId);
          return (
            <>
              <Text style={s.label}>맡길 사람</Text>
              <View style={s.wrap}>
                <Chip label="누구나" active={!d.assignee} onPress={() => set({ assignee: undefined })} />
                {people.map((m) => (
                  <Chip key={m.userId} label={m.userId === me ? '나' : m.name || '이름 없음'} active={d.assignee === m.userId} color="#0E7490" onPress={() => set({ assignee: m.userId })} />
                ))}
              </View>
              <Text style={s.sub}>
                {d.assignee && d.assignee !== me
                  ? '맡은 사람에게 바로 알림이 가고, 알림·재알림도 그 사람 폰에서 울려요. 끝내면 알려드려요.'
                  : people.length < 2
                    ? '팀 화면에서 초대 코드를 보내면 함께 쓸 수 있어요.'
                    : '누구나: 목록의 모두에게 보이고 알림이 가요.'}
              </Text>
            </>
          );
        })()}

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

        <Text style={s.label}>미리 알림</Text>
        <View style={s.wrap}>
          {EARLY_OPTIONS.map((o) => {
            const on = (d.early ?? []).includes(o.m);
            return (
              <Chip
                key={o.m}
                label={`⏳ ${o.label}`}
                active={on}
                onPress={() => {
                  const next = on ? (d.early ?? []).filter((x) => x !== o.m) : [...(d.early ?? []), o.m].sort((a, b) => a - b);
                  set({ early: next.length ? next : undefined });
                }}
              />
            );
          })}
        </View>
        <Text style={s.sub}>
          {(d.early ?? []).length
            ? `마감 ${(d.early ?? []).map((m) => EARLY_OPTIONS.find((o) => o.m === m)?.label ?? `${m}분 전`).join(' · ')}에 한 번 더 알려드려요${d.time ? '' : ' (시간이 없는 일은 그날 아침 알림 기준)'}.`
            : '마감 전에 한 번 더 알려 줄 때를 고르세요. 여러 개 골라도 돼요.'}
        </Text>

        <Text style={s.label}>메모</Text>
        <TextInput value={d.note ?? ''} onChangeText={(note) => set({ note })} placeholder="(선택)" multiline style={[s.titleInput, { minHeight: 70, fontSize: 15 }]} placeholderTextColor={C.sub} />

        <Text style={s.label}>장소 알림</Text>
        <View style={s.wrap}>
          <Chip label="없음" active={!d.placeId} onPress={() => set({ placeId: undefined, placeWhen: undefined })} />
          {places.map((pl) => (
            <Chip key={pl.id} label={`📍 ${pl.name}`} active={d.placeId === pl.id} color="#0E7490" onPress={() => set({ placeId: pl.id, placeWhen: d.placeWhen ?? 'arrive' })} />
          ))}
          {onManagePlaces && <Chip label={places.length ? '장소 관리' : '＋ 장소 저장하기'} onPress={onManagePlaces} />}
        </View>
        {!!d.placeId && (
          <View style={s.wrap}>
            <Chip small label="도착하면" active={(d.placeWhen ?? 'arrive') === 'arrive'} onPress={() => set({ placeWhen: 'arrive' })} />
            <Chip small label="떠날 때" active={d.placeWhen === 'leave'} onPress={() => set({ placeWhen: 'leave' })} />
          </View>
        )}
        <Text style={s.sub}>
          {d.placeId
            ? `${places.find((x) => x.id === d.placeId)?.name ?? '그 장소'}에 ${d.placeWhen === 'leave' ? '떠날 때' : '도착하면'} 알려드려요.${PLACES_OK ? '' : ' (아이폰 앱에서 울려요)'}`
            : '예) 마트에 도착하면 장보기, 센터를 떠날 때 열쇠 반납'}
        </Text>

        <Text style={s.label}>링크 · 파일</Text>
        {(d.links ?? []).map((l, i) => (
          <View key={l.url + i} style={s.att}>
            <Pressable style={{ flex: 1 }} onPress={() => openLink(l)}>
              <Text style={s.attTitle} numberOfLines={1}>🔗 {linkLabel(l)}</Text>
              <Text style={s.attSub} numberOfLines={1}>{l.url}</Text>
            </Pressable>
            <Pressable hitSlop={10} onPress={() => set({ links: (d.links ?? []).filter((_, j) => j !== i) })}>
              <Text style={s.attX}>✕</Text>
            </Pressable>
          </View>
        ))}
        {(d.files ?? []).map((f) => (
          <View key={f.path} style={s.att}>
            <Pressable
              style={{ flex: 1 }}
              onPress={() => openFile(f).catch((e) => setMsg(e instanceof Error ? e.message : String(e)))}
            >
              <Text style={s.attTitle} numberOfLines={1}>📎 {f.name}</Text>
              <Text style={s.attSub}>{fileSize(f.size)}</Text>
            </Pressable>
            <Pressable
              hitSlop={10}
              onPress={() => set({ files: (d.files ?? []).filter((x) => x.path !== f.path) })}
            >
              <Text style={s.attX}>✕</Text>
            </Pressable>
          </View>
        ))}
        <View style={s.linkRow}>
          <TextInput
            value={linkInput}
            onChangeText={setLinkInput}
            placeholder="링크 붙여넣기 (Zoom, 구글 문서…)"
            placeholderTextColor={C.sub}
            autoCapitalize="none"
            keyboardType="url"
            style={s.linkInput}
            onSubmitEditing={() => {
              const u = normalizeUrl(linkInput);
              if (!u) return setMsg('링크 주소를 확인해 주세요');
              set({ links: [...(d.links ?? []), { url: u }] });
              setLinkInput('');
              setMsg(null);
            }}
          />
          <Chip
            label="추가"
            onPress={() => {
              const u = normalizeUrl(linkInput);
              if (!u) return setMsg('링크 주소를 확인해 주세요');
              set({ links: [...(d.links ?? []), { url: u }] });
              setLinkInput('');
              setMsg(null);
            }}
          />
        </View>
        <View style={s.wrap}>
          <Chip
            label={busy === 'file' ? '올리는 중…' : '📎 파일 붙이기'}
            onPress={async () => {
              if (busy) return;
              setBusy('file');
              setMsg(null);
              try {
                const f = await pickAndUpload({ userId: me, spaceId: groups.find((g) => g.id === d.groupId)?.spaceId });
                if (f) setD((cur) => (cur ? { ...cur, files: [...(cur.files ?? []), f] } : cur));
              } catch (e) {
                setMsg(e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(null);
              }
            }}
          />
          {onCall && <Chip label="📞 비서가 전화로 물어보기" onPress={() => onCall(d)} />}
          {CALENDAR_OK && d.repeat === 'once' && !!d.date && (
            <Chip
              label={busy === 'cal' ? '추가하는 중…' : '📅 캘린더에도 넣기'}
              onPress={async () => {
                setBusy('cal');
                try {
                  const r = await addTaskToCalendar({ ...d, title: d.title.trim() || '할 일' });
                  setMsg(r === 'added' ? '아이폰 캘린더에 넣었어요' : r === 'denied' ? '캘린더 권한이 필요해요 (설정 › IM Keeper)' : '날짜를 먼저 정해 주세요');
                } catch (e) {
                  setMsg(e instanceof Error ? e.message : String(e));
                } finally {
                  setBusy(null);
                }
              }}
            />
          )}
        </View>
        {!!msg && <Text style={[s.sub, { color: C.accent }]}>{msg}</Text>}

        {d.id && onDelete && (
          <Pressable onPress={confirmDelete} style={s.delete}>
            <Text style={{ color: C.danger, fontWeight: '600', fontSize: 15 }}>삭제</Text>
          </Pressable>
        )}
      </ScrollView>
      {children}
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, backgroundColor: C.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  headerTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  headerBtn: { fontSize: 16, color: C.accent },
  urgent: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, paddingVertical: 11, paddingHorizontal: 14, borderRadius: 12, backgroundColor: C.card },
  urgentOn: { backgroundColor: '#D9483B' },
  urgentText: { fontSize: 15, fontWeight: '700', color: C.text },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderRadius: 12, paddingHorizontal: 12, marginBottom: 6 },
  subDot: { fontSize: 16, color: C.text, width: 18, textAlign: 'center' },
  subInput: { flex: 1, paddingVertical: 11, fontSize: 15, color: C.text },
  subDel: { fontSize: 14, color: C.sub, paddingHorizontal: 4 },
  titleInput: { backgroundColor: C.card, borderRadius: 12, padding: 14, fontSize: 18, color: C.text },
  label: { fontSize: 13, fontWeight: '700', color: C.sub, marginTop: 22, marginBottom: 8 },
  sub: { fontSize: 12.5, color: C.sub, marginBottom: 6 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  big: { fontSize: 17, fontWeight: '700', color: C.text, marginRight: 8, marginBottom: 8 },
  att: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 6 },
  attTitle: { fontSize: 14.5, color: C.text, fontWeight: '500' },
  attSub: { fontSize: 12, color: C.sub, marginTop: 1 },
  attX: { fontSize: 15, color: C.sub, paddingHorizontal: 4 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  linkInput: { flex: 1, backgroundColor: C.card, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14.5, color: C.text, marginBottom: 8 },
  delete: { marginTop: 30, backgroundColor: C.card, borderRadius: 12, padding: 14, alignItems: 'center' },
});

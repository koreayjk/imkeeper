import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Settings } from '../types';
import { fmtHHMM } from '../dates';
import { Chip } from './Chip';
import { C } from './theme';
import { calendarAllowed, CALENDAR_OK } from '../calendar';

interface Props {
  visible: boolean;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onClose: () => void;
  onPlaces?: () => void;
}

const BRIEF = ['06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00'];
const EVE = ['20:00', '21:00', '22:00'];
const QS = [21, 22, 23, 0];
const QE = [5, 6, 7, 8];
const hh = (h: number) => (h === 0 ? '자정' : `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}시`);

export function SettingsSheet({ visible, settings: st, onChange, onClose, onPlaces }: Props) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={s.header}>
          <View style={{ width: 40 }} />
          <Text style={s.hTitle}>비서 설정</Text>
          <Pressable onPress={onClose} hitSlop={10}><Text style={s.link}>완료</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
          <View style={s.card}>
            <Text style={s.label}>아침 브리핑</Text>
            <View style={s.wrap}>{BRIEF.map((t) => <Chip key={t} small label={fmtHHMM(t)} active={st.briefingTime === t} color={C.ink} onPress={() => onChange({ briefingTime: t })} />)}</View>
          </View>
          <View style={s.card}>
            <View style={s.switchRow}>
              <Text style={[s.label, { flex: 1, marginBottom: 0 }]}>저녁 점검 (오늘 못 한 일)</Text>
              <Switch value={st.eveningCheck} onValueChange={(v) => onChange({ eveningCheck: v })} accessibilityLabel="저녁 점검" />
            </View>
            {st.eveningCheck && <View style={[s.wrap, { marginTop: 10 }]}>{EVE.map((t) => <Chip key={t} small label={fmtHHMM(t)} active={st.eveningTime === t} color={C.ink} onPress={() => onChange({ eveningTime: t })} />)}</View>}
          </View>
          <View style={s.card}>
            <View style={s.switchRow}>
              <Text style={[s.label, { flex: 1, marginBottom: 0 }]}>비서가 바로 실행하기</Text>
              <Switch value={st.autoApply !== false} onValueChange={(v) => onChange({ autoApply: v })} accessibilityLabel="비서가 바로 실행" />
            </View>
            <Text style={s.note}>채팅에서 말한 일을 확인 버튼 없이 바로 추가·완료·옮겨요. 결과 옆의 「되돌리기」로 취소할 수 있어요. 전화 걸기는 항상 확인해요.</Text>
          </View>
          <View style={s.card}>
            <Text style={s.label}>알림 쉬는 시간 시작</Text>
            <View style={s.wrap}>{QS.map((h) => <Chip key={h} small label={hh(h)} active={st.quietStart === h} color={C.ink} onPress={() => onChange({ quietStart: h })} />)}</View>
            <Text style={[s.label, { marginTop: 10 }]}>쉬는 시간 끝</Text>
            <View style={s.wrap}>{QE.map((h) => <Chip key={h} small label={hh(h)} active={st.quietEnd === h} color={C.ink} onPress={() => onChange({ quietEnd: h })} />)}</View>
            <Text style={s.note}>쉬는 시간에는 재알림을 보내지 않고, 끝나는 시각에 한 번에 알려드려요. 정해둔 시각의 알림은 그대로 울려요.</Text>
          </View>
          <View style={s.card}>
            <Text style={s.label}>새로 적는 일의 기본 알림</Text>
            <View style={s.wrap}>
              <Chip small label="보통 (몇 번 더)" active={st.defaultStrength === 'normal'} color={C.ink} onPress={() => onChange({ defaultStrength: 'normal' })} />
              <Chip small label="강하게 (완료할 때까지)" active={st.defaultStrength === 'strong'} color={C.danger} onPress={() => onChange({ defaultStrength: 'strong' })} />
            </View>
          </View>
          <View style={s.card}>
            <View style={s.switchRow}>
              <Text style={[s.label, { flex: 1, marginBottom: 0 }]}>📅 아이폰 캘린더 일정 함께 보기</Text>
              <Switch
                value={!!st.showCalendar}
                disabled={!CALENDAR_OK}
                onValueChange={async (v) => {
                  if (v && !(await calendarAllowed(true))) return;
                  onChange({ showCalendar: v });
                }}
                accessibilityLabel="캘린더 일정 함께 보기"
              />
            </View>
            <Text style={s.note}>
              {CALENDAR_OK
                ? '구글·iCloud·Outlook 일정이 오늘·캘린더 화면에 보이고, 하루 계획을 짤 때 그 시간은 비워 둬요. 구글 캘린더는 아이폰 설정 › 캘린더 › 계정에 구글 계정을 추가하면 함께 보여요.'
                : '아이폰 앱에서 켤 수 있어요.'}
            </Text>
          </View>
          {onPlaces && (
            <Pressable style={s.card} onPress={onPlaces}>
              <Text style={s.label}>📍 장소 ({(st.places ?? []).length}곳)</Text>
              <Text style={s.note}>집·센터·교회 같은 장소를 저장하면, 도착하거나 떠날 때 그곳의 할 일을 알려드려요.</Text>
            </Pressable>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, backgroundColor: C.cardSolid },
  hTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  link: { fontSize: 16, color: C.accent, fontWeight: '600' },
  card: { backgroundColor: C.cardSolid, borderRadius: 18, padding: 14 },
  label: { fontSize: 14, fontWeight: '700', color: C.text, marginBottom: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  switchRow: { flexDirection: 'row', alignItems: 'center' },
  note: { fontSize: 12.5, color: C.sub2, lineHeight: 18, marginTop: 4 },
});

import React from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { LEGAL_URL, SUPPORT_EMAIL } from '../config';
import type { Session } from '@supabase/supabase-js';
import { Group, Settings, Task } from '../types';
import { TEMPLATES } from '../templates';
import { fmtHHMM } from '../dates';
import { Icon } from '../ui/Icon';
import { C } from '../ui/theme';

interface Props {
  session: Session | null;
  syncing: boolean;
  groups: Group[];
  tasks: Task[];
  onAccount: () => void;
  onGroups: () => void;
  settings: Settings;
  onRedoSetup: () => void;
  onSettings: () => void;
  onReview: () => void;
  onPlaces?: () => void;
  onCalls?: () => void;
  onTcs?: () => void;
  onMatrix?: () => void;
  onRoutines?: () => void;
  onMemory?: () => void;
  onQuickGuide?: () => void;
}

function Row({ label, value, onPress }: { label: string; value?: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.row, pressed && { opacity: 0.6 }]} accessibilityRole={onPress ? 'button' : undefined}>
      <Text style={s.rowLabel}>{label}</Text>
      {!!value && <Text style={s.rowValue}>{value}</Text>}
      {onPress && <Icon name="chevron" size={16} color="#A8A5A0" />}
    </Pressable>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

export function MoreScreen({ session, syncing, groups, tasks, onAccount, onGroups, settings, onRedoSetup, onSettings, onReview, onPlaces, onCalls, onTcs, onMatrix, onRoutines, onMemory, onQuickGuide }: Props) {
  const user = session?.user;
  const name = (user?.user_metadata?.full_name as string | undefined) ?? user?.email ?? '로그인 안 됨';
  const initial = (name || '?').slice(0, 1).toUpperCase();
  const hh = (h: number) => (h === 0 ? '자정' : `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}시`);
  const tnames = TEMPLATES.filter((t) => settings.templates.includes(t.id)).map((t) => t.name);

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
      <Pressable onPress={onAccount} style={s.profile} accessibilityRole="button">
        <View style={s.avatar}>
          <Text style={s.avatarText}>{user ? initial : '?'}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.name} numberOfLines={1}>{user ? name : '로그인하기'}</Text>
          <Text style={s.status}>{user ? (syncing ? '동기화 중…' : '동기화됨') : 'AI 비서·동기화를 쓰려면 로그인하세요'}</Text>
        </View>
        <Icon name="chevron" size={18} color="#A8A5A0" />
      </Pressable>

      <View style={{ paddingHorizontal: 16, gap: 10 }}>
        <Section title="비서">
          <Row label="아침 브리핑" value={fmtHHMM(settings.briefingTime)} onPress={onSettings} />
          <Row label="저녁 점검" value={settings.eveningCheck ? fmtHHMM(settings.eveningTime) : '끔'} onPress={onSettings} />
          <Row label="알림 쉬는 시간" value={`${hh(settings.quietStart)} ~ ${hh(settings.quietEnd)}`} onPress={onSettings} />
          <Row label="놓쳤을 때 알림" value={settings.defaultStrength === 'strong' ? '완료할 때까지' : '몇 번 더'} onPress={onSettings} />
          <Row label="캘린더 일정 함께 보기" value={settings.showCalendar ? '켬' : '끔'} onPress={onSettings} />
          {onRoutines && <Row label="맞춤 루틴" value="매일 알려줄 일" onPress={onRoutines} />}
          {onMemory && <Row label="비서가 기억하는 것" value={settings.aiMemory === false ? '끔' : '보기 · 지우기'} onPress={onMemory} />}
          {onMatrix && <Row label="중요도 매트릭스" value="중요 · 급함 4칸" onPress={onMatrix} />}
          {onPlaces && <Row label="장소 알림" value={`${(settings.places ?? []).length}곳`} onPress={onPlaces} />}
          {onCalls && <Row label="전화 비서" value="기록 · 내 번호" onPress={onCalls} />}
          {onQuickGuide && <Row label="어디서든 빠른 추가" value="잠금화면 · 액션 버튼" onPress={onQuickGuide} />}
        </Section>
        {onTcs && (
          <Section title="사역 관리">
            <Row label="TCS 제출 현황" value="보고서 · 미팅 기록" onPress={onTcs} />
          </Section>
        )}
        <Section title="내 업무">
          <Row label="그룹 관리" value={`${groups.length}개`} onPress={onGroups} />
          <Row label="주간 돌아보기" onPress={onReview} />
          <Row label="할 일" value={`${tasks.length}개`} />
          <Row label="직업 템플릿" value={tnames.length ? (tnames.length > 1 ? `${tnames[0]} 외 ${tnames.length - 1}개` : tnames[0]) : '없음'} />
          <Row label="처음 세팅 다시 하기" onPress={onRedoSetup} />
        </Section>
        <Section title="계정">
          <Row label="계정·동기화" value={user ? '로그인됨' : '로그인 안 됨'} onPress={onAccount} />
          <Row label="개인정보 처리방침 · 약관" onPress={() => Linking.openURL(LEGAL_URL).catch(() => {})} />
          <Row label="문의하기" value={SUPPORT_EMAIL} onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('IM Keeper 문의')}`).catch(() => {})} />
          <Row label="버전" value={Constants.expoConfig?.version ?? '1.0.0'} />
        </Section>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 22, paddingTop: 16, paddingBottom: 16 },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.coral, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 19, fontWeight: '700' },
  name: { fontSize: 19, fontWeight: '700', color: C.text },
  status: { fontSize: 12.5, color: C.sub2, marginTop: 2 },
  section: { backgroundColor: C.card, borderRadius: 18, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 2 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: C.sub2, marginBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, minHeight: 44 },
  rowLabel: { flex: 1, fontSize: 15, color: C.text },
  rowValue: { fontSize: 14, color: C.sub2 },
  note: { textAlign: 'center', color: C.sub, fontSize: 12, marginTop: 6 },
});

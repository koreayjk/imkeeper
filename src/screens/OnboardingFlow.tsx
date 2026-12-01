import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Draft, Settings, Strength } from '../types';
import { FOCUS, Focus, Routine, TEMPLATES } from '../templates';
import { repeatLabel } from '../logic';
import { fmtHHMM } from '../dates';
import { Icon } from '../ui/Icon';
import { C } from '../ui/theme';

interface Props {
  onFinish: (groups: { name: string; color: string }[], tasks: Draft[], settings: Partial<Settings>) => void;
}

type Opt<T> = { label: string; value: T };

function Choices<T>({ options, value, onPick }: { options: Opt<T>[]; value: T | undefined; onPick: (v: T) => void }) {
  return (
    <View style={s.choices}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <Pressable key={o.label} onPress={() => onPick(o.value)} style={[s.choice, on && s.choiceOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
            <Text style={[s.choiceText, on && { color: '#fff' }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Bubble({ children }: { children: React.ReactNode }) {
  return <View style={s.bubble}>{children}</View>;
}

export function OnboardingFlow({ onFinish }: Props) {
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [focus, setFocus] = useState<Focus>();
  const [strength, setStrength] = useState<Strength>();
  const [evening, setEvening] = useState<boolean>();
  const [quiet, setQuiet] = useState<number>();
  const [team, setTeam] = useState<boolean>();
  const [about, setAbout] = useState('');
  const [off, setOff] = useState<Record<string, boolean>>({});

  const chosen = TEMPLATES.filter((t) => picked.includes(t.id));
  const groups = useMemo(() => {
    const out: { name: string; color: string }[] = [];
    for (const t of chosen) for (const g of t.groups) if (!out.some((x) => x.name === g.name)) out.push(g);
    return out;
  }, [picked]); // eslint-disable-line react-hooks/exhaustive-deps
  const routines = useMemo(() => {
    const out: Routine[] = [];
    for (const t of chosen) for (const r of t.routines) if (!out.some((x) => x.title === r.title)) out.push(r);
    return out;
  }, [picked]); // eslint-disable-line react-hooks/exhaustive-deps

  const answered = [focus, strength, evening, quiet, team].filter((x) => x !== undefined).length;
  const briefing = FOCUS.find((f) => f.id === focus)?.briefing ?? '07:30';

  const finish = () => {
    const drafts: Draft[] = routines
      .filter((r) => !off[r.title])
      .map((r) => ({
        title: r.title,
        groupId: r.group, // 이름 → applySetup에서 id로 바뀜
        repeat: r.repeat,
        time: r.time,
        weekdays: r.weekdays,
        weekday: r.weekday,
        monthDay: r.monthDay,
        strength: r.strength ?? 'normal',
      }));
    onFinish(groups, drafts, {
      templates: picked,
      focus: focus ?? 'morning',
      briefingTime: briefing,
      eveningCheck: evening ?? true,
      eveningTime: '21:00',
      quietStart: quiet ?? 23,
      quietEnd: focus === 'dawn' ? 6 : 7,
      defaultStrength: strength ?? 'normal',
      worksWithTeam: team ?? false,
      about: about.trim() || undefined,
    });
  };

  const skip = () => onFinish([], [], {});

  // ───── 1단계: 템플릿 ─────
  if (step === 0) {
    return (
      <View style={{ flex: 1 }}>
        <View style={s.header}>
          <View style={s.topRow}>
            <Text style={s.stepLabel}>1단계 · 템플릿</Text>
            <Pressable onPress={skip} hitSlop={10}><Text style={s.skip}>건너뛰기</Text></Pressable>
          </View>
          <Text style={s.h1} accessibilityRole="header">어떤 일을 하세요?</Text>
          <Text style={s.lead}>여러 개 골라도 돼요. 고른 일에 맞는 그룹과 반복 업무를 바로 깔아드려요.</Text>
        </View>
        <ScrollView contentContainerStyle={s.grid}>
          {TEMPLATES.map((t) => {
            const on = picked.includes(t.id);
            return (
              <Pressable
                key={t.id}
                onPress={() => setPicked(on ? picked.filter((x) => x !== t.id) : [...picked, t.id])}
                style={[s.tCard, on && s.tCardOn]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
              >
                <Text style={s.tName}>{t.name}</Text>
                <Text style={s.tHint}>{t.hint}</Text>
                {on && (
                  <View style={s.tCheck}>
                    <Icon name="check" size={12} color="#fff" strokeWidth={2.8} />
                  </View>
                )}
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={s.footer}>
          <Text style={s.footNote}>
            {picked.length ? `선택 ${picked.length}개 · 그룹 ${groups.length}개와 반복 업무 ${routines.length}개가 준비돼요` : '맞는 게 없으면 고르지 않고 넘어가도 돼요'}
          </Text>
          <Pressable onPress={() => setStep(1)} style={s.primary}>
            <Text style={s.primaryText}>다음 · 비서와 3분 인터뷰</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // ───── 2단계: 인터뷰 ─────
  if (step === 1) {
    return (
      <View style={{ flex: 1 }}>
        <View style={s.header}>
          <View style={s.topRow}>
            <Pressable onPress={() => setStep(0)} hitSlop={10}><Text style={s.skip}>‹ 뒤로</Text></Pressable>
            <Text style={s.stepLabel}>2단계 · {Math.min(answered + 1, 6)} / 6</Text>
          </View>
          <View style={s.progress}><View style={[s.progressFill, { width: `${(answered / 6) * 100}%` }]} /></View>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
          <Bubble>
            <Text style={s.q}>하루 중 언제 집중이 가장 잘 되세요?</Text>
            <Choices options={FOCUS.map((f) => ({ label: f.label, value: f.id }))} value={focus} onPick={setFocus} />
          </Bubble>
          {focus && (
            <Bubble>
              <Text style={s.q}>할 일을 놓쳤을 때 어떻게 알려드릴까요?</Text>
              <Choices<Strength>
                options={[{ label: '적당히 몇 번', value: 'normal' }, { label: '완료할 때까지 계속', value: 'strong' }]}
                value={strength}
                onPick={setStrength}
              />
            </Bubble>
          )}
          {strength && (
            <Bubble>
              <Text style={s.q}>저녁에 "오늘 못 한 일" 점검을 받을까요?</Text>
              <Choices<boolean> options={[{ label: '받을래요 (밤 9시)', value: true }, { label: '안 받을래요', value: false }]} value={evening} onPick={setEvening} />
            </Bubble>
          )}
          {evening !== undefined && (
            <Bubble>
              <Text style={s.q}>밤에는 몇 시부터 알림을 쉴까요?</Text>
              <Choices<number> options={[{ label: '밤 10시부터', value: 22 }, { label: '밤 11시부터', value: 23 }, { label: '자정부터', value: 0 }]} value={quiet} onPick={setQuiet} />
            </Bubble>
          )}
          {quiet !== undefined && (
            <Bubble>
              <Text style={s.q}>함께 일하는 팀이 있으세요?</Text>
              <Choices<boolean> options={[{ label: '혼자 해요', value: false }, { label: '팀과 함께 해요', value: true }]} value={team} onPick={setTeam} />
            </Bubble>
          )}
          {team !== undefined && (
            <Bubble>
              <Text style={s.q}>마지막으로, 하루 일과나 비서에게 부탁할 점을 적어주세요. (선택)</Text>
              <TextInput
                value={about}
                onChangeText={setAbout}
                placeholder="예) 아침엔 사역, 오후엔 유학센터 일을 해요. 금요일엔 보고서가 있어요."
                placeholderTextColor={C.sub}
                multiline
                style={s.aboutInput}
                accessibilityLabel="하루 일과 설명"
              />
              <Pressable onPress={() => setStep(2)} style={[s.primary, { marginTop: 10 }]}>
                <Text style={s.primaryText}>세팅 결과 보기</Text>
              </Pressable>
            </Bubble>
          )}
        </ScrollView>
      </View>
    );
  }

  // ───── 3단계: 결과 ─────
  const hh = (h: number) => (h === 0 ? '자정' : `밤 ${h % 12 === 0 ? 12 : h % 12}시`);
  return (
    <View style={{ flex: 1 }}>
      <View style={s.header}>
        <View style={s.topRow}>
          <Pressable onPress={() => setStep(1)} hitSlop={10}><Text style={s.skip}>‹ 뒤로</Text></Pressable>
          <Text style={s.stepLabel}>3단계 · 세팅 결과</Text>
        </View>
        <Text style={s.h1} accessibilityRole="header">이렇게 맞췄어요</Text>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, gap: 10, paddingBottom: 20 }}>
        {groups.length > 0 && (
          <View style={s.card}>
            <Text style={s.cardTitle}>추가될 그룹</Text>
            <View style={s.choices}>
              {groups.map((g) => (
                <View key={g.name} style={s.gChip}>
                  <View style={[s.dot, { backgroundColor: g.color }]} />
                  <Text style={{ fontSize: 13.5, color: C.text }}>{g.name}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
        {routines.length > 0 && (
          <View style={s.card}>
            <Text style={s.cardTitle}>반복 업무 추천</Text>
            {routines.map((r) => (
              <View key={r.title} style={s.rRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.rTitle}>{r.title}</Text>
                  <Text style={s.rSub}>
                    {repeatLabel(r)}{r.time ? ` · ${fmtHHMM(r.time)}` : ''}{r.strength === 'strong' ? ' · 강한 알림' : ''}
                  </Text>
                </View>
                <Switch value={!off[r.title]} onValueChange={(v) => setOff({ ...off, [r.title]: !v })} accessibilityLabel={`${r.title} 추가`} />
              </View>
            ))}
          </View>
        )}
        <View style={s.card}>
          <Text style={s.cardTitle}>비서 스타일</Text>
          <Text style={s.styleText}>아침 브리핑 {fmtHHMM(briefing)}{evening ? ' · 저녁 점검 오후 9시' : ''}</Text>
          <Text style={s.styleText}>새로 적는 일은 놓치면 {strength === 'strong' ? '완료할 때까지 알림' : '몇 번 더 알림'}</Text>
          <Text style={s.styleText}>쉬는 시간 {hh(quiet ?? 23)}부터</Text>
          {team && <Text style={s.styleText}>팀 기능을 먼저 보여드릴게요</Text>}
        </View>
      </ScrollView>
      <View style={s.footer}>
        <Pressable onPress={finish} style={s.primary}>
          <Text style={s.primaryText}>이대로 시작하기</Text>
        </Pressable>
        <Text style={s.footNote}>나중에 더보기에서 언제든 바꿀 수 있어요</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  header: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 12 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 32 },
  stepLabel: { fontSize: 13, color: C.sub },
  skip: { fontSize: 14, color: C.accent, fontWeight: '600' },
  h1: { fontSize: 26, fontWeight: '700', color: C.text, marginTop: 6, letterSpacing: -0.5 },
  lead: { fontSize: 14, color: C.sub2, lineHeight: 21, marginTop: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 16 },
  tCard: { width: '48.5%', minHeight: 96, padding: 14, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.7)', borderWidth: 1, borderColor: 'rgba(23,23,26,0.08)', gap: 6 },
  tCardOn: { backgroundColor: '#fff', borderWidth: 2, borderColor: C.ink },
  tName: { fontSize: 15.5, fontWeight: '700', color: C.text },
  tHint: { fontSize: 12.5, color: C.sub2, lineHeight: 18, paddingRight: 16 },
  tCheck: { position: 'absolute', right: 10, top: 10, width: 20, height: 20, borderRadius: 10, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  footer: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, gap: 8 },
  footNote: { fontSize: 13, color: C.sub2, textAlign: 'center' },
  primary: { height: 50, borderRadius: 25, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 15.5, fontWeight: '600' },
  progress: { height: 5, borderRadius: 3, backgroundColor: 'rgba(23,23,26,0.08)', marginTop: 8 },
  progressFill: { height: 5, borderRadius: 3, backgroundColor: C.ink },
  bubble: { alignSelf: 'stretch', backgroundColor: '#fff', borderRadius: 18, borderBottomLeftRadius: 6, padding: 14 },
  q: { fontSize: 15.5, color: C.text, lineHeight: 22 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  choice: { minHeight: 38, paddingHorizontal: 14, borderRadius: 19, borderWidth: 1, borderColor: '#E4E1DD', backgroundColor: '#fff', justifyContent: 'center' },
  choiceOn: { backgroundColor: C.ink, borderColor: C.ink },
  choiceText: { fontSize: 14, color: C.text },
  aboutInput: { marginTop: 10, minHeight: 80, borderRadius: 12, backgroundColor: C.bg, padding: 12, fontSize: 15, color: C.text, textAlignVertical: 'top' },
  card: { backgroundColor: C.card, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 12 },
  cardTitle: { fontSize: 14, fontWeight: '700', color: C.text, marginBottom: 2 },
  gChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, backgroundColor: '#F3F1EE' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  rRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  rTitle: { fontSize: 14.5, color: C.text },
  rSub: { fontSize: 12.5, color: C.sub2, marginTop: 1 },
  styleText: { fontSize: 14, color: C.text, lineHeight: 22, marginTop: 4 },
});

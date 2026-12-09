import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Draft, Group, Member } from '../types';
import { matchMember } from '../team';
import { extractLinks } from '../attach';
import { parseQuick } from '../parse';
import { repeatLabel } from '../logic';
import { fmtDay, fmtHHMM, parseDateKey } from '../dates';
import { Chip } from './Chip';
import { Icon } from './Icon';
import { C } from './theme';

interface Props {
  groups: Group[];
  defaultGroupId: string;
  now: number;
  onAdd: (d: Draft) => void;
  onMore: (d: Draft) => void;
  onAi: (text: string) => void;
  defaultStrong?: boolean;
  members?: Member[];
  names?: Record<string, string>;
  /** 바뀔 때마다 입력칸에 커서 */
  focusSignal?: number;
  initialText?: string;
  /** 긴급 모아보기에서 적으면 긴급으로 */
  defaultUrgent?: boolean;
  /** ✨ AI 정리 열기 (적은 글과 함께) */
  onSort?: (text: string) => void;
}

function matchGroup(groups: Group[], name?: string): string | undefined {
  if (!name) return undefined;
  const n = name.toLowerCase();
  return groups.find((g) => g.name.toLowerCase() === n || g.name.toLowerCase().startsWith(n) || n.startsWith(g.name.toLowerCase()))?.id;
}

export function QuickAdd({ groups, defaultGroupId, now, onAdd, onMore, onAi, defaultStrong, members = [], names = {}, focusSignal, initialText, defaultUrgent, onSort }: Props) {
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [urgentPick, setUrgentPick] = useState<boolean | null>(null);
  useEffect(() => {
    if (!focusSignal) return;
    if (initialText) setText(initialText);
    const t = setTimeout(() => input.current?.focus(), 350);
    return () => clearTimeout(t);
  }, [focusSignal]); // eslint-disable-line react-hooks/exhaustive-deps
  const [text, setText] = useState('');
  const [groupPick, setGroupPick] = useState<string | null>(null);
  const [strongPick, setStrongPick] = useState<boolean | null>(null);

  // 링크는 먼저 떼어서 따로 붙임 (주소 속 숫자가 날짜로 읽히지 않게)
  const ex = useMemo(() => extractLinks(text), [text]);
  const parsed = useMemo(() => parseQuick(ex.text, now), [ex.text, now]);
  const groupId = groupPick ?? matchGroup(groups, parsed.groupName) ?? defaultGroupId;
  const strong = strongPick ?? (parsed.strong || !!defaultStrong);
  const urgent = urgentPick ?? (!!parsed.urgent || !!defaultUrgent);
  const spaceId = groups.find((g) => g.id === groupId)?.spaceId;
  const assignee = matchMember(members, spaceId, parsed.assigneeName);

  const draft: Draft = {
    title: parsed.title || (ex.links.length ? '링크 확인' : ''),
    groupId,
    repeat: parsed.repeat,
    date: parsed.date,
    time: parsed.time,
    weekdays: parsed.weekdays,
    weekday: parsed.weekday,
    monthDay: parsed.monthDay,
    strength: strong ? 'strong' : 'normal',
    urgent: urgent || undefined,
    assignee,
    links: ex.links.length ? ex.links : undefined,
  };

  const when =
    draft.repeat === 'once'
      ? draft.date
        ? `${fmtDay(parseDateKey(draft.date), now)}${draft.time ? ' ' + fmtHHMM(draft.time) : ''}`
        : '날짜 없음'
      : `${repeatLabel(draft)}${draft.time ? ' ' + fmtHHMM(draft.time) : ''}`;

  const reset = () => {
    setText('');
    setGroupPick(null);
    setStrongPick(null);
    setUrgentPick(null);
  };

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    // 길거나 여러 일을 한꺼번에 적었으면 엔터만 눌러도 AI가 나눠서 정리
    const many = t.split(/\n|[,，、;·]|\s그리고\s|하고\s/).filter((x) => x.trim().length > 1).length >= 3;
    if (onSort && (many || t.length > 45)) {
      onSort(t);
      reset();
      return;
    }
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
            {ex.links.length > 0 && <Chip small label={`🔗 링크 ${ex.links.length}`} onPress={() => onMore(draft)} />}
            {!!assignee && <Chip small label={`👤 ${names[assignee] ?? ''}에게`} active color="#0E7490" onPress={() => onMore(draft)} />}
            {!!parsed.assigneeName && !assignee && <Chip small label={spaceId ? `@${parsed.assigneeName} 없음` : '맡기기는 함께 쓰는 목록에서'} onPress={() => {}} />}
            <Chip small label="🚩 긴급" active={urgent} color="#D9483B" onPress={() => setUrgentPick(!urgent)} />
            <Chip small label={strong ? '알림 강하게' : '알림 보통'} active={strong} color={C.danger} onPress={() => setStrongPick(!strong)} />
            <Chip small label="자세히" onPress={() => { onMore(draft); reset(); }} />
            {onSort && <Chip small label="✨ AI 정리" active color="#6D4AFF" onPress={() => { onSort(text); reset(); }} />}
            <Chip small label="비서에게 맡기기" onPress={() => { onAi(text); reset(); }} />
          </View>
        </View>
      )}
      <View style={s.bar}>
        {onSort && (
          <Pressable onPress={() => { onSort(text); reset(); }} hitSlop={8} accessibilityLabel="AI 정리: 대충 적으면 AI가 나눠서 정리" style={s.sparkle}>
            <Icon name="sparkle" size={20} color="#6D4AFF" strokeWidth={2} />
          </Pressable>
        )}
        <TextInput
          ref={input}
          value={text}
          onChangeText={setText}
          placeholder="할 일 적기 · 예) 금요일 주간보고 긴급"
          placeholderTextColor={C.sub}
          style={s.input}
          returnKeyType="done"
          submitBehavior="submit"
          onSubmitEditing={submit}
        />
        <Pressable onPress={submit} style={[s.send, !open && { opacity: 0.35 }]} disabled={!open} accessibilityLabel="추가">
          <Icon name="plus" size={20} color="#fff" strokeWidth={2.2} />
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { paddingHorizontal: 14, paddingTop: 6, paddingBottom: 8 },
  preview: { marginBottom: 4, backgroundColor: C.card, borderRadius: 18, padding: 10, paddingBottom: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap' },
  sparkle: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', marginLeft: -6 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: 24, paddingLeft: 16, paddingRight: 6, paddingVertical: 6, borderWidth: 1, borderColor: C.line },
  input: { flex: 1, paddingVertical: 8, fontSize: 16, color: C.text },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  hint: { fontSize: 11.5, color: C.sub, textAlign: 'center', marginTop: 6 },
});

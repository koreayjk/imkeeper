import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { supabase, tz } from '../supabase';
import { Group, Repeat, Strength, Task } from '../types';
import { Store } from '../store';
import { Chip } from './Chip';
import { Icon } from './Icon';
import { NudgeCards } from './NudgeCards';
import { Nudge, NudgeAction } from '../insights';
import { C } from './theme';

export interface AiAction {
  type: 'add' | 'complete' | 'reschedule' | 'strength' | 'call';
  label: string;
  taskId?: string;
  title?: string;
  group?: string;
  repeat?: Repeat;
  date?: string;
  time?: string;
  weekdays?: number[];
  weekday?: number;
  monthDay?: number;
  strength?: Strength;
  urgent?: boolean;
  subtasks?: string[];
  early?: number[];
  /** call: 전화 비서 */
  name?: string;
  phone?: string;
  goal?: string;
  questions?: string[];
}

interface Msg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions?: AiAction[];
}

interface Props {
  visible: boolean;
  session: Session | null;
  tasks: Task[];
  groups: Group[];
  store: Store;
  initialPrompt?: string | null;
  /** 탭 화면 안에 바로 그리기 (모달 없이) */
  inline?: boolean;
  nudges?: Nudge[];
  /** 비서가 제안한 동작을 확인 없이 바로 적용 (되돌리기 가능) */
  autoApply?: boolean;
  /** 장기 기억 사용 (설정에서 끌 수 있음) */
  memory?: boolean;
  onNudgeAction?: (n: Nudge, a: NudgeAction) => void;
  onClose: () => void;
  onLogin: () => void;
  /** AI가 제안한 전화를 전화 비서 화면으로 */
  onCall?: (a: AiAction, task?: Task) => void;
}

const QUICK = ['오늘 뭐부터 할까요?', '밀린 일 정리해 주세요', '이번 주 계획을 세워 주세요'];
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isTime = (s?: string) => !!s && /^\d{2}:\d{2}$/.test(s);

export function AssistantSheet({ visible, session, tasks, groups, store, initialPrompt, inline, nudges = [], autoApply = false, memory = true, onNudgeAction, onClose, onLogin, onCall }: Props) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [applied, setApplied] = useState<Record<string, string>>({});
  const undos = useRef<Record<string, () => void>>({});
  const [undone, setUndone] = useState<Record<string, boolean>>({});
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const sentInitial = useRef<string | null>(null);

  // 대화 기록 불러오기
  useEffect(() => {
    if ((!visible && !inline) || !session) return;
    supabase
      .from('biseo_messages')
      .select('id,role,content,actions')
      .order('created_at', { ascending: false })
      .limit(40)
      .then(({ data }) => {
        if (data) setMsgs((data as Msg[]).reverse());
        setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50);
      });
  }, [visible, inline, session]);

  const send = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!message || loading) return;
      setInput('');
      setMsgs((m) => [...m, { id: 'local-' + Date.now(), role: 'user', content: message }]);
      setLoading(true);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
      try {
        const { data, error } = await supabase.functions.invoke('biseo/ai', { body: { message, tz: tz(), auto: autoApply, memory } });
        if (error) {
          // 서버가 보낸 안내 문구(예: 하루 한도)를 그대로 보여줌
          let m = error.message;
          try {
            const j = await (error as { context?: Response }).context?.json();
            if (j?.error) m = j.error;
          } catch {
            // 그대로
          }
          throw new Error(m);
        }
        if (data?.error) throw new Error(data.error);
        const id = data.id ?? 'a-' + Date.now();
        const acts: AiAction[] = (data.actions ?? []).filter((x: AiAction) => x.type !== 'call' || !!onCall);
        setMsgs((m) => [...m, { id, role: 'assistant', content: data.reply, actions: acts }]);
        // 자동 실행: 전화 걸기는 항상 사용자가 확인
        if (autoApply) acts.forEach((a, i) => { if (a.type !== 'call') applyOneRef.current(`${id}:${i}`, a); });
      } catch (e) {
        setMsgs((m) => [...m, { id: 'err-' + Date.now(), role: 'assistant', content: `⚠️ 비서와 연결하지 못했어요. (${e instanceof Error ? e.message : String(e)})` }]);
      } finally {
        setLoading(false);
        setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 80);
      }
    },
    [loading, autoApply, memory, onCall],
  );

  useEffect(() => {
    if ((visible || inline) && session && initialPrompt && sentInitial.current !== initialPrompt) {
      sentInitial.current = initialPrompt;
      send(initialPrompt);
    }
  }, [visible, inline, session, initialPrompt, send]);

  const groupIdFor = (name?: string) => {
    if (!name) return groups[0]?.id;
    const n = name.toLowerCase();
    const g = groups.find((x) => x.name.toLowerCase() === n || x.name.toLowerCase().includes(n) || n.includes(x.name.toLowerCase()));
    return g ? g.id : store.addGroup(name);
  };

  const apply = (a: AiAction, key: string): string => {
    const task = a.taskId ? tasks.find((t) => t.id === a.taskId) : undefined;
    switch (a.type) {
      case 'add':
        if (!a.title) return '제목이 없어요';
        const newId = store.saveDraft({
          title: a.title,
          groupId: groupIdFor(a.group) ?? '',
          repeat: a.repeat ?? 'once',
          date: a.repeat && a.repeat !== 'once' ? undefined : isDate(a.date) ? a.date : undefined,
          time: isTime(a.time) ? a.time : undefined,
          weekdays: a.weekdays,
          weekday: a.weekday,
          monthDay: a.monthDay,
          strength: a.strength ?? 'normal',
          urgent: a.urgent || undefined,
          subtasks: a.subtasks?.length ? a.subtasks.filter((x) => typeof x === 'string' && x.trim()).map((title, i) => ({ id: `s${Date.now().toString(36)}${i}`, title: title.trim() })) : undefined,
          early: a.early?.length ? a.early.filter((m) => Number.isFinite(m) && m > 0 && m <= 20160) : undefined,
        });
        undos.current[key] = () => store.deleteTask(newId);
        return '✓ 추가됨';
      case 'complete':
        if (!task) return '할 일을 찾을 수 없어요';
        store.complete(task.id);
        undos.current[key] = () => store.uncomplete(task.id);
        return '✓ 완료';
      case 'reschedule':
        if (!task) return '할 일을 찾을 수 없어요';
        undos.current[key] = () => store.updateTask(task.id, () => ({ ...task }));
        store.updateTask(task.id, (t) => ({
          ...t,
          date: t.repeat === 'once' && isDate(a.date) ? a.date : t.date,
          time: isTime(a.time) ? a.time : t.time,
          snoozeUntil: undefined,
          snoozeKey: undefined,
        }));
        return '✓ 옮김';
      case 'strength':
        if (!task) return '할 일을 찾을 수 없어요';
        undos.current[key] = () => store.updateTask(task.id, () => ({ ...task }));
        store.updateTask(task.id, (t) => ({ ...t, strength: a.strength ?? 'strong' }));
        return '✓ 변경됨';
      case 'call':
        if (!onCall) return '앱에서만 할 수 있어요';
        onCall(a, task);
        return '📞 확인 후 걸어 주세요';
    }
  };

  const applyOne = (key: string, a: AiAction) => {
    const r = apply(a, key);
    setApplied((x) => ({ ...x, [key]: r }));
  };
  const applyOneRef = useRef(applyOne);
  applyOneRef.current = applyOne;
  const undoOne = (key: string) => {
    undos.current[key]?.();
    delete undos.current[key];
    setUndone((x) => ({ ...x, [key]: true }));
  };

  const header = (
      <View style={s.header}>
        <View style={{ width: 40 }} />
        <Text style={s.title}>비서</Text>
        <Pressable onPress={onClose} hitSlop={10}>
          <Text style={s.btn}>닫기</Text>
        </Pressable>
      </View>
  );
  const body = (
    <>

      {!session ? (
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: inline ? 16 : 0, gap: 12 }}>
        {inline && onNudgeAction && <NudgeCards nudges={nudges} onAction={onNudgeAction} />}
        <View style={[s.center, inline && { backgroundColor: 'transparent', paddingVertical: 30 }]}>
          <View style={s.heroIcon}>
            <Icon name="sparkle" size={30} color="#fff" strokeWidth={2} />
          </View>
          <Text style={s.lead}>AI 비서는 로그인하면 쓸 수 있어요.{'\n'}할 일 목록을 보고 우선순위를 정리하고,{'\n'}말로 적은 일을 한꺼번에 등록해 드려요.</Text>
          <Pressable onPress={onLogin} style={s.primary}>
            <Text style={s.primaryText}>로그인하기</Text>
          </Pressable>
        </View>
        </ScrollView>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1, backgroundColor: inline ? 'transparent' : C.bg }} behavior={!inline && Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
            {inline && onNudgeAction && nudges.length > 0 && (
              <View style={{ marginBottom: 14 }}>
                <Text style={s.nudgeHead}>챙길 것 {nudges.length}가지</Text>
                <NudgeCards nudges={nudges} onAction={onNudgeAction} />
              </View>
            )}
            {msgs.length === 0 && nudges.length === 0 && (
              <Text style={s.empty}>
                무엇이든 물어보세요.{'\n'}예) “내일 3시 학부모 미팅, 금요일까지 주간보고, 매일 아침 큐티 넣어줘”
              </Text>
            )}
            {msgs.map((m) => (
              <View key={m.id} style={[s.bubble, m.role === 'user' ? s.user : s.bot]}>
                <Text style={[s.text, m.role === 'user' && { color: '#fff' }]}>{m.content}</Text>
                {!!m.actions?.length && (
                  <View style={{ marginTop: 10, gap: 6 }}>
                    {m.actions.map((a, i) => {
                      const key = `${m.id}:${i}`;
                      const done = applied[key];
                      const canUndo = !!done && !!undos.current[key] && !undone[key];
                      return (
                        <Pressable
                          key={key}
                          disabled={(!!done && !canUndo) || !!undone[key]}
                          onPress={() => (canUndo ? undoOne(key) : applyOne(key, a))}
                          style={[s.action, ((!!done && !canUndo) || !!undone[key]) && { opacity: 0.55 }]}
                        >
                          <Text style={s.actionText} numberOfLines={2}>{a.label}</Text>
                          <Text style={s.actionBtn}>{undone[key] ? '되돌림' : canUndo ? `${done} · ↩ 되돌리기` : done ?? '적용'}</Text>
                        </Pressable>
                      );
                    })}
                    {m.actions.length > 1 && m.actions.some((_, i) => !applied[`${m.id}:${i}`]) && (
                      <Pressable
                        onPress={() => m.actions!.forEach((a, i) => !applied[`${m.id}:${i}`] && applyOne(`${m.id}:${i}`, a))}
                        style={s.applyAll}
                      >
                        <Text style={s.primaryText}>모두 적용</Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </View>
            ))}
            {loading && (
              <View style={[s.bubble, s.bot, { flexDirection: 'row', gap: 8, alignItems: 'center' }]}>
                <ActivityIndicator />
                <Text style={s.sub}>할 일 목록을 보는 중…</Text>
              </View>
            )}
          </ScrollView>

          <View style={s.inputWrap}>
            {!input && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always">
                {QUICK.map((q) => (
                  <Chip key={q} small label={q} onPress={() => send(q)} />
                ))}
              </ScrollView>
            )}
            <View style={s.bar}>
              <TextInput
                value={input}
                onChangeText={setInput}
                placeholder="비서에게 말하기 (🎤 키보드 마이크도 돼요)"
                placeholderTextColor={C.sub}
                style={s.input}
                multiline
              />
              <Pressable onPress={() => send(input)} style={[s.send, (!input.trim() || loading) && { opacity: 0.35 }]} disabled={!input.trim() || loading}>
                <Text style={s.sendText}>↑</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      )}
    </>
  );
  if (inline) {
    return (
      <View style={{ flex: 1 }}>
        <View style={s.inlineHeader}>
          <Text style={s.inlineSub}>{nudges.length ? `비서가 방금 확인했어요 · 챙길 것 ${nudges.length}가지` : session ? '할 일 목록을 보고 답해요' : '대화는 로그인하면 쓸 수 있어요'}</Text>
          <Text style={s.inlineTitle} accessibilityRole="header">비서</Text>
        </View>
        {body}
      </View>
    );
  }
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {header}
      {body}
    </Modal>
  );
}

const s = StyleSheet.create({
  nudgeHead: { fontSize: 13.5, fontWeight: '700', color: C.sub2, marginBottom: 8 },
  heroIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  inlineHeader: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 8 },
  inlineSub: { fontSize: 13, color: C.sub },
  inlineTitle: { fontSize: 26, fontWeight: '700', color: C.text, marginTop: 4, letterSpacing: -0.5 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, backgroundColor: C.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  title: { fontSize: 16, fontWeight: '700', color: C.text },
  btn: { fontSize: 16, color: C.accent },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30, gap: 14, backgroundColor: C.bg },
  lead: { fontSize: 15, color: C.text, textAlign: 'center', lineHeight: 23 },
  empty: { color: C.sub, fontSize: 14.5, lineHeight: 22, textAlign: 'center', marginTop: 40 },
  bubble: { maxWidth: '88%', borderRadius: 16, padding: 12, marginBottom: 10 },
  user: { alignSelf: 'flex-end', backgroundColor: C.ink },
  bot: { alignSelf: 'flex-start', backgroundColor: C.card },
  text: { fontSize: 15.5, lineHeight: 22, color: C.text },
  sub: { fontSize: 13.5, color: C.sub },
  action: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.bg, borderRadius: 10, paddingVertical: 9, paddingHorizontal: 12 },
  actionText: { flex: 1, fontSize: 14, color: C.text },
  actionBtn: { fontSize: 14, fontWeight: '700', color: C.accent },
  applyAll: { backgroundColor: C.ink, borderRadius: 10, padding: 10, alignItems: 'center', marginTop: 2 },
  primary: { backgroundColor: C.ink, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 28, alignItems: 'center' },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  inputWrap: { backgroundColor: 'transparent', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 14 },
  bar: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, backgroundColor: C.bg, borderRadius: 20, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, fontSize: 16, color: C.text, maxHeight: 120 },
  send: { width: 42, height: 42, borderRadius: 21, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  sendText: { color: '#fff', fontSize: 20, fontWeight: '800' },
});

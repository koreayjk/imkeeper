import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Group, Member, Task } from '../types';
import { bucketOf, whenLabel } from '../logic';
import { shareInvite } from '../team';
import { Chip } from '../ui/Chip';
import { Icon } from '../ui/Icon';
import { C } from '../ui/theme';

interface Props {
  loggedIn: boolean;
  me: string | null;
  displayName?: string;
  groups: Group[];
  tasks: Task[];
  members: Member[];
  names: Record<string, string>;
  now: number;
  initialCode?: string | null;
  onCodeUsed?: () => void;
  onLogin: () => void;
  onOpenTask: (t: Task) => void;
  onToggle: (t: Task) => void;
  setDisplayName: (n: string) => Promise<void>;
  shareGroup: (groupId: string) => Promise<string | undefined>;
  createSharedList: (name: string) => Promise<string>;
  joinByCode: (code: string) => Promise<string>;
  leaveSpace: (spaceId: string) => Promise<void>;
  createInvite: (spaceId: string) => Promise<string>;
  removeMember: (spaceId: string, userId: string) => Promise<void>;
}

const confirmAsk = (title: string, body: string, ok: string, run: () => void) => {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || window.confirm(`${title}\n${body}`)) run();
    return;
  }
  Alert.alert(title, body, [
    { text: '취소', style: 'cancel' },
    { text: ok, style: 'destructive', onPress: run },
  ]);
};

export function TeamScreen(p: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<null | 'new' | 'share' | 'join'>(null);
  const [input, setInput] = useState('');
  const [nameInput, setNameInput] = useState(p.displayName ?? '');
  const [openId, setOpenId] = useState<string | null>(null);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [editName, setEditName] = useState(false);

  // 초대 링크로 열렸으면 코드 칸을 미리 채움
  useEffect(() => {
    if (p.initialCode) {
      setMode('join');
      setInput(p.initialCode);
      p.onCodeUsed?.();
    }
  }, [p.initialCode]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setErr(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(null);
    }
  };
  const flash = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(null), 2500);
  };

  const shared = p.groups.filter((g) => g.spaceId);
  const personal = p.groups.filter((g) => !g.spaceId);

  const { toMe, byMe } = useMemo(() => {
    const toMe: { t: Task; label: string; late: boolean }[] = [];
    const byMe: { t: Task; label: string; status: 'done' | 'late' | 'open' }[] = [];
    for (const t of p.tasks) {
      if (!t.spaceId || !t.assignee) continue;
      const b = bucketOf(t, p.now);
      if (!b) continue;
      const when = whenLabel(t, b.occ, p.now);
      if (t.assignee === p.me && t.assignedBy !== p.me && b.bucket !== 'done') {
        toMe.push({ t, label: `${p.names[t.assignedBy ?? ''] ?? '팀원'}님이 맡김${when ? ' · ' + when : ''}`, late: b.bucket === 'overdue' });
      } else if (t.assignedBy === p.me && t.assignee !== p.me) {
        byMe.push({
          t,
          label: `👤 ${p.names[t.assignee] ?? '팀원'}${when ? ' · ' + when : ''}`,
          status: b.bucket === 'done' ? 'done' : b.bucket === 'overdue' ? 'late' : 'open',
        });
      }
    }
    const rank = { late: 0, open: 1, done: 2 };
    byMe.sort((a, b) => rank[a.status] - rank[b.status]);
    return { toMe, byMe };
  }, [p.tasks, p.now, p.me, p.names]);

  if (!p.loggedIn) {
    return (
      <View style={{ flex: 1 }}>
        <Header sub="가족·팀과 함께" />
        <View style={{ paddingHorizontal: 16 }}>
          <View style={s.hero}>
            <View style={s.heroIcon}>
              <Icon name="team" size={26} color="#fff" />
            </View>
            <Text style={s.heroTitle}>함께 일하는 사람의 일까지 챙겨요</Text>
            <Text style={s.heroText}>목록을 같이 쓰고, 일을 맡기고, 끝나면 소식을 받아요. 맡긴 일이 밀리면 비서가 대신 확인 요청을 보내 드려요.</Text>
            <Pressable style={s.dark} onPress={p.onLogin}>
              <Text style={s.darkText}>로그인하고 시작하기</Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  const needName = !p.displayName?.trim();
  const showName = needName || editName;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Header sub={shared.length ? `함께 쓰는 목록 ${shared.length}개` : '가족·팀과 함께'} />
        <View style={{ paddingHorizontal: 16, gap: 10 }}>
          {/* 내 이름 */}
          {showName ? (
            <View style={s.card}>
              <Text style={s.cardTitle}>팀에 보일 내 이름</Text>
              <Text style={s.small}>맡긴 사람·끝낸 사람으로 이 이름이 보여요.</Text>
              <View style={s.inputRow}>
                <TextInput value={nameInput} onChangeText={setNameInput} placeholder="예) 모세" style={s.input} placeholderTextColor={C.sub} />
                <Pressable
                  style={[s.dark, s.inlineBtn, !nameInput.trim() && { opacity: 0.4 }]}
                  disabled={!nameInput.trim()}
                  onPress={async () => {
                    if (await run('name', () => p.setDisplayName(nameInput))) setEditName(false);
                  }}
                >
                  <Text style={s.darkText}>저장</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* 나에게 맡긴 일 */}
          {toMe.length > 0 && (
            <>
              <Text style={s.section}>나에게 맡긴 일 {toMe.length}</Text>
              {toMe.map(({ t, label, late }) => (
                <Pressable key={t.id} style={[s.row, late && { backgroundColor: C.warnBg }]} onPress={() => p.onOpenTask(t)}>
                  <Pressable onPress={() => p.onToggle(t)} hitSlop={12} style={[s.check, { borderColor: late ? C.danger : '#0E7490' }]} accessibilityRole="checkbox" accessibilityLabel="완료" />
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowTitle}>{t.title}</Text>
                    <Text style={[s.small, late && { color: C.dangerText }]}>{label}</Text>
                  </View>
                </Pressable>
              ))}
            </>
          )}

          {/* 내가 맡긴 일 */}
          {byMe.length > 0 && (
            <>
              <Text style={s.section}>내가 맡긴 일 {byMe.length}</Text>
              {byMe.map(({ t, label, status }) => (
                <Pressable key={t.id} style={s.row} onPress={() => p.onOpenTask(t)}>
                  <View style={[s.badge, status === 'done' ? s.badgeDone : status === 'late' ? s.badgeLate : s.badgeOpen]}>
                    <Text style={[s.badgeText, status === 'done' && { color: '#1C6B4C' }, status === 'late' && { color: C.dangerText }]}>
                      {status === 'done' ? '완료' : status === 'late' ? '밀림' : '진행 중'}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.rowTitle, status === 'done' && { color: C.sub, textDecorationLine: 'line-through' }]}>{t.title}</Text>
                    <Text style={s.small}>{label}</Text>
                  </View>
                </Pressable>
              ))}
            </>
          )}

          {/* 함께 쓰는 목록 */}
          <Text style={s.section}>함께 쓰는 목록</Text>
          {shared.length === 0 && (
            <View style={s.card}>
              <Text style={s.small}>아직 없어요. 아래에서 새 목록을 만들거나, 지금 쓰는 그룹을 함께 쓰거나, 받은 초대 코드로 참여하세요.</Text>
            </View>
          )}
          {shared.map((g) => {
            const people = p.members.filter((m) => m.spaceId === g.spaceId);
            const mine = people.find((m) => m.userId === p.me);
            const list = p.tasks.filter((t) => t.groupId === g.id);
            const open = list.filter((t) => {
              const b = bucketOf(t, p.now);
              return b && b.bucket !== 'done';
            }).length;
            const expanded = openId === g.id;
            const code = codes[g.spaceId!];
            return (
              <View key={g.id} style={s.card}>
                <Pressable onPress={() => setOpenId(expanded ? null : g.id)} style={{ gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={[s.dot, { backgroundColor: g.color }]} />
                    <Text style={[s.cardTitle, { flex: 1 }]}>{g.name}</Text>
                    <Text style={s.small}>{expanded ? '접기' : '열기'}</Text>
                  </View>
                  <Text style={s.small}>
                    {people.map((m) => (m.userId === p.me ? '나' : m.name || '이름 없음')).join(', ') || '나'} · 남은 일 {open}개
                  </Text>
                </Pressable>
                {expanded && (
                  <View style={{ gap: 8, marginTop: 8 }}>
                    {people.map((m) => (
                      <View key={m.userId} style={s.memberRow}>
                        <Text style={s.memberName}>
                          {m.userId === p.me ? `${m.name || '나'} (나)` : m.name || '이름 없음'}
                          {m.role === 'owner' ? ' · 만든 사람' : ''}
                        </Text>
                        {mine?.role === 'owner' && m.userId !== p.me && (
                          <Pressable
                            hitSlop={8}
                            onPress={() => confirmAsk('내보낼까요?', `${m.name}님이 '${g.name}' 목록을 더 이상 볼 수 없어요.`, '내보내기', () => run('rm', () => p.removeMember(g.spaceId!, m.userId)))}
                          >
                            <Text style={s.link}>내보내기</Text>
                          </Pressable>
                        )}
                      </View>
                    ))}
                    {!!code && (
                      <View style={s.codeBox}>
                        <Text style={s.small}>초대 코드 (7일간)</Text>
                        <Text style={s.code} selectable>
                          {code}
                        </Text>
                      </View>
                    )}
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Pressable
                        style={[s.dark, { flex: 1 }]}
                        onPress={() =>
                          run('inv', async () => {
                            const c = await p.createInvite(g.spaceId!);
                            setCodes((x) => ({ ...x, [g.spaceId!]: c }));
                            const r = await shareInvite(g.name, c);
                            if (r === 'copied') flash('초대 메시지를 복사했어요');
                          })
                        }
                      >
                        {busy === 'inv' ? <ActivityIndicator color="#fff" /> : <Text style={s.darkText}>초대하기</Text>}
                      </Pressable>
                      <Pressable
                        style={s.light}
                        onPress={() =>
                          confirmAsk('이 목록에서 나갈까요?', `'${g.name}' 목록과 그 안의 일이 내 화면에서 사라져요. 다른 사람들은 계속 써요.`, '나가기', () =>
                            run('leave', () => p.leaveSpace(g.spaceId!)),
                          )
                        }
                      >
                        <Text style={[s.lightText, { color: C.danger }]}>나가기</Text>
                      </Pressable>
                    </View>
                  </View>
                )}
              </View>
            );
          })}

          {/* 만들기 / 함께 쓰기 / 참여 */}
          <View style={s.actions}>
            <Chip label="＋ 새 목록 만들기" active={mode === 'new'} onPress={() => { setMode(mode === 'new' ? null : 'new'); setInput(''); }} />
            {personal.length > 0 && <Chip label="내 그룹 함께 쓰기" active={mode === 'share'} onPress={() => setMode(mode === 'share' ? null : 'share')} />}
            <Chip label="코드로 참여" active={mode === 'join'} onPress={() => { setMode(mode === 'join' ? null : 'join'); setInput(''); }} />
          </View>

          {mode === 'new' && (
            <View style={s.card}>
              <Text style={s.cardTitle}>새 함께 쓰는 목록</Text>
              <Text style={s.small}>예) 가족 장보기, 센터 운영, 주일 준비</Text>
              <View style={s.inputRow}>
                <TextInput value={input} onChangeText={setInput} placeholder="목록 이름" style={s.input} placeholderTextColor={C.sub} autoFocus />
                <Pressable
                  style={[s.dark, s.inlineBtn, !input.trim() && { opacity: 0.4 }]}
                  disabled={!input.trim() || !!busy}
                  onPress={async () => {
                    if (await run('new', () => p.createSharedList(input))) {
                      setMode(null);
                      flash('목록을 만들었어요. 초대하기로 사람을 불러보세요');
                    }
                  }}
                >
                  {busy === 'new' ? <ActivityIndicator color="#fff" /> : <Text style={s.darkText}>만들기</Text>}
                </Pressable>
              </View>
            </View>
          )}

          {mode === 'share' && (
            <View style={s.card}>
              <Text style={s.cardTitle}>어떤 그룹을 함께 쓸까요?</Text>
              <Text style={s.small}>그룹 안의 할 일도 함께 옮겨져서, 초대한 사람도 보고 체크할 수 있어요.</Text>
              <View style={[s.actions, { marginTop: 6 }]}>
                {personal.map((g) => (
                  <Chip
                    key={g.id}
                    label={g.name}
                    color={g.color}
                    onPress={() =>
                      confirmAsk(`'${g.name}'을 함께 쓸까요?`, '그룹과 그 안의 할 일을 초대한 사람도 보게 돼요.', '함께 쓰기', async () => {
                        if (await run('share', () => p.shareGroup(g.id))) {
                          setMode(null);
                          setOpenId(g.id);
                          flash(`'${g.name}'을 함께 쓰는 목록으로 바꿨어요`);
                        }
                      })
                    }
                  />
                ))}
              </View>
            </View>
          )}

          {mode === 'join' && (
            <View style={s.card}>
              <Text style={s.cardTitle}>초대 코드로 참여</Text>
              <View style={s.inputRow}>
                <TextInput
                  value={input}
                  onChangeText={(v) => setInput(v.toUpperCase())}
                  placeholder="6자리 코드"
                  autoCapitalize="characters"
                  style={[s.input, { letterSpacing: 3, fontWeight: '600' }]}
                  placeholderTextColor={C.sub}
                  maxLength={6}
                />
                <Pressable
                  style={[s.dark, s.inlineBtn, input.trim().length !== 6 && { opacity: 0.4 }]}
                  disabled={input.trim().length !== 6 || !!busy}
                  onPress={async () => {
                    if (needName && nameInput.trim()) await p.setDisplayName(nameInput);
                    if (await run('join', () => p.joinByCode(input))) {
                      setMode(null);
                      flash('참여했어요');
                    }
                  }}
                >
                  {busy === 'join' ? <ActivityIndicator color="#fff" /> : <Text style={s.darkText}>참여</Text>}
                </Pressable>
              </View>
            </View>
          )}

          {!!err && <Text style={s.err}>{err}</Text>}

          {!showName && (
            <Pressable onPress={() => { setNameInput(p.displayName ?? ''); setEditName(true); }} hitSlop={8}>
              <Text style={[s.small, { textAlign: 'center', marginTop: 6 }]}>팀에 보이는 내 이름: {p.displayName} · 바꾸기</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
      {toast && (
        <View style={s.toast}>
          <Text style={s.toastText}>{toast}</Text>
        </View>
      )}
    </View>
  );
}

function Header({ sub }: { sub: string }) {
  return (
    <View style={s.header}>
      <Text style={s.sub}>{sub}</Text>
      <Text style={s.h1} accessibilityRole="header">
        팀
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  header: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 12 },
  sub: { fontSize: 13, color: C.sub },
  h1: { fontSize: 26, fontWeight: '700', color: C.text, marginTop: 4, letterSpacing: -0.5 },
  hero: { backgroundColor: C.card, borderRadius: 18, padding: 18, gap: 8 },
  heroIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.ink, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  heroTitle: { fontSize: 18, fontWeight: '700', color: C.text },
  heroText: { fontSize: 14, color: C.sub2, lineHeight: 21, marginBottom: 6 },
  section: { fontSize: 13, fontWeight: '700', color: C.sub2, marginTop: 8, marginLeft: 4 },
  card: { backgroundColor: C.card, borderRadius: 18, padding: 14, gap: 4 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: C.text },
  small: { fontSize: 13, color: C.sub2, lineHeight: 19 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.cardSolid, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14 },
  rowTitle: { fontSize: 15, fontWeight: '500', color: C.text },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 2 },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10 },
  badgeText: { fontSize: 12, fontWeight: '700', color: '#1F5FD1' },
  badgeDone: { backgroundColor: '#E3F4EC' },
  badgeLate: { backgroundColor: '#FDE7E3' },
  badgeOpen: { backgroundColor: '#E6EEFC' },
  memberRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  memberName: { fontSize: 14, color: C.text },
  link: { fontSize: 13, color: C.danger },
  codeBox: { backgroundColor: '#F4F2EF', borderRadius: 12, padding: 12, alignItems: 'center', gap: 2 },
  code: { fontSize: 26, fontWeight: '800', letterSpacing: 6, color: C.text },
  actions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 },
  inputRow: { flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'center' },
  input: { flex: 1, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: C.line, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: C.text },
  dark: { backgroundColor: C.ink, borderRadius: 22, minHeight: 44, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  inlineBtn: { minHeight: 42 },
  darkText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  light: { backgroundColor: '#fff', borderRadius: 22, minHeight: 44, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line },
  lightText: { fontSize: 15, fontWeight: '600', color: C.text },
  err: { color: C.dangerText, fontSize: 13, textAlign: 'center' },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 16, backgroundColor: C.ink, borderRadius: 14, padding: 14 },
  toastText: { color: '#fff', fontSize: 14, textAlign: 'center' },
});

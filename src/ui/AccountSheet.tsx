import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import type { Session } from '@supabase/supabase-js';
import { appleAvailable, sendEmailLink, signInWithApple, signInWithGoogle, signOut } from '../auth';
import { C } from './theme';
import { deleteAccount } from '../calls';

interface Props {
  visible: boolean;
  session: Session | null;
  syncing: boolean;
  syncError: string | null;
  onSync: () => void;
  onClose: () => void;
  onDeleted?: () => void;
}

export function AccountSheet({ visible, session, syncing, syncError, onSync, onClose, onDeleted }: Props) {
  const [del, setDel] = useState<'idle' | 'ask' | 'busy'>('idle');
  const [apple, setApple] = useState(false);
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    appleAvailable().then(setApple);
  }, []);

  const doApple = async () => {
    setBusy(true);
    const err = await signInWithApple();
    setBusy(false);
    setMsg(err);
  };

  const doGoogle = async () => {
    setBusy(true);
    const err = await signInWithGoogle();
    setBusy(false);
    setMsg(err);
  };

  const doEmail = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setMsg('이메일 주소를 확인해주세요');
    setBusy(true);
    const err = await sendEmailLink(email);
    setBusy(false);
    setMsg(err ?? (Platform.OS === 'web' ? '메일을 보냈어요. 이 브라우저에서 메일의 링크를 열면 로그인돼요.' : '메일을 보냈어요. 이 폰에서 메일의 링크를 누르면 로그인돼요.'));
  };

  const user = session?.user;
  const name = (user?.user_metadata?.full_name as string | undefined) ?? user?.email ?? '';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={s.header}>
        <View style={{ width: 40 }} />
        <Text style={s.title}>계정 · 동기화</Text>
        <Pressable onPress={onClose} hitSlop={10}>
          <Text style={s.btn}>닫기</Text>
        </Pressable>
      </View>
      <View style={s.body}>
        {user ? (
          <>
            <View style={s.card}>
              <Text style={s.label}>로그인됨</Text>
              <Text style={s.big}>{name || '애플 계정'}</Text>
              <Text style={s.sub}>
                {syncing ? '동기화 중…' : syncError ? `동기화 오류: ${syncError}` : '할 일이 서버에 저장되고, 다른 기기와 맞춰져요.'}
              </Text>
              <Pressable onPress={onSync} style={s.secondary}>
                {syncing ? <ActivityIndicator /> : <Text style={s.secondaryText}>지금 동기화</Text>}
              </Pressable>
            </View>
            <Text style={s.note}>로그인하면 AI 비서, 아침 AI 브리핑, 저녁 점검, 앱을 오래 안 열어도 이어지는 서버 알림이 켜져요.</Text>
            <Pressable onPress={() => signOut()} style={[s.secondary, { marginTop: 24 }]}>
              <Text style={[s.secondaryText, { color: C.danger }]}>로그아웃</Text>
            </Pressable>
            {del === 'idle' ? (
              <Pressable onPress={() => setDel('ask')} style={{ marginTop: 18, alignItems: 'center' }} hitSlop={8}>
                <Text style={{ color: C.sub, fontSize: 13.5, textDecorationLine: 'underline' }}>계정 삭제</Text>
              </Pressable>
            ) : (
              <View style={[s.card, { marginTop: 18, gap: 8 }]}>
                <Text style={[s.big, { fontSize: 16 }]}>계정을 삭제할까요?</Text>
                <Text style={s.sub}>
                  서버에 있는 할 일·그룹·설정·AI 대화·통화 기록·붙인 파일과 로그인 계정이 모두 지워지고, 이 폰의 할 일도 지워져요. 되돌릴 수 없어요. 함께 쓰는 목록은 다른 사람에게 넘어가요.
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable onPress={() => setDel('idle')} style={[s.secondary, { flex: 1, marginTop: 0 }]}>
                    <Text style={s.secondaryText}>취소</Text>
                  </Pressable>
                  <Pressable
                    disabled={del === 'busy'}
                    onPress={async () => {
                      setDel('busy');
                      try {
                        await deleteAccount();
                        await signOut().catch(() => {});
                        onDeleted?.();
                        setDel('idle');
                        setMsg('계정과 데이터를 모두 지웠어요.');
                      } catch (e) {
                        setDel('ask');
                        setMsg(e instanceof Error ? e.message : String(e));
                      }
                    }}
                    style={[s.secondary, { flex: 1, marginTop: 0, backgroundColor: C.danger, borderColor: C.danger }]}
                  >
                    {del === 'busy' ? <ActivityIndicator color="#fff" /> : <Text style={[s.secondaryText, { color: '#fff' }]}>영구 삭제</Text>}
                  </Pressable>
                </View>
              </View>
            )}
          </>
        ) : (
          <>
            <Text style={s.lead}>로그인하면 AI 비서와 서버 알림을 쓸 수 있고, 다른 기기와 할 일이 맞춰져요.{'\n'}로그인하지 않아도 지금처럼 쓸 수 있어요.</Text>
            {apple && Platform.OS === 'ios' && (
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                cornerRadius={12}
                style={{ height: 50, marginTop: 20 }}
                onPress={doApple}
              />
            )}
            <Pressable onPress={doGoogle} disabled={busy} style={s.google} accessibilityRole="button" accessibilityLabel="Google로 로그인">
              <Text style={s.gMark}>G</Text>
              <Text style={s.googleText}>Google로 로그인</Text>
            </Pressable>
            <Text style={[s.label, { marginTop: 28 }]}>이메일로 로그인</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={C.sub}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              style={s.input}
              onSubmitEditing={doEmail}
            />
            <Pressable onPress={doEmail} style={s.primary} disabled={busy}>
              {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>로그인 링크 받기</Text>}
            </Pressable>
          </>
        )}
        {!!msg && <Text style={s.msg}>{msg}</Text>}
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  google: { height: 50, marginTop: 12, borderRadius: 12, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DADCE0', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  gMark: { fontSize: 18, fontWeight: '800', color: '#4285F4' },
  googleText: { fontSize: 16, fontWeight: '600', color: '#1F1F1F' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, backgroundColor: C.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  title: { fontSize: 16, fontWeight: '700', color: C.text },
  btn: { fontSize: 16, color: C.accent },
  body: { flex: 1, backgroundColor: C.bg, padding: 20 },
  lead: { fontSize: 15, color: C.text, lineHeight: 22 },
  card: { backgroundColor: C.card, borderRadius: 14, padding: 16 },
  label: { fontSize: 13, fontWeight: '700', color: C.sub, marginBottom: 6 },
  big: { fontSize: 18, fontWeight: '700', color: C.text },
  sub: { fontSize: 13.5, color: C.sub, marginTop: 6 },
  note: { fontSize: 13, color: C.sub, marginTop: 14, lineHeight: 19 },
  input: { backgroundColor: C.card, borderRadius: 12, padding: 14, fontSize: 16, color: C.text },
  primary: { backgroundColor: C.accent, borderRadius: 12, padding: 15, alignItems: 'center', marginTop: 10 },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  secondary: { backgroundColor: C.card, borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line },
  secondaryText: { color: C.accent, fontWeight: '600', fontSize: 15 },
  msg: { marginTop: 16, fontSize: 14, color: C.text, lineHeight: 20 },
});

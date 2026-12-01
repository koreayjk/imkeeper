import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as Linking from 'expo-linking';
import * as AppleAuthentication from 'expo-apple-authentication';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { unregisterDevice } from './notify';

export function useSession() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));

    // 이메일 로그인 링크(imbiseo://auth?code=...)로 앱이 열렸을 때
    const handle = async (url: string | null) => {
      if (!url) return;
      const { queryParams } = Linking.parse(url);
      const code = queryParams?.code;
      if (typeof code === 'string') {
        await supabase.auth.exchangeCodeForSession(code);
        // 웹: 주소창의 ?code= 지우기
        if (Platform.OS === 'web' && typeof window !== 'undefined') window.history.replaceState(null, '', window.location.pathname);
      }
    };
    Linking.getInitialURL().then(handle);
    const sub = Linking.addEventListener('url', ({ url }) => handle(url));
    return () => {
      data.subscription.unsubscribe();
      sub.remove();
    };
  }, []);

  return { session, loading };
}

export const appleAvailable = async () =>
  Platform.OS === 'ios' && (await AppleAuthentication.isAvailableAsync().catch(() => false));

export async function signInWithApple(): Promise<string | null> {
  try {
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
    });
    if (!cred.identityToken) return '애플 로그인 정보를 받지 못했어요';
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: cred.identityToken });
    if (error) return error.message;
    const name = [cred.fullName?.familyName, cred.fullName?.givenName].filter(Boolean).join('');
    if (name) await supabase.auth.updateUser({ data: { full_name: name } });
    return null;
  } catch (e: unknown) {
    if ((e as { code?: string })?.code === 'ERR_REQUEST_CANCELED') return null;
    return e instanceof Error ? e.message : String(e);
  }
}

/** 구글 로그인 — 웹은 이 페이지로 돌아와서(?code=), 앱은 로그인 창을 띄웠다가 imbiseo://auth 로 돌아옴 */
export async function signInWithGoogle(): Promise<string | null> {
  try {
    const web = Platform.OS === 'web' && typeof window !== 'undefined';
    const redirectTo = web ? window.location.origin + window.location.pathname : Linking.createURL('auth');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: !web, queryParams: { prompt: 'select_account' } },
    });
    if (error) return error.message;
    if (web) return null; // 페이지가 구글로 넘어감
    const WebBrowser = await import('expo-web-browser');
    const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (res.type !== 'success') return null;
    const code = Linking.parse(res.url).queryParams?.code;
    if (typeof code !== 'string') return '구글 로그인을 마치지 못했어요';
    const { error: e2 } = await supabase.auth.exchangeCodeForSession(code);
    return e2 ? e2.message : null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

export async function sendEmailLink(email: string): Promise<string | null> {
  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim(),
    options: {
      emailRedirectTo: Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin + window.location.pathname : Linking.createURL('auth'),
      shouldCreateUser: true,
    },
  });
  return error ? error.message : null;
}

export async function signOut() {
  await unregisterDevice().catch(() => {});
  await supabase.auth.signOut();
}

// 함께 쓰는 목록: 서버 알림 요청, 초대 메시지
import { Platform, Share } from 'react-native';
import { supabase } from './supabase';
import type { Member } from './types';

export type TeamEvent = 'assigned' | 'done' | 'remind';

/** 맡김·완료·확인 요청을 상대 폰으로 바로 보냄 (실패해도 앱 동작엔 영향 없음) */
export function notifyTeam(type: TeamEvent, spaceId: string, taskId: string) {
  supabase.functions.invoke('biseo/notify', { body: { type, spaceId, taskId } }).catch(() => {});
}

export function inviteLink(code: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return `${window.location.origin}${window.location.pathname}?join=${code}`;
  return `imbiseo://join?code=${code}`;
}

export async function shareInvite(listName: string, code: string) {
  const message = `IM Keeper '${listName}' 목록에 초대해요.\n앱 → 팀 → '코드로 참여'에 ${code} 를 넣어 주세요.\n${inviteLink(code)}`;
  try {
    if (Platform.OS === 'web') {
      const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { share?: (d: { text: string }) => Promise<void> }) : null;
      if (nav?.share) await nav.share({ text: message });
      else await nav?.clipboard?.writeText(message);
      return nav?.share ? 'shared' : 'copied';
    }
    await Share.share({ message });
    return 'shared';
  } catch {
    return 'failed';
  }
}

/** 목록별 사람 이름표 */
export function nameMap(members: Member[], me: string | null, myName?: string): Record<string, string> {
  const m: Record<string, string> = {};
  for (const x of members) m[x.userId] = x.name || '이름 없음';
  if (me) m[me] = myName?.trim() || m[me] || '나';
  return m;
}

/** @이름 → 그 목록의 사람 */
export function matchMember(members: Member[], spaceId: string | undefined, name?: string): string | undefined {
  if (!spaceId || !name) return undefined;
  const n = name.toLowerCase();
  const list = members.filter((m) => m.spaceId === spaceId);
  return (list.find((m) => m.name.toLowerCase() === n) ?? list.find((m) => m.name.toLowerCase().startsWith(n)))?.userId;
}

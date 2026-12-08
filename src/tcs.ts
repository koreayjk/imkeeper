// TCS 연결 — 관리자가 TCS 데일리보고서 · 주간 미팅 기록 제출 현황을 받아 봄
import { Linking, Platform } from 'react-native';
import { supabase, tz } from './supabase';

export interface TcsPerson { id: string; name: string; phone?: string | null; at?: string; url?: string }
export interface TcsDaily { id: string; name: string; icon: string; notebook: string; due: string; wrote: TcsPerson[]; missing: TcsPerson[] }
export interface TcsMeeting { id: string; name: string; icon: string; notebook: string; start: string | null; end: string | null; part: string | null; records: { by: string; at: string; url: string }[] }
export type ReportState = 'none' | 'draft' | 'submitted' | 'late';
export interface TcsReport {
  id: string; title: string; freq: string; due: string; period: string;
  mine: { status: ReportState; edited: boolean; url: string | null } | null;
  who?: { id: string; name: string; status: ReportState; edited: boolean; url: string | null }[];
}
export const REPORT_STATE_KO: Record<ReportState, string> = { none: '미작성', draft: '작성 중', submitted: '제출됨', late: '지각 제출' };
export interface TcsStatus {
  date: string;
  dow: number;
  now: number | null;
  me: { id: string; name: string; role: string; admin: boolean };
  community: { id: string; name: string } | null;
  daily: TcsDaily[];
  meetings: TcsMeeting[];
  reports?: TcsReport[];
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('biseo-tcs', { body: { tz: tz(), ...body } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    let m = error.message;
    try {
      const j = ctx ? await ctx.json() : null;
      if (j?.error) m = j.error;
    } catch {
      // 그대로
    }
    throw new Error(m);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

export const tcsLink = (code: string) => call<{ ok: boolean; member: { name: string; role: string }; community: { id: string; name: string } | null; status: TcsStatus | null }>({ action: 'link', code });
export const tcsStatus = (date?: string) => call<{ linked: boolean; alerts?: boolean; status?: TcsStatus }>({ action: 'status', date });
export const tcsCommunities = () => call<{ communities: { id: string; name: string }[] }>({ action: 'communities' });
export const tcsSettings = (p: { alerts?: boolean; community?: string; communityName?: string }) => call<{ ok: boolean }>({ action: 'settings', ...p });
export const tcsUnlink = () => call<{ ok: boolean }>({ action: 'unlink' });

export const ROLE_KO: Record<string, string> = {
  super_admin: '총관리자', community_admin: '관리자', vice_admin: '부총관리자', teacher: '교사', staff: '간사', admin_officer: '행정담당',
};

export const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export function dial(phone: string) {
  Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() => {});
}
export function textMsg(phone: string, body: string) {
  const sep = Platform.OS === 'ios' ? '&' : '?';
  Linking.openURL(`sms:${phone.replace(/[^\d+]/g, '')}${sep}body=${encodeURIComponent(body)}`).catch(() => {});
}

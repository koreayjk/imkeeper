// 전화 비서 · 계정 삭제 — 서버 함수 호출
import { supabase, tz } from './supabase';

export interface CallRow {
  id: string;
  task_id: string | null;
  space_id: string | null;
  target_kind: 'member' | 'business';
  to_name: string;
  to_number: string;
  lang: 'ko' | 'en';
  goal: string;
  questions: string[];
  status: 'queued' | 'calling' | 'ringing' | 'in-progress' | 'done' | 'no-answer' | 'failed';
  summary: string | null;
  answers: { reachedPerson?: boolean; answers?: { question?: string; answer?: string; answered?: boolean }[]; followUp?: string } | null;
  transcript: string | null;
  recording_url: string | null;
  ended_reason: string | null;
  created_at: string;
}

export const ACTIVE: CallRow['status'][] = ['queued', 'calling', 'ringing', 'in-progress'];

export const STATUS_KO: Record<CallRow['status'], string> = {
  queued: '준비 중',
  calling: '거는 중',
  ringing: '신호 가는 중',
  'in-progress': '통화 중',
  done: '완료',
  'no-answer': '안 받음',
  failed: '실패',
};

/** 서버 함수 오류에서 사람이 읽을 말을 꺼냄 */
async function invoke<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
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
  return data as T;
}

export type CallTarget = { kind: 'member'; userId: string } | { kind: 'business'; name: string; phone: string };

export function startCall(p: {
  target: CallTarget;
  lang: 'ko' | 'en';
  goal: string;
  questions: string[];
  taskId?: string;
  spaceId?: string;
  businessConfirmed?: boolean;
}) {
  return invoke<{ ok: boolean; id: string; to: string }>('biseo/call', { ...p, tz: tz() });
}

export async function listCalls(): Promise<CallRow[]> {
  const { data, error } = await supabase.from('biseo_calls').select('*').order('created_at', { ascending: false }).limit(40);
  if (error) throw error;
  return (data ?? []) as CallRow[];
}

export async function deleteCall(id: string) {
  await supabase.from('biseo_calls').delete().eq('id', id);
}

export async function getProfile(userId: string): Promise<{ phone: string; call_ok: boolean }> {
  const { data } = await supabase.from('biseo_profiles').select('phone,call_ok').eq('user_id', userId).maybeSingle();
  return { phone: (data?.phone as string) ?? '', call_ok: !!data?.call_ok };
}

export async function saveProfile(userId: string, p: { phone: string; call_ok: boolean }) {
  const { error } = await supabase.from('biseo_profiles').upsert({ user_id: userId, phone: p.phone.trim() || null, call_ok: p.call_ok, updated_at: new Date().toISOString() });
  if (error) throw error;
}

/** 이 목록에서 비서 전화 받기를 켠 사람들 */
export async function callableMembers(spaceId: string): Promise<string[]> {
  const { data } = await supabase.rpc('biseo_callable_members', { p_space: spaceId });
  return ((data ?? []) as unknown[]).map((x) => (typeof x === 'string' ? x : (x as Record<string, string>).biseo_callable_members));
}

/** 미국·한국 번호를 +국가번호 형태로 */
export function normPhone(raw: string): string | null {
  const d = raw.replace(/[^\d+]/g, '');
  if (/^\+1\d{10}$/.test(d) || /^\+82\d{8,10}$/.test(d)) return d;
  if (/^1?\d{10}$/.test(d)) return '+1' + d.slice(-10);
  if (/^0\d{8,10}$/.test(d)) return '+82' + d.slice(1);
  return null;
}

export function deleteAccount() {
  return invoke<{ ok: boolean }>('biseo/delete-account', { confirm: 'DELETE' });
}

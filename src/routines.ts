// 맞춤 루틴 — 사용자가 말로 정한 "매일 ○시에 ○○ 알려줘"를 서버가 그 시간에 AI로 실행 (읽기 전용)
import { supabase, tz } from './supabase';
import { dateKey } from './dates';

export interface Routine {
  id: string;
  title: string;
  instruction: string;
  time: string;
  weekdays: number[];
  needs_web: boolean;
  domains: string[];
  enabled: boolean;
  last_run_at: string | null;
  last_result: string | null;
  last_error: string | null;
}

export interface RoutineDraft {
  title: string;
  instruction: string;
  time: string;
  weekdays: number[];
  needsWeb: boolean;
  /** 사용자가 지정한 사이트 (비어 있으면 웹 전체) */
  domains: string[];
}

export const MAX_ROUTINES = 5;

async function call<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(`biseo-routine/${path}`, { body });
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

const COLS = 'id,title,instruction,time,weekdays,needs_web,domains,enabled,last_run_at,last_result,last_error';

export async function listRoutines(): Promise<Routine[]> {
  const { data, error } = await supabase.from('biseo_routines').select(COLS).order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Routine[];
}

/** 말 → 루틴 초안 (서버 AI). 안 되는 요청이면 reason 이 옴 */
export const parseRoutine = (text: string) =>
  call<({ ok: true } & RoutineDraft) | { ok: false; reason: string }>('parse', { text, today: dateKey(Date.now()) });

export async function saveRoutine(d: RoutineDraft): Promise<void> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error('로그인이 필요해요');
  const { error } = await supabase.from('biseo_routines').insert({
    user_id: u.user.id,
    title: d.title.trim() || '맞춤 루틴',
    instruction: d.instruction.trim(),
    time: d.time,
    weekdays: d.weekdays,
    needs_web: d.needsWeb,
    domains: d.domains,
    tz: tz(),
  });
  if (error) throw new Error(error.message);
}

export async function updateRoutine(id: string, patch: Partial<Pick<Routine, 'enabled' | 'title' | 'time' | 'weekdays'>>): Promise<void> {
  const { error } = await supabase.from('biseo_routines').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteRoutine(id: string): Promise<void> {
  const { error } = await supabase.from('biseo_routines').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** 지금 한 번 실행해서 결과 보기 */
export const runRoutineNow = (id: string) => call<{ ok: boolean; message?: string; error?: string }>('run', { id });

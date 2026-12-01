// 아이젠하워 매트릭스: 중요/급함 4칸
//  중요함 = AI가 판단(사용자가 바꿀 수 있음, task.imp)
//  급함   = 마감에서 자동 계산 (밀림·48시간 이내·🚩긴급). 사용자가 칸을 직접 고르면(quadFix) 그게 우선
import { bucketOf } from './logic';
import { DAY } from './dates';
import type { Task } from './types';

export type Quad = 1 | 2 | 3 | 4;

export const QUADS: Record<Quad, { name: string; sub: string; hint: string; color: string; bg: string }> = {
  1: { name: '지금 하기', sub: '중요 · 급함', hint: '먼저 끝내세요', color: '#D9483B', bg: '#FDECE9' },
  2: { name: '계획하기', sub: '중요 · 안 급함', hint: '시간을 정해 두세요', color: '#2F7CF6', bg: '#EAF1FE' },
  3: { name: '빨리 처리', sub: '안 중요 · 급함', hint: '짧게 끝내거나 맡기세요', color: '#E8833A', bg: '#FDF1E7' },
  4: { name: '줄이기', sub: '안 중요 · 안 급함', hint: '미루거나 빼도 돼요', color: '#6E6E73', bg: '#F0F0F2' },
};

/** 마감이 지났거나 48시간 이내거나 🚩긴급이면 급함 */
export function isUrgent(t: Task, now: number): boolean {
  if (t.urgent) return true;
  const b = bucketOf(t, now);
  if (!b?.occ) return false;
  if (b.bucket === 'overdue') return true;
  return b.occ.dueAt - now <= 2 * DAY;
}

/** 이 할 일의 칸. 아직 중요함을 판단하지 않았으면 q 는 null */
export function quadOf(t: Task, now: number): { q: Quad | null; fixed: boolean; urgent: boolean } {
  const urgent = isUrgent(t, now);
  if (t.quadFix) return { q: t.quadFix, fixed: true, urgent };
  if (t.imp === undefined) return { q: null, fixed: false, urgent };
  return { q: t.imp ? (urgent ? 1 : 2) : urgent ? 3 : 4, fixed: false, urgent };
}

/** 칸 → 중요함 (칸을 직접 옮길 때 중요함도 같이 맞춰 둠) */
export const importantOf = (q: Quad) => q === 1 || q === 2;

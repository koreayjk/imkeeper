export type Repeat = 'once' | 'daily' | 'weekly' | 'monthly';
export type Strength = 'normal' | 'strong';

export interface Group {
  id: string;
  name: string;
  color: string;
  sort?: number;
  updatedAt?: number;
}

export interface Task {
  id: string;
  title: string;
  groupId: string;
  repeat: Repeat;
  /** once: 'YYYY-MM-DD' (없으면 '언제든') */
  date?: string;
  /** 'HH:MM' (없으면 하루 종일 — 아침 9시에 알림) */
  time?: string;
  /** daily: 활성 요일 0(일)~6(토). 비어 있으면 매일 */
  weekdays?: number[];
  /** weekly: 마감 요일 0~6 */
  weekday?: number;
  /** monthly: 마감일 1~31 */
  monthDay?: number;
  strength: Strength;
  /** 완료한 주기 key → 완료 시각 */
  done: Record<string, number>;
  snoozeUntil?: number;
  snoozeKey?: string;
  note?: string;
  createdAt: number;
  updatedAt?: number;
}

export type Draft = Omit<Task, 'id' | 'done' | 'createdAt' | 'updatedAt'> & { id?: string };

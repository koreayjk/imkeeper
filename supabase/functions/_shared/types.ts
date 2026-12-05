export type Repeat = 'once' | 'daily' | 'weekly' | 'monthly';
export type Strength = 'normal' | 'strong';

export interface Group {
  id: string;
  name: string;
  color: string;
  sort?: number;
  updatedAt?: number;
  /** 함께 쓰는 목록이면 그 목록 id */
  spaceId?: string;
}

/** 저장한 장소 (집·센터·교회 등) */
export interface Place {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** 미터 */
  radius: number;
}

/** 붙인 링크 */
export interface LinkAttachment {
  url: string;
  title?: string;
}

/** 붙인 파일 (Supabase Storage biseo-files 버킷 경로) */
export interface FileAttachment {
  path: string;
  name: string;
  size?: number;
  mime?: string;
}

/** 하위 항목 (예: 수련회 준비 → 장소 예약, 간식) */
export interface Subtask {
  id: string;
  title: string;
}

/** 미리 알림 선택지 (분) */
export const EARLY_OPTIONS: { m: number; label: string }[] = [
  { m: 10, label: '10분 전' },
  { m: 60, label: '1시간 전' },
  { m: 180, label: '3시간 전' },
  { m: 1440, label: '하루 전' },
  { m: 2880, label: '이틀 전' },
  { m: 10080, label: '일주일 전' },
];

/** 함께 쓰는 목록의 사람 */
export interface Member {
  spaceId: string;
  userId: string;
  name: string;
  role: 'owner' | 'member';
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
  /** 마감 N일 전 오후 4시에 미리 알림 (비서가 습관을 보고 제안) */
  leadDays?: number;
  /** 미리 알림: 마감 N분 전 (60 = 1시간 전, 1440 = 하루 전). 시간이 없는 일은 그날 아침 알림 기준 */
  early?: number[];
  /** 🚩 긴급 — '긴급' 모아보기에 모이고, 강한 알림처럼 끝낼 때까지 울림 */
  urgent?: boolean;
  /** 하위 항목 */
  subtasks?: Subtask[];
  /** 아이젠하워: 중요한 일인가 (AI가 판단, 사용자가 바꿀 수 있음). 급함은 마감에서 자동 계산 */
  imp?: boolean;
  /** 사용자가 4칸 중 직접 고른 자리 (1 중요·급함 / 2 중요·안급함 / 3 안중요·급함 / 4 안중요·안급함) */
  quadFix?: 1 | 2 | 3 | 4;
  /** 회차 key → 끝낸 하위 항목 id (반복하는 일은 회차마다 새로 시작) */
  subDone?: Record<string, string[]>;
  note?: string;
  /** 장소 알림: 이 장소에 도착하거나(arrive) 떠날 때(leave) 알림 */
  placeId?: string;
  placeWhen?: 'arrive' | 'leave';
  links?: LinkAttachment[];
  files?: FileAttachment[];
  /** 함께 쓰는 목록에 있으면 그 목록 id (그룹을 따라감) */
  spaceId?: string;
  /** 맡은 사람 (없으면 누구나) */
  assignee?: string;
  assignedBy?: string;
  assignedAt?: number;
  /** 완료한 회차 key → 완료한 사람 */
  doneBy?: Record<string, string>;
  createdAt: number;
  updatedAt?: number;
}

export type Draft = Omit<Task, 'id' | 'done' | 'createdAt' | 'updatedAt'> & { id?: string };

/** 남이 맡은 일은 내 목록·알림에서 뺌 */
export const isMine = (t: Task, me: string | null) => !t.assignee || t.assignee === me;

/** 사람마다 다른 비서 세팅 (처음 세팅에서 정하고 더보기에서 다시 바꿈) */
export interface Settings {
  onboarded: boolean;
  templates: string[];
  focus: 'dawn' | 'morning' | 'afternoon' | 'night';
  briefingTime: string;
  eveningCheck: boolean;
  eveningTime: string;
  quietStart: number;
  quietEnd: number;
  defaultStrength: Strength;
  worksWithTeam: boolean;
  about?: string;
  /** 함께 쓰는 목록에서 보일 이름 */
  displayName?: string;
  /** 아이폰 캘린더(구글 포함) 일정 함께 보기 */
  showCalendar?: boolean;
  /** 저장한 장소 */
  places?: Place[];
  /** 비서 채팅이 제안한 동작을 바로 적용 (기본 켬, 되돌리기 가능) */
  autoApply?: boolean;
  /** 비서가 대화에서 오래 가는 사실을 기억 (기본 켬) */
  aiMemory?: boolean;
  updatedAt?: number;
}

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  templates: [],
  focus: 'morning',
  briefingTime: '07:30',
  eveningCheck: true,
  eveningTime: '21:00',
  quietStart: 23,
  quietEnd: 7,
  defaultStrength: 'normal',
  worksWithTeam: false,
  updatedAt: 0,
};

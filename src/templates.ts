import { Repeat, Strength } from './types';

export interface Routine {
  title: string;
  group: string;
  repeat: Repeat;
  time?: string;
  weekdays?: number[];
  weekday?: number;
  monthDay?: number;
  strength?: Strength;
}

export interface JobTemplate {
  id: string;
  name: string;
  hint: string;
  groups: { name: string; color: string }[];
  routines: Routine[];
}

const WEEKDAYS = [1, 2, 3, 4, 5];

/** 직업별 기본 템플릿: 고르면 그룹과 반복 업무가 깔림 */
export const TEMPLATES: JobTemplate[] = [
  {
    id: 'ministry',
    name: '목회·선교',
    hint: '설교 준비 · 심방 · 큐티',
    groups: [
      { name: '사역', color: '#7C5CD6' },
      { name: '설교·강의', color: '#E8833A' },
    ],
    routines: [
      { title: '아침 큐티', group: '사역', repeat: 'daily', time: '06:30' },
      { title: '주일 설교 준비', group: '설교·강의', repeat: 'weekly', weekday: 4, time: '14:00', strength: 'strong' },
      { title: '심방·연락', group: '사역', repeat: 'weekly', weekday: 2 },
      { title: '주보·광고 정리', group: '사역', repeat: 'weekly', weekday: 5 },
    ],
  },
  {
    id: 'academy',
    name: '학원·교육',
    hint: '수업 · 학부모 상담 · 수강료',
    groups: [
      { name: '학원 운영', color: '#2F7CF6' },
      { name: '학생 관리', color: '#0E7490' },
    ],
    routines: [
      { title: '수업 준비', group: '학원 운영', repeat: 'daily', weekdays: WEEKDAYS, time: '13:00' },
      { title: '학부모 상담 연락', group: '학생 관리', repeat: 'weekly', weekday: 3 },
      { title: '수강료 확인', group: '학원 운영', repeat: 'monthly', monthDay: 1, strength: 'strong' },
      { title: '주간 진도 점검', group: '학생 관리', repeat: 'weekly', weekday: 5 },
    ],
  },
  {
    id: 'business',
    name: '사업·자영업',
    hint: '매출 정산 · 발주 · 직원',
    groups: [
      { name: '사업', color: '#C2410C' },
      { name: '거래처', color: '#A16207' },
    ],
    routines: [
      { title: '매출 정산', group: '사업', repeat: 'daily', time: '21:00' },
      { title: '발주', group: '거래처', repeat: 'weekly', weekday: 1, time: '10:00' },
      { title: '직원 근무표', group: '사업', repeat: 'weekly', weekday: 0, time: '18:00' },
      { title: '세금·공과금', group: '사업', repeat: 'monthly', monthDay: 10, strength: 'strong' },
    ],
  },
  {
    id: 'office',
    name: '직장인',
    hint: '회의 · 주간 보고 · 결재',
    groups: [{ name: '회사', color: '#2F7CF6' }],
    routines: [
      { title: '오늘 할 일 정리', group: '회사', repeat: 'daily', weekdays: WEEKDAYS, time: '08:30' },
      { title: '주간 보고', group: '회사', repeat: 'weekly', weekday: 5, time: '16:00', strength: 'strong' },
      { title: '메일 정리', group: '회사', repeat: 'daily', weekdays: WEEKDAYS, time: '17:00' },
    ],
  },
  {
    id: 'freelance',
    name: '프리랜서',
    hint: '프로젝트 마감 · 견적 · 청구',
    groups: [
      { name: '프로젝트', color: '#14A38B' },
      { name: '행정', color: '#6E6E73' },
    ],
    routines: [
      { title: '진행 상황 공유', group: '프로젝트', repeat: 'weekly', weekday: 1, time: '10:00' },
      { title: '견적 회신 확인', group: '행정', repeat: 'daily', weekdays: WEEKDAYS, time: '11:00' },
      { title: '청구서 발행', group: '행정', repeat: 'monthly', monthDay: 25, strength: 'strong' },
    ],
  },
  {
    id: 'creator',
    name: '크리에이터',
    hint: '촬영 · 편집 · 업로드',
    groups: [{ name: '콘텐츠', color: '#D9486A' }],
    routines: [
      { title: '아이디어 메모', group: '콘텐츠', repeat: 'daily', time: '21:00' },
      { title: '촬영', group: '콘텐츠', repeat: 'weekly', weekday: 2 },
      { title: '편집', group: '콘텐츠', repeat: 'weekly', weekday: 4 },
      { title: '업로드', group: '콘텐츠', repeat: 'weekly', weekday: 6, time: '10:00', strength: 'strong' },
    ],
  },
  {
    id: 'student',
    name: '학생',
    hint: '과제 · 시험 · 수업',
    groups: [{ name: '수업·과제', color: '#E8833A' }],
    routines: [
      { title: '과제 확인', group: '수업·과제', repeat: 'daily', weekdays: WEEKDAYS, time: '19:00' },
      { title: '시험 공부 계획', group: '수업·과제', repeat: 'weekly', weekday: 0, time: '20:00' },
    ],
  },
  {
    id: 'family',
    name: '육아·가정',
    hint: '아이 일정 · 장보기 · 공과금',
    groups: [{ name: '가정', color: '#D9486A' }],
    routines: [
      { title: '아이 준비물 확인', group: '가정', repeat: 'daily', weekdays: WEEKDAYS, time: '20:00' },
      { title: '장보기', group: '가정', repeat: 'weekly', weekday: 6, time: '10:00' },
      { title: '공과금 납부', group: '가정', repeat: 'monthly', monthDay: 15, strength: 'strong' },
    ],
  },
];

export type Focus = 'dawn' | 'morning' | 'afternoon' | 'night';
export const FOCUS: { id: Focus; label: string; briefing: string }[] = [
  { id: 'dawn', label: '이른 아침', briefing: '06:30' },
  { id: 'morning', label: '오전', briefing: '07:30' },
  { id: 'afternoon', label: '오후', briefing: '08:30' },
  { id: 'night', label: '밤 늦게', briefing: '09:30' },
];

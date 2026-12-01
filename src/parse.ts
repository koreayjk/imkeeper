import { Repeat } from './types';
import { addDays, dateKey, startOfDay, toHHMM, weekStart } from './dates';

export interface Parsed {
  title: string;
  repeat: Repeat;
  date?: string;
  time?: string;
  weekdays?: number[];
  weekday?: number;
  monthDay?: number;
  groupName?: string;
  /** @이름 — 맡길 사람 */
  assigneeName?: string;
  strong: boolean;
  urgent?: boolean;
}

const WDCH = '일월화수목금토';

/**
 * 한 줄 입력에서 날짜·시간·반복·그룹을 뽑아냄.
 * 예) "내일 오후 3시 학부모 미팅 #INTO"  "매주 금요일 주간보고!"  "평일 9시 큐티"
 */
export function parseQuick(input: string, now: number): Parsed {
  let s = ' ' + input.trim() + ' ';
  const take = (re: RegExp): RegExpMatchArray | null => {
    const m = s.match(re);
    if (m) s = s.replace(m[0], ' ');
    return m;
  };
  const out: Parsed = { title: '', repeat: 'once', strong: false };

  // 그룹 (#사역)
  const g = take(/#([^\s!]+)/);
  if (g) out.groupName = g[1];

  // 맡길 사람 (@에녹)
  const a = take(/@([^\s!#@]+)/);
  if (a) out.assigneeName = a[1];

  // 🚩 긴급 ('긴급' 이라는 말이나 !!)
  if (/(^|\s)긴급(\s|$)|!!/.test(s)) {
    out.urgent = true;
    s = s.replace(/(^|\s)긴급(?=\s|$)/g, ' ');
  }
  // 강하게 (!)
  if (/!\s*$|^\s*!/.test(s)) {
    out.strong = true;
    s = s.replace(/!+/g, ' ');
  }

  // 반복
  let m: RegExpMatchArray | null;
  if ((m = take(/\s(매주|주마다)\s*([일월화수목금토])(요일|욜)?(마다)?/))) {
    out.repeat = 'weekly';
    out.weekday = WDCH.indexOf(m[2]);
  } else if ((m = take(/\s(매월|매달|달마다)\s*(\d{1,2})일(마다)?/))) {
    out.repeat = 'monthly';
    out.monthDay = Math.min(31, Math.max(1, Number(m[2])));
  } else if (take(/\s평일(마다)?(\s|$)/)) {
    out.repeat = 'daily';
    out.weekdays = [1, 2, 3, 4, 5];
  } else if (take(/\s주말(마다)?(\s|$)/)) {
    out.repeat = 'daily';
    out.weekdays = [0, 6];
  } else if (take(/\s(매일|날마다|하루\s*한\s*번)(\s|$)/)) {
    out.repeat = 'daily';
  } else if (take(/\s(매주|주마다)(\s|$)/)) {
    out.repeat = 'weekly';
    out.weekday = new Date(now).getDay();
  } else if (take(/\s(매월|매달|달마다)(\s|$)/)) {
    out.repeat = 'monthly';
    out.monthDay = new Date(now).getDate();
  }

  // 시간
  const SUFFIX = '(에|까지|부터)?';
  if ((m = take(new RegExp('(오전|오후|아침|저녁|밤|낮|새벽)?\\s*(\\d{1,2})\\s*시(?!간)\\s*(반|(\\d{1,2})\\s*분)?' + SUFFIX)))) {
    let h = Number(m[2]);
    const min = m[3] === '반' ? 30 : m[4] ? Number(m[4]) : 0;
    const ap = m[1];
    if (ap === '오후' || ap === '저녁' || ap === '밤' || (ap === '낮' && h < 12)) {
      if (h < 12) h += 12;
    } else if (ap === '오전' || ap === '아침' || ap === '새벽') {
      if (h === 12) h = 0;
    } else if (h >= 1 && h <= 6) {
      h += 12; // '3시'는 보통 오후 3시
    }
    if (h <= 23 && min <= 59) out.time = toHHMM(h, min);
  } else if ((m = take(new RegExp('(\\d{1,2}):(\\d{2})' + SUFFIX)))) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h <= 23 && min <= 59) out.time = toHHMM(h, min);
  }

  // 날짜 (한 번짜리일 때만)
  if (out.repeat === 'once') {
    const today = startOfDay(now);
    let day: number | undefined;
    if ((m = take(new RegExp('\\s(오늘|내일|낼|모레|글피)' + SUFFIX + '(?=\\s)')))) {
      day = addDays(today, { 오늘: 0, 내일: 1, 낼: 1, 모레: 2, 글피: 3 }[m[1]] ?? 0);
    } else if ((m = take(new RegExp('\\s(이번\\s*주|다음\\s*주|담주|다다음\\s*주)?\\s*([일월화수목금토])(요일|욜)' + SUFFIX)))) {
      const wd = WDCH.indexOf(m[2]);
      const offset = (wd + 6) % 7; // 월=0
      const which = (m[1] ?? '').replace(/\s/g, '');
      if (which === '다음주' || which === '담주') day = addDays(weekStart(now), 7 + offset);
      else if (which === '다다음주') day = addDays(weekStart(now), 14 + offset);
      else if (which === '이번주') day = addDays(weekStart(now), offset);
      else {
        day = addDays(weekStart(now), offset);
        if (day < today) day = addDays(day, 7);
      }
    } else if (
      (m = take(new RegExp('()(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일' + SUFFIX))) ||
      (m = take(new RegExp('(\\s)(\\d{1,2})/(\\d{1,2})(?![\\d/])' + SUFFIX)))
    ) {
      const y = new Date(now).getFullYear();
      const mo = Number(m[2]) - 1;
      const dd = Number(m[3]);
      let d = new Date(y, mo, dd).getTime();
      if (d < today) d = new Date(y + 1, mo, dd).getTime();
      day = d;
    }

    if (day === undefined && out.time) {
      // 시간만 적었으면: 아직 안 지났으면 오늘, 지났으면 내일
      const [h, mi] = out.time.split(':').map(Number);
      const t = new Date(today);
      t.setHours(h, mi, 0, 0);
      day = t.getTime() > now ? today : addDays(today, 1);
    }
    if (day !== undefined) out.date = dateKey(day);
  }

  out.title = s.replace(/\s+/g, ' ').trim() || input.trim();
  return out;
}

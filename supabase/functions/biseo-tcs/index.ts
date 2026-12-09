// IM 비서 — TCS 연결 (관리자가 TCS 데일리보고서 · 주간 미팅 기록 제출 현황을 받아 봄)
//   앱:   POST /functions/v1/biseo-tcs  { action: 'link', code }        6자리 코드로 연결
//                                       { action: 'status', tz, date? } 그날 현황
//                                       { action: 'communities' }       볼 수 있는 공동체 (총관리자)
//                                       { action: 'settings', alerts?, community? }
//                                       { action: 'unlink' }
//   cron: POST /functions/v1/biseo-tcs/cron  (x-cron-secret) — 5분마다, 마감·미팅 뒤 관리자에게 알림
//  TCS 쪽(biseo-bridge)은 읽기만 합니다. 선교사님들은 아무것도 설치하지 않습니다.
//  배포: verify_jwt 끔 — 앱 요청은 로그인 토큰을, cron 은 비밀값을 이 함수가 직접 확인함.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const admin = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

async function sendPush(msgs: { to: string; title: string; body: string; data?: Record<string, unknown> }[]) {
  if (!msgs.length) return;
  const payload = msgs.map((m) => ({ to: m.to, title: m.title, body: m.body, data: m.data ?? {}, sound: 'default', priority: 'high', channelId: 'reminders' }));
  for (let i = 0; i < payload.length; i += 100) {
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload.slice(i, i + 100)),
    });
    if (!res.ok) console.error('push failed', res.status, await res.text());
  }
}
function localNow(tz: string, at = Date.now()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(at)).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, mins: +p.hour * 60 + +p.minute };
}


const BRIDGE = 'https://bbfvnmlrdtzmcwfadjqw.supabase.co/functions/v1/biseo-bridge';
type DB = ReturnType<typeof admin>;

export interface TcsStatus {
  date: string;
  dow: number;
  now: number | null;
  me: { id: string; name: string; role: string; admin: boolean };
  community: { id: string; name: string } | null;
  daily: { id: string; name: string; icon: string; notebook: string; due: string; wrote: { id: string; name: string; at: string; url: string }[]; missing: { id: string; name: string; phone: string | null }[] }[];
  meetings: { id: string; name: string; icon: string; notebook: string; start: string | null; end: string | null; part: string | null; records: { by: string; at: string; url: string }[] }[];
  reports?: { id: string; title: string; due: string; period: string; mine: { status: string } | null; who?: { id: string; name: string; status: string }[] }[];
}

let SECRET: string | null = null;
async function secret(db: DB) {
  if (SECRET) return SECRET;
  const env = Deno.env.get('TCS_BRIDGE_SECRET');
  if (env) return (SECRET = env);
  const { data } = await db.from('biseo_config').select('v').eq('k', 'tcs_bridge_secret').maybeSingle();
  return (SECRET = (data?.v as string) ?? '');
}

export async function bridge<T>(db: DB, body: Record<string, unknown>): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string; unlinked?: boolean }> {
  const res = await fetch(BRIDGE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-bridge-secret': await secret(db) },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, status: res.status, error: out?.error ?? `TCS 응답 오류 (${res.status})`, unlinked: !!out?.unlinked };
  return { ok: true, data: out as T };
}

/** 받은 현황에서 cron 이 확인할 시각만 추려 둔다 */
export function scheduleOf(st: TcsStatus) {
  return {
    daily: st.daily.map((d) => ({ id: d.id, name: d.name, due: d.due })),
    meetings: st.meetings.map((m) => ({ id: m.id, name: m.name, start: m.start, end: m.end })),
    reports: (st.reports ?? []).map((r) => ({ id: r.id, title: r.title, due: r.due, period: r.period })),
  };
}

export async function tcsStatusFor(db: DB, userId: string, tz: string, date?: string) {
  const { data: link } = await db.from('biseo_tcs_links').select('*').eq('user_id', userId).maybeSingle();
  if (!link) return { link: null, res: null };
  const res = await bridge<TcsStatus>(db, { action: 'status', token: link.token, tz, date, community: link.community_id ?? undefined });
  if (res.ok) {
    await db.from('biseo_tcs_links').update({
      schedule: scheduleOf(res.data), schedule_date: res.data.date,
      community_name: res.data.community?.name ?? link.community_name,
      role: res.data.me.role, member_name: res.data.me.name,
    }).eq('user_id', userId);
  } else if (res.unlinked) {
    await db.from('biseo_tcs_links').delete().eq('user_id', userId);
  }
  return { link, res };
}

/** 같은 이메일(확인된 계정)로 TCS 에 가입돼 있으면 코드 없이 연결. 시도는 1시간에 한 번, 직접 끊은 사람은 건너뜀. */
async function autoLink(db: DB, user: { id: string; email?: string; email_confirmed_at?: string | null }): Promise<boolean> {
  const email = user.email?.trim().toLowerCase();
  if (!email || !user.email_confirmed_at) return false;
  const { data: off } = await db.from('biseo_tcs_optout').select('user_id').eq('user_id', user.id).maybeSingle();
  if (off) return false;
  const { error: te } = await db.from('biseo_push_log').insert({ user_id: user.id, key: `tcsauto:${new Date().toISOString().slice(0, 13)}` });
  if (te) return false;
  const r = await bridge<{ token: string; member: { id: string; name: string; role: string }; community: { id: string; name: string } | null }>(db, { action: 'claim_email', email });
  if (!r.ok) return false;
  const { error } = await db.from('biseo_tcs_links').upsert({
    user_id: user.id, token: r.data.token, member_name: r.data.member.name, role: r.data.member.role,
    community_id: r.data.community?.id ?? null, community_name: r.data.community?.name ?? null,
    alerts: true, schedule: null, schedule_date: null, linked_at: new Date().toISOString(),
  });
  return !error;
}

async function handleTcs(req: Request): Promise<Response> {
  try {
    const db = admin();
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: u } = await db.auth.getUser(jwt);
    if (!u.user) return json({ error: '로그인이 필요해요' }, 401);
    const me = u.user.id;
    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? 'status');
    const tz = typeof body.tz === 'string' && body.tz ? body.tz : 'America/Chicago';

    if (action === 'link') {
      // 코드 맞추기 막기: 10분에 5번까지
      const since = new Date(Date.now() - 10 * 60_000).toISOString();
      const { count } = await db.from('biseo_push_log').select('key', { count: 'exact', head: true }).eq('user_id', me).like('key', 'tcstry:%').gte('sent_at', since);
      if ((count ?? 0) >= 5) return json({ error: '잠시 후 다시 해 주세요 (10분에 5번까지)' }, 429);
      await db.from('biseo_push_log').insert({ user_id: me, key: `tcstry:${Date.now()}` });

      const r = await bridge<{ token: string; member: { id: string; name: string; role: string }; community: { id: string; name: string } | null }>(db, { action: 'claim', code: String(body.code ?? '') });
      if (!r.ok) return json({ error: r.error }, r.status === 404 ? 400 : 502);
      const { error } = await db.from('biseo_tcs_links').upsert({
        user_id: me, token: r.data.token, member_name: r.data.member.name, role: r.data.member.role,
        community_id: r.data.community?.id ?? null, community_name: r.data.community?.name ?? null,
        alerts: true, schedule: null, schedule_date: null, linked_at: new Date().toISOString(),
      });
      if (error) throw error;
      await db.from('biseo_tcs_optout').delete().eq('user_id', me);
      const st = await tcsStatusFor(db, me, tz);
      return json({ ok: true, member: r.data.member, community: r.data.community, status: st.res?.ok ? st.res.data : null });
    }

    let { data: link } = await db.from('biseo_tcs_links').select('*').eq('user_id', me).maybeSingle();
    if (!link && action === 'status' && (await autoLink(db, u.user))) {
      ({ data: link } = await db.from('biseo_tcs_links').select('*').eq('user_id', me).maybeSingle());
    }
    if (!link) return json({ linked: false });

    if (action === 'unlink') {
      await bridge(db, { action: 'unlink', token: link.token });
      await db.from('biseo_tcs_links').delete().eq('user_id', me);
      await db.from('biseo_tcs_optout').upsert({ user_id: me });
      return json({ ok: true, linked: false });
    }
    if (action === 'communities') {
      const r = await bridge<{ communities: { id: string; name: string }[] }>(db, { action: 'communities', token: link.token });
      if (!r.ok) return json({ error: r.error }, 502);
      return json(r.data);
    }
    if (action === 'settings') {
      const up: Record<string, unknown> = {};
      if (typeof body.alerts === 'boolean') up.alerts = body.alerts;
      if (typeof body.community === 'string') { up.community_id = body.community; up.community_name = body.communityName ?? null; up.schedule = null; up.schedule_date = null; }
      if (Object.keys(up).length) await db.from('biseo_tcs_links').update(up).eq('user_id', me);
      return json({ ok: true });
    }

    const st = await tcsStatusFor(db, me, tz, typeof body.date === 'string' ? body.date : undefined);
    if (!st.res) return json({ linked: false });
    if (!st.res.ok) return json({ error: st.res.error, linked: !st.res.unlinked }, st.res.unlinked ? 200 : 502);
    return json({ linked: true, alerts: link.alerts, status: st.res.data });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}

// ── cron: 마감·미팅 뒤에 관리자에게 알림 ─────────────────────────────
const MEETING_GRACE = 60; // 미팅 끝나고 1시간 뒤 기록 확인
const toMin = (hhmm: string | null) => { if (!hhmm) return null; const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

async function tcsCron(
  db: DB, userId: string, tz: string, mins: number, today: string,
  claim: (u: string, k: string) => Promise<boolean>,
): Promise<{ title: string; body: string }[]> {
  const { data: link } = await db.from('biseo_tcs_links').select('alerts,schedule,schedule_date,community_id').eq('user_id', userId).maybeSingle();
  if (!link || !link.alerts) return [];
  type Sched = { daily: { id: string; name: string; due: string }[]; meetings: { id: string; name: string; start: string | null; end: string | null }[]; reports?: { id: string; title: string; due: string; period: string }[] };
  let sched = link.schedule as Sched | null;
  // 하루 한 번 그날 시각표를 받아 둔다 (요일마다 마감·미팅이 다르므로)
  if (!sched || link.schedule_date !== today) {
    if (!(await claim(userId, `tcs:sched:${today}:${Math.floor(mins / 60)}`))) return [];
    const st = await tcsStatusFor(db, userId, tz);
    if (!st.res?.ok) return [];
    sched = scheduleOf(st.res.data);
  }
  const W = 6;
  const dueNow = sched.daily.filter((d) => { const t = toMin(d.due)!; return mins >= t && mins < t + W; });
  const meetNow = sched.meetings.filter((m) => { const t = toMin(m.end) ?? (toMin(m.start) != null ? toMin(m.start)! + 60 : null); return t != null && mins >= t + MEETING_GRACE && mins < t + MEETING_GRACE + W; });
  const nowMs = Date.now();
  const repNow = (sched.reports ?? []).filter((r) => { const t = Date.parse(r.due); return nowMs >= t && nowMs < t + W * 60000; });
  if (!dueNow.length && !meetNow.length && !repNow.length) return [];

  const st = await tcsStatusFor(db, userId, tz);
  if (!st.res?.ok) return [];
  const s = st.res.data;
  const out: { title: string; body: string }[] = [];
  const names = (l: { name: string }[]) => l.slice(0, 5).map((x) => x.name).join(', ') + (l.length > 5 ? ` 외 ${l.length - 5}명` : '');
  for (const d of dueNow) {
    const cur = s.daily.find((x) => x.id === d.id);
    if (!cur || !(await claim(userId, `tcs:due:${link.community_id}:${today}:${d.id}`))) continue;
    if (cur.missing.length) {
      out.push({ title: `📋 ${cur.name} 미제출 ${cur.missing.length}명`, body: `${names(cur.missing)}\n제출 ${cur.wrote.length}명 · 눌러서 확인 요청` });
    } else if (cur.wrote.length) {
      out.push({ title: `✅ ${cur.name} 모두 제출`, body: `${cur.wrote.length}명 모두 마감 전에 냈어요` });
    }
  }
  for (const m of meetNow) {
    const cur = s.meetings.find((x) => x.id === m.id);
    if (!cur || cur.records.length || !(await claim(userId, `tcs:meet:${link.community_id}:${today}:${m.id}`))) continue;
    out.push({ title: `🗓 ${cur.name} 기록이 아직 없어요`, body: `${cur.start ?? ''} 미팅 · 기록 담당자에게 확인해 보세요` });
  }
  // 관리자가 정한 보고 규칙 — 마감 시각에: 받는 쪽은 미제출 인원, 쓰는 쪽은 아직 안 올렸다는 알림
  for (const r of repNow) {
    const cur = (s.reports ?? []).find((x) => x.id === r.id);
    if (!cur || !(await claim(userId, `tcs:rep:${link.community_id}:${r.id}:${r.period}`))) continue;
    if (cur.who) {
      const missing = cur.who.filter((w) => w.status === 'none' || w.status === 'draft');
      if (missing.length) out.push({ title: `📤 ${cur.title} 미제출 ${missing.length}명`, body: `${names(missing)}\n제출 ${cur.who.length - missing.length}명` });
      else if (cur.who.length) out.push({ title: `✅ ${cur.title} 모두 제출`, body: `${cur.who.length}명 모두 냈어요` });
    } else if (cur.mine && (cur.mine.status === 'none' || cur.mine.status === 'draft')) {
      out.push({ title: `📤 ${cur.title} 마감이에요`, body: '아직 올리지 않았어요. TCS 노트에서 보고를 올려 주세요' });
    }
  }
  return out;
}

// 5분마다: TCS 연결한 사용자마다 마감·미팅 뒤 알림
async function handleCron(req: Request): Promise<Response> {
  const db = admin();
  const { data: cfg } = await db.from('biseo_config').select('v').eq('k', 'cron_secret').maybeSingle();
  if (!cfg?.v || req.headers.get('x-cron-secret') !== cfg.v) return json({ error: 'forbidden' }, 403);
  const claim = async (userId: string, key: string) => {
    const { error } = await db.from('biseo_push_log').insert({ user_id: userId, key });
    return !error;
  };
  const { data: links } = await db.from('biseo_tcs_links').select('user_id').eq('alerts', true);
  const report: unknown[] = [];
  for (const l of links ?? []) {
    try {
      const { data: devs } = await db.from('biseo_devices').select('token,tz').eq('user_id', l.user_id);
      if (!devs?.length) continue;
      const tz = (devs[0].tz as string) || 'America/Chicago';
      const { date, mins } = localNow(tz);
      const out = await tcsCron(db, l.user_id as string, tz, mins, date, claim);
      await sendPush(out.flatMap((n) => devs.map((d) => ({ to: d.token as string, title: n.title, body: n.body, data: { open: 'tcs' } }))));
      report.push({ u: String(l.user_id).slice(0, 8), sent: out.length });
    } catch (e) {
      console.error('tcs cron failed', l.user_id, e);
      report.push({ u: String(l.user_id).slice(0, 8), error: String(e) });
    }
  }
  return json({ ok: true, report });
}

Deno.serve((req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (new URL(req.url).pathname.endsWith('/cron')) return handleCron(req);
  return handleTcs(req);
});

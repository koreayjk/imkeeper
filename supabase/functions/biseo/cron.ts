// IM 비서 — 5분마다 실행 (pg_cron)
// 1) 폰에 예약된 알림이 끝난 뒤에도 '아직 안 한 일' 재알림을 서버 푸시로 이어감
// 2) 아침 7:30 AI 브리핑 (사용자 시간대 기준)
// 3) 저녁 9:00 점검 — 오늘 못 한 일
import { admin, claudeTool, describeSettings, describeTasks, json, loadItems, PushMsg, sendPush, shiftFor, shiftTask } from '../_shared/server.ts';
import { planNotifications } from '../_shared/scheduler.ts';
import { bucketOf } from '../_shared/logic.ts';
import { dateKey } from '../_shared/dates.ts';
import type { Task } from '../_shared/types.ts';

const WINDOW = 6 * 60_000;
const WD_KO = ['일', '월', '화', '수', '목', '금', '토'];
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

interface Device {
  token: string;
  user_id: string;
  tz: string;
  scheduled_until: number;
  updated_at: string;
}

const minutesOfDay = (localMs: number) => {
  const d = new Date(localMs);
  return d.getHours() * 60 + d.getMinutes();
};

export async function handleCron(): Promise<Response> {
  const db = admin();
  const now = Date.now();
  const report: Record<string, unknown>[] = [];

  // 한 번만 보내기 위한 기록 (이미 있으면 false)
  const claim = async (userId: string, key: string) => {
    const { error } = await db.from('biseo_push_log').insert({ user_id: userId, key });
    return !error;
  };

  try {
    const { data: devs, error } = await db.from('biseo_devices').select('token,user_id,tz,scheduled_until,updated_at');
    if (error) throw error;
    const byUser = new Map<string, Device[]>();
    for (const d of (devs ?? []) as Device[]) byUser.set(d.user_id, [...(byUser.get(d.user_id) ?? []), d]);

    for (const [userId, devices] of byUser) {
      try {
        const tz = devices[0].tz || 'America/Chicago';
        const off = shiftFor(tz, now);
        const lnow = now + off;
        const { tasks: raw, groups, settings, names } = await loadItems(db, userId);
        const BRIEF_AT = toMin(settings.briefingTime || '07:30');
        const EVENING_AT = settings.eveningCheck ? toMin(settings.eveningTime || '21:00') : -1;
        const tasks = raw.map((t) => shiftTask(t, off));
        const msgs: PushMsg[] = [];

        // 1) 재알림 — 폰 예약이 끝난 시각 이후, 또는 폰이 모르는 새 변경이 있을 때
        const plan = planNotifications(tasks, groups, lnow - WINDOW, {
          horizonDays: 1,
          max: 1000,
          briefing: false,
          quiet: { start: settings.quietStart, end: settings.quietEnd },
        })
          .filter((p) => p.at <= lnow);
        for (const p of plan) {
          const realAt = p.at - off;
          const changedTasks = p.taskIds
            .map((id) => raw.find((t) => t.id === id))
            .filter(Boolean) as Task[];
          const targets = devices.filter((d) => {
            const devAt = Date.parse(d.updated_at);
            return realAt > d.scheduled_until || changedTasks.some((t) => (t.updatedAt ?? t.createdAt) > devAt);
          });
          if (!targets.length) continue;
          if (!(await claim(userId, `n:${realAt}:${p.taskIds.join(',')}`))) continue;
          for (const d of targets) {
            msgs.push({
              to: d.token, title: p.title, body: p.body, strong: p.strong,
              categoryId: p.taskId ? 'task' : undefined,
              data: { taskId: p.taskId, occKey: p.occKey, taskIds: p.taskIds, server: true },
            });
          }
        }

        const mins = minutesOfDay(lnow);
        const today = dateKey(lnow);

        // 2) 아침 AI 브리핑
        if (mins >= BRIEF_AT && mins < BRIEF_AT + WINDOW / 60_000) {
          const active = tasks.filter((t) => {
            const b = bucketOf(t, lnow)?.bucket;
            return b === 'overdue' || b === 'today';
          });
          const soon = tasks.filter((t) => {
            const o = bucketOf(t, lnow);
            return o?.bucket === 'week' && o.occ && o.occ.dueAt - lnow < 3 * 86400_000;
          });
          if ((active.length || soon.length) && (await claim(userId, `brief:${today}`))) {
            let title = '☀️ 오늘의 브리핑';
            let body = active.length ? `오늘 할 일 ${active.length}개` : `곧 다가오는 일 ${soon.length}개`;
            let message = body;
            try {
              const out = await claudeTool<{ push_title: string; push_body: string; message: string }>({
                // 브리핑은 매일 자동으로 나가므로 더 싼 모델로 (Secrets 의 BISEO_BRIEF_MODEL 로 바꿀 수 있음)
                model: Deno.env.get('BISEO_BRIEF_MODEL') ?? 'claude-haiku-5-5',
                maxTokens: 800,
                system:
                  '당신은 사용자의 개인 비서(자비스처럼 먼저 챙기는 비서)입니다. 아침 브리핑을 한국어 존댓말로 씁니다. 순서: ① 밀린 일 ② 오늘 약속은 시간과 함께 ③ 오늘 마감 ④ 내일·모레 미리보기 한 줄. 사용자의 집중 시간과 하루 일과를 보고 \'이 일은 오전에, 이 일은 오후에\'처럼 시간 배치를 한 줄로 제안합니다. 🚩긴급과 강한 알림 일을 먼저 챙기세요. 군더더기 없이, 목록에 없는 일은 지어내지 않습니다.',
                messages: [{ role: 'user', content: `사용자 세팅:\n${describeSettings(settings)}\n\n${describeTasks(tasks, groups, lnow, names)}\n\n오늘은 ${WD_KO[new Date(lnow).getDay()]}요일입니다. 오늘 아침 브리핑을 작성해 주세요.` }],
                tool: {
                  name: 'brief',
                  description: '아침 브리핑',
                  input_schema: {
                    type: 'object',
                    properties: {
                      push_title: { type: 'string', description: '알림 제목, 20자 이내, ☀️로 시작' },
                      push_body: { type: 'string', description: '알림 본문, 2~3줄, 120자 이내. 가장 먼저 할 일 포함' },
                      message: { type: 'string', description: '앱 비서 화면에 남길 브리핑. 우선순위 번호 목록 + 한 줄 조언. 8줄 이내' },
                    },
                    required: ['push_title', 'push_body', 'message'],
                  },
                },
              });
              ({ push_title: title, push_body: body, message } = out);
            } catch (e) {
              console.error('brief AI failed', e);
              body = `${active.length ? `오늘 할 일 ${active.length}개` : '곧 다가오는 일'} — ${(active.length ? active : soon).slice(0, 3).map((t) => t.title).join(', ')}`;
              message = body;
            }
            // 밀린 일을 오늘로 옮기는 버튼 (앱 비서 화면에서 한 번에 적용). 시간이 지난 일은 곧 하도록 다음 정시로
            const stale = tasks.filter((t) => t.repeat === 'once' && t.date && bucketOf(t, lnow)?.bucket === 'overdue').slice(0, 8);
            const nextHour = `${String(Math.min(Math.floor(mins / 60) + 1, 22)).padStart(2, '0')}:00`;
            const actions = stale.map((t) => ({
              type: 'reschedule',
              taskId: t.id,
              date: today,
              time: t.time ? (toMin(t.time) > mins ? t.time : nextHour) : undefined,
              label: `오늘로 옮기기: ${t.title}`,
            }));
            if (actions.length) message += `\n\n밀린 일 ${actions.length}개는 아래 버튼으로 오늘로 옮길 수 있어요.`;
            await db.from('biseo_messages').insert({ user_id: userId, role: 'assistant', content: message, actions });
            for (const d of devices) msgs.push({ to: d.token, title, body, data: { open: 'assistant' } });
          }
        }

        // 3) 저녁 점검
        if (EVENING_AT >= 0 && mins >= EVENING_AT && mins < EVENING_AT + WINDOW / 60_000) {
          const left = tasks.filter((t) => {
            const b = bucketOf(t, lnow)?.bucket;
            return b === 'overdue' || b === 'today';
          });
          if (left.length && (await claim(userId, `eve:${today}`))) {
            const list = left.slice(0, 4).map((t) => '• ' + t.title).join('\n');
            for (const d of devices) {
              msgs.push({
                to: d.token,
                title: `🌙 오늘 못 한 일 ${left.length}개`,
                body: `${list}\n눌러서 비서와 내일 계획을 정리하세요`,
                data: { open: 'assistant', prompt: '오늘 못 한 일들을 내일 언제 하면 좋을지 정리해 주세요' },
              });
            }
          }
        }

        await sendPush(msgs);
        report.push({ userId: userId.slice(0, 8), sent: msgs.length });
      } catch (e) {
        console.error('user failed', userId, e);
        report.push({ userId: userId.slice(0, 8), error: String(e) });
      }
    }

    // 오래된 발송 기록 정리
    if (new Date(now).getUTCMinutes() < 5) {
      await db.from('biseo_push_log').delete().lt('sent_at', new Date(now - 3 * 86400_000).toISOString());
    }
    return json({ ok: true, users: byUser.size, report });
  } catch (e) {
    console.error(e);
    return json({ ok: false, error: String(e) }, 500);
  }
}

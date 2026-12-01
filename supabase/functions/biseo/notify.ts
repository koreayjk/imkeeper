// IM 비서 — 함께 쓰는 목록 소식 (앱이 저장·동기화한 직후 호출)
//   assigned: 맡은 사람에게 "새로 맡은 일"
//   done:     맡긴 사람에게 "끝냈어요"
//   remind:   맡은 사람에게 "확인 부탁" (맡긴 일이 밀렸을 때)
import { admin, cors, json, sendPush, shiftFor, tokensOf } from '../_shared/server.ts';
import { bucketOf, whenLabel } from '../_shared/logic.ts';
import type { Task } from '../_shared/types.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function handleNotify(req: Request): Promise<Response> {
  try {
    const db = admin();
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: u } = await db.auth.getUser(jwt);
    if (!u.user) return json({ error: '로그인이 필요해요' }, 401);
    const me = u.user.id;

    const { type, spaceId, taskId } = await req.json();
    if (!['assigned', 'done', 'remind'].includes(type) || typeof spaceId !== 'string' || typeof taskId !== 'string') {
      return json({ error: 'bad request' }, 400);
    }

    const { data: people } = await db.from('biseo_space_members').select('user_id,name').eq('space_id', spaceId);
    const members = new Map((people ?? []).map((p) => [p.user_id as string, (p.name as string) || '팀원']));
    if (!members.has(me)) return json({ error: '이 목록의 멤버가 아니에요' }, 403);
    const myName = members.get(me)!;

    // 방금 올린 내용이 보일 때까지 잠깐 기다림
    let task: Task | null = null;
    for (let i = 0; i < 4; i++) {
      const { data } = await db.from('biseo_shared').select('data,deleted').eq('space_id', spaceId).eq('id', taskId).maybeSingle();
      if (data && !data.deleted) {
        task = data.data as Task;
        const ready = type === 'done' ? true : !!task.assignee;
        if (ready) break;
      }
      await sleep(1500);
    }
    if (!task) return json({ ok: false, reason: 'task not found' });

    const target = type === 'done' ? task.assignedBy : task.assignee;
    if (!target || target === me || !members.has(target)) return json({ ok: false, reason: 'no target' });

    // 같은 소식은 한 번만
    const now = Date.now();
    const key =
      type === 'assigned' ? `asg:${taskId}:${task.assignedAt ?? 0}` :
      type === 'done' ? `done:${taskId}:${Math.floor(now / 600_000)}` :
      `ask:${taskId}:${Math.floor(now / 3_600_000)}`;
    const { error: dup } = await db.from('biseo_push_log').insert({ user_id: target, key });
    if (dup) return json({ ok: true, skipped: 'already sent' });

    // 마감 표시는 받는 사람 시간대로
    const { data: dev } = await db.from('biseo_devices').select('tz').eq('user_id', target).limit(1).maybeSingle();
    const off = shiftFor((dev?.tz as string) || 'America/Chicago', now);
    const b = bucketOf({ ...task, done: task.done ?? {} }, now + off);
    const when = b?.occ ? whenLabel(task, b.occ, now + off) : '';

    const msg =
      type === 'assigned'
        ? { title: `📥 새로 맡은 일: ${task.title}`, body: `${myName}님이 맡겼어요${when ? ` · 마감 ${when}` : ''}` }
        : type === 'done'
          ? { title: `✅ ${myName}님이 끝냈어요`, body: task.title }
          : { title: `🙋 ${myName}님이 확인을 부탁했어요`, body: `${task.title}${when ? ` · 마감 ${when}` : ''}\n끝났으면 체크, 어려우면 답을 남겨 주세요` };

    const tokens = await tokensOf(db, target);
    await sendPush(
      tokens.map((to) => ({
        to,
        ...msg,
        strong: type === 'remind',
        categoryId: type === 'done' ? undefined : 'task',
        data: { taskId, open: 'team', server: true },
      })),
    );
    return json({ ok: true, sent: tokens.length });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}

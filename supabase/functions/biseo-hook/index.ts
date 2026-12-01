// IM 비서 — 통화 서비스(Vapi)가 보내는 통화 상태·결과를 받는 곳
// 로그인 토큰 없이 들어오므로 x-biseo-secret 헤더로 확인함 (verify_jwt: false 로 배포)
import { admin, json, sendPush, tokensOf } from '../_shared/server.ts';

type Answer = { question?: string; answer?: string; answered?: boolean };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok');
  const secret = Deno.env.get('BISEO_HOOK_SECRET');
  if (!secret || req.headers.get('x-biseo-secret') !== secret) return json({ error: 'forbidden' }, 403);
  try {
    const db = admin();
    const body = await req.json();
    const msg = body.message ?? body;
    const call = msg.call ?? {};
    const callId: string | undefined =
      call.metadata?.biseoCallId ?? call.assistant?.metadata?.biseoCallId ?? msg.assistant?.metadata?.biseoCallId;
    let q = db.from('biseo_calls').select('*');
    q = callId ? q.eq('id', callId) : q.eq('provider_id', String(call.id ?? ''));
    const { data: row } = await q.maybeSingle();
    if (!row) return json({ ok: true, skipped: 'unknown call' });

    if (msg.type === 'status-update') {
      const st = String(msg.status ?? '');
      if (['ringing', 'in-progress', 'queued'].includes(st) && !['done', 'no-answer', 'failed'].includes(row.status)) {
        await db.from('biseo_calls').update({ status: st, updated_at: new Date().toISOString() }).eq('id', row.id);
      }
      return json({ ok: true });
    }

    if (msg.type !== 'end-of-call-report') return json({ ok: true });
    if (['done', 'no-answer', 'failed'].includes(row.status)) return json({ ok: true, skipped: 'already done' });

    const analysis = msg.analysis ?? call.analysis ?? {};
    const artifact = msg.artifact ?? call.artifact ?? {};
    const data = (analysis.structuredData ?? {}) as { reachedPerson?: boolean; answers?: Answer[]; followUp?: string };
    const endedReason = String(msg.endedReason ?? call.endedReason ?? '');
    const noAnswer = /no-answer|busy|voicemail|did-not-answer|failed-to-connect|not-reachable/i.test(endedReason) || data.reachedPerson === false;
    const summary = String(analysis.summary ?? '').trim() || (noAnswer ? '상대가 전화를 받지 않았어요.' : '통화가 끝났어요.');
    const transcript = String(artifact.transcript ?? msg.transcript ?? '').slice(0, 20000);
    const recordingUrl = artifact.recordingUrl ?? artifact.recording?.mono?.combinedUrl ?? msg.recordingUrl ?? null;
    const status = noAnswer ? 'no-answer' : 'done';

    await db
      .from('biseo_calls')
      .update({ status, summary, answers: data, transcript, recording_url: recordingUrl, ended_reason: endedReason, updated_at: new Date().toISOString() })
      .eq('id', row.id);

    // 비서 대화에 남김
    const lines = (data.answers ?? []).map((a) => `• ${a.question ?? ''} → ${a.answered ? a.answer : '못 받음'}`).join('\n');
    const report = `📞 ${row.to_name} 통화 결과\n${summary}${lines ? '\n\n' + lines : ''}${data.followUp ? '\n\n다음: ' + data.followUp : ''}`;
    await db.from('biseo_messages').insert({ user_id: row.user_id, role: 'assistant', content: report.slice(0, 4000), actions: [] });

    // 할 일 메모에도 붙임 (앱이 다음 동기화 때 받아감)
    if (row.task_id) {
      const d = new Date();
      const note = `📞 ${d.getMonth() + 1}/${d.getDate()} ${row.to_name}: ${summary}`;
      const now = Date.now();
      const patch = (t: Record<string, unknown>) => ({ ...t, note: [t.note, note].filter(Boolean).join('\n'), updatedAt: now });
      if (row.space_id) {
        const { data: it } = await db.from('biseo_shared').select('data').eq('space_id', row.space_id).eq('id', row.task_id).maybeSingle();
        if (it) await db.from('biseo_shared').update({ data: patch(it.data), updated_at: now, updated_by: row.user_id }).eq('space_id', row.space_id).eq('id', row.task_id);
      } else {
        const { data: it } = await db.from('biseo_items').select('data').eq('user_id', row.user_id).eq('id', row.task_id).maybeSingle();
        if (it) await db.from('biseo_items').update({ data: patch(it.data), updated_at: now }).eq('user_id', row.user_id).eq('id', row.task_id);
      }
    }

    const tokens = await tokensOf(db, row.user_id);
    await sendPush(
      tokens.map((to) => ({
        to,
        title: noAnswer ? `📞 ${row.to_name} — 받지 않았어요` : `📞 ${row.to_name} 통화 결과`,
        body: summary.slice(0, 160),
        data: { open: 'calls', callId: row.id },
      })),
    );
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: String(e) }, 500);
  }
});

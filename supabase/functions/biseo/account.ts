// IM 비서 — 계정 삭제 (앱스토어 필수): 내 데이터·파일·기기·통화 기록을 지우고 로그인 계정을 없앰.
// 함께 쓰는 목록은 다른 사람이 남아 있으면 그 사람에게 넘기고, 나 혼자면 목록째 지움.
import { admin, json } from '../_shared/server.ts';

export async function handleDeleteAccount(req: Request): Promise<Response> {
  try {
    const db = admin();
    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: u } = await db.auth.getUser(jwt);
    if (!u.user) return json({ error: '로그인이 필요해요' }, 401);
    const me = u.user.id;
    const { confirm } = await req.json().catch(() => ({}));
    if (confirm !== 'DELETE') return json({ error: 'confirm required' }, 400);

    // 내 파일 (u/<id>/...)
    const bucket = db.storage.from('biseo-files');
    for (let i = 0; i < 20; i++) {
      const { data: files } = await bucket.list(`u/${me}`, { limit: 100 });
      if (!files?.length) break;
      await bucket.remove(files.map((f) => `u/${me}/${f.name}`));
      if (files.length < 100) break;
    }

    const { error: fErr } = await db.rpc('biseo_forget_user', { p_user: me });
    if (fErr) throw fErr;
    const { error: dErr } = await db.auth.admin.deleteUser(me);
    if (dErr) throw dErr;
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}

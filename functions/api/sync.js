import { json, sessionUser, sameOrigin, readJSON, logError } from '../../server/security.js';
import { validateProgress } from '../../lib/progress-data.js';
async function authorize(request, env) {
  if (!env?.DB) return json({ success: false, error: 'Cloud storage is unavailable.' }, 503);
  const user = await sessionUser(request, env);
  if (!user) return json({ success: false, error: 'Please sign in again.' }, 401);
  // Prevent an old tab uploading its draft under a newly switched browser account.
  if (request.headers.get('X-Hifz-Account') !== user.id) return json({ success: false, error: 'Account changed. Reload to continue.' }, 403);
  return user;
}
export async function onRequestGet({ request, env }) {
  try {
    const user = await authorize(request, env);
    if (user instanceof Response) return user;
    const row = await env.DB.prepare('SELECT data, revision, updated_at FROM progress WHERE user_id = ?').bind(user.id).first();
    return json({ success: true, userId: user.id, data: row ? JSON.parse(row.data) : null, revision: row?.revision || 0, updatedAt: row?.updated_at || null });
  } catch (error) {
    logError('sync_error', error, { method: request.method });
    return json({ success: false, error: 'Could not load cloud progress.' }, 503);
  }
}
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ success: false, error: 'Forbidden' }, 403);
  try {
    const user = await authorize(request, env);
    if (user instanceof Response) return user;
    let payload, data;
    try {
      payload = await readJSON(request);
      if (!Number.isSafeInteger(payload.baseRevision) || payload.baseRevision < 0 || payload.userId !== undefined) throw new Error('Invalid revision');
      data = validateProgress(payload.data);
    } catch { return json({ success: false, error: 'Invalid progress or request too large.' }, 400); }
    const now = Date.now();
    // Atomic compare-and-swap prevents silent concurrent overwrites.
    const statement = payload.baseRevision === 0
      ? env.DB.prepare('INSERT INTO progress (user_id, data, revision, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(user_id) DO NOTHING RETURNING revision').bind(user.id, JSON.stringify(data), now)
      : env.DB.prepare('UPDATE progress SET data = ?, revision = revision + 1, updated_at = ? WHERE user_id = ? AND revision = ? RETURNING revision').bind(JSON.stringify(data), now, user.id, payload.baseRevision);
    const saved = await statement.first();
    if (!saved) return json({ success: false, conflict: true, error: 'Another device has newer progress. Choose which version to keep.' }, 409);
    return json({ success: true, userId: user.id, revision: saved.revision, updatedAt: now });
  } catch (error) {
    logError('sync_error', error, { method: request.method });
    return json({ success: false, error: 'Cloud save failed. Your local progress is safe.' }, 503);
  }
}

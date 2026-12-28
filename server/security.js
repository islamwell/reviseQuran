import { timingSafeEqual } from 'node:crypto';
export const SESSION_COOKIE = '__Host-hifz-session';
export const OAUTH_COOKIE = '__Host-hifz-oauth';
export const SESSION_SECONDS = 7 * 86400;
export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers,
  }});
}
export function cookie(name, value, seconds) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
}
export function readCookie(request, name) {
  return (request.headers.get('Cookie') || '').split(';').map(v => v.trim()).find(v => v.startsWith(name + '='))?.slice(name.length + 1) || '';
}
export function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), x => x.toString(16).padStart(2, '0')).join('');
}
export async function hashToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('');
}
export function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !/^[a-f0-9]{64}$/.test(a) || !/^[a-f0-9]{64}$/.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}
export function logError(event, error, extra = {}) {
  console.error(JSON.stringify({
    level: 'error',
    event,
    ...extra,
    error: error instanceof Error ? error.message : String(error),
  }));
}
export function sameOrigin(request) {
  return request.headers.get('Origin') === new URL(request.url).origin && request.headers.get('Content-Type')?.split(';')[0].trim() === 'application/json';
}
export async function sessionUser(request, env) {
  if (!env?.DB) return null;
  const token = readCookie(request, SESSION_COOKIE);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const row = await env.DB.prepare('SELECT user_id, email, name FROM sessions WHERE token_hash = ? AND expires_at > ?').bind(await hashToken(token), Date.now()).first();
  return row ? { id: row.user_id, email: row.email, name: row.name, provider: 'google' } : null;
}
export async function readJSON(request, limit = 512 * 1024) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Invalid request');
  let size = 0;
  const chunks = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw new Error('Request too large'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

import { json, cookie, readCookie, randomToken, hashToken, timingSafeHexEqual, logError, sameOrigin, sessionUser,
  SESSION_COOKIE, OAUTH_COOKIE, SESSION_SECONDS, readJSON } from '../../server/security.js';
function configured(env, request) {
  try {
    return !!(env?.DB && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && new URL(env.APP_ORIGIN).origin === new URL(request.url).origin);
  } catch { return false; }
}
function redirect(location, cookies = []) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 302, headers });
}
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url), action = url.searchParams.get('action');
  try {
    if (!action) return json({ success: true, configured: configured(env, request), user: await sessionUser(request, env) });
    if (!configured(env, request)) return json({ success: false, error: 'Cloud sign-in is not configured. Your local progress is safe.' }, 503);
    const callback = new URL('/api/auth?action=callback', env.APP_ORIGIN).href;
    if (action === 'login') {
      const state = randomToken(), verifier = randomToken();
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      await env.DB.prepare('DELETE FROM oauth_states WHERE expires_at <= ?').bind(Date.now()).run();
      await env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(Date.now()).run();
      await env.DB.prepare('INSERT INTO oauth_states (state_hash, verifier, expires_at) VALUES (?, ?, ?)').bind(await hashToken(state), verifier, Date.now() + 600000).run();
      const target = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      target.search = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: callback,
        response_type: 'code', scope: 'openid email profile', state, code_challenge: challenge,
        code_challenge_method: 'S256', prompt: 'select_account' }).toString();
      return redirect(target.href, [cookie(OAUTH_COOKIE, state, 600)]);
    }
    if (action === 'callback') {
      const state = url.searchParams.get('state') || '', browserState = readCookie(request, OAUTH_COOKIE);
      if (!timingSafeHexEqual(state, browserState)) throw new Error('Invalid state');
      // Consume the unexpired, one-use authorization flow bound to the state cookie.
      const flow = await env.DB.prepare('DELETE FROM oauth_states WHERE state_hash = ? AND expires_at > ? RETURNING verifier').bind(await hashToken(state), Date.now()).first();
      if (!flow || !url.searchParams.get('code') || url.searchParams.has('error')) throw new Error('Invalid flow');
      const tokenResponse = await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: url.searchParams.get('code'), client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: callback, grant_type: 'authorization_code', code_verifier: flow.verifier }), signal: AbortSignal.timeout(10000),
      });
      if (!tokenResponse.ok) throw new Error('Provider rejected code');
      const tokens = await tokenResponse.json();
      if (typeof tokens.access_token !== 'string') throw new Error('No provider token');
      // Identity comes from Google's authenticated endpoint, never client fields or an unverified JWT.
      const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(10000),
      });
      if (!profileResponse.ok) throw new Error('Provider rejected token');
      const profile = await profileResponse.json();
      if (typeof profile.sub !== 'string' || !/^[a-zA-Z0-9_-]{1,255}$/.test(profile.sub) || profile.email_verified !== true || typeof profile.email !== 'string') throw new Error('Unverified identity');
      const token = randomToken();
      await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, email, name, expires_at) VALUES (?, ?, ?, ?, ?)').bind(await hashToken(token), `google:${profile.sub}`, profile.email.slice(0, 254), String(profile.name || profile.email).slice(0, 200), Date.now() + SESSION_SECONDS * 1000).run();
      const previous = readCookie(request, SESSION_COOKIE);
      if (previous) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await hashToken(previous)).run();
      return redirect('/?signin=success', [cookie(SESSION_COOKIE, token, SESSION_SECONDS), cookie(OAUTH_COOKIE, '', 0)]);
    }
    return json({ success: false, error: 'Unknown action' }, 400);
  } catch (error) {
    logError('auth_error', error, { method: request.method, action: action || 'status' });
    if (action === 'callback') return redirect('/?signin=failed', [cookie(OAUTH_COOKIE, '', 0)]);
    return json({ success: false, error: 'Sign-in is temporarily unavailable.' }, 503);
  }
}
export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ success: false, error: 'Forbidden' }, 403);
  try {
    const body = await readJSON(request, 4096);
    if (body.action !== 'logout') return json({ success: false, error: 'Use verified Google sign-in.' }, 400);
    const token = readCookie(request, SESSION_COOKIE);
    const validToken = /^[a-f0-9]{64}$/.test(token);
    if (validToken && !env?.DB) return json({ success: false, error: 'Could not revoke session. Try again.' }, 503);
    if (validToken) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await hashToken(token)).run();
    return json({ success: true }, 200, { 'Set-Cookie': cookie(SESSION_COOKIE, '', 0) });
  } catch (error) {
    logError('auth_error', error, { method: request.method, action: 'logout' });
    return json({ success: false, error: 'Could not sign out. Try again.' }, 503);
  }
}

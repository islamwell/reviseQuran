import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet as get, onRequestPost as post } from '../functions/api/sync.js';
import { onRequestGet as authGet, onRequestPost as authPost } from '../functions/api/auth.js';
import { database, data, request, session } from './helpers.js';
import { OAUTH_COOKIE, SESSION_COOKIE } from '../server/security.js';

test('unauthenticated users cannot read or write progress', async()=>{
 const env={DB:database()};
 assert.equal((await get({env,request:request()})).status,401);
 assert.equal((await post({env,request:request('/api/sync',{method:'POST',body:{data:data(),baseRevision:0}})})).status,401);
});
test('missing storage returns failure instead of fake success',async()=>{
 assert.equal((await get({env:{},request:request()})).status,503);
 assert.equal((await post({env:{},request:request('/api/sync',{method:'POST',body:{data:data(),baseRevision:0}})})).status,503);
});
test('identity from session, not query/body/header',async()=>{
 const env={DB:database()},token=await session(env.DB);
 let r=await post({env,request:request('/api/sync',{method:'POST',token,body:{data:data(),baseRevision:0}})});
 assert.equal(r.status,200);
 r=await get({env,request:request('/api/sync?userId=google:bob',{token})});
 assert.equal((await r.json()).userId,'google:alice');
 assert.equal((await get({env,request:request('/api/sync',{token,user:'google:bob'})})).status,403);
 assert.equal((await post({env,request:request('/api/sync',{method:'POST',token,body:{data:data(),baseRevision:1,userId:'google:bob'}})})).status,400);
});
test('separate accounts have independent progress',async()=>{
 const env={DB:database()},a=await session(env.DB),b=await session(env.DB,'google:bob');
 await post({env,request:request('/api/sync',{method:'POST',token:a,body:{data:data(),baseRevision:0}})});
 const r=await get({env,request:request('/api/sync',{token:b,user:'google:bob'})});
 assert.equal((await r.json()).data,null);
});
test('expired and forged sessions are denied',async()=>{
 const env={DB:database()},token=await session(env.DB,'google:alice',Date.now()-1);
 for(const t of [token,'a'.repeat(64),'jwt_fake']) assert.equal((await get({env,request:request('/api/sync',{token:t})})).status,401);
});
test('cross-origin save and logout rejected',async()=>{
 const env={DB:database()},token=await session(env.DB);
 assert.equal((await post({env,request:request('/api/sync',{method:'POST',token,origin:'https://evil.test',body:{data:data(),baseRevision:0}})})).status,403);
 assert.equal((await authPost({env,request:request('/api/auth',{method:'POST',token,origin:'https://evil.test',body:{action:'logout'}})})).status,403);
});
test('atomic revision checks reject concurrent initial and subsequent writes',async()=>{
 const env={DB:database()},token=await session(env.DB);
 const save=baseRevision=>post({env,request:request('/api/sync',{method:'POST',token,body:{data:data(),baseRevision}})});
 assert.deepEqual((await Promise.all([save(0),save(0)])).map(r=>r.status).sort(),[200,409]);
 assert.deepEqual((await Promise.all([save(1),save(1)])).map(r=>r.status).sort(),[200,409]);
 const r=await get({env,request:request('/api/sync',{token})});assert.equal((await r.json()).revision,2);
});
test('malformed and oversized payloads fail without persisting',async()=>{
 const env={DB:database()},token=await session(env.DB);
 for(const body of [{data:{},baseRevision:0},{data:data(),baseRevision:-1},{data:{...data(),logs:[{who:'x',notes:'x'.repeat(600000)}]},baseRevision:0}]){
 assert.equal((await post({env,request:request('/api/sync',{method:'POST',token,body})})).status,400);
 }
 assert.equal((await (await get({env,request:request('/api/sync',{token})})).json()).data,null);
});
test('placeholder email and Google POST logins cannot authenticate',async()=>{
 for(const action of ['login_email','login_google']) assert.equal((await authPost({env:{DB:database()},request:request('/api/auth',{method:'POST',body:{action,email:'victim@example.test'}})})).status,400);
});
test('logout revokes server session and clears secure cookie',async()=>{
 const env={DB:database()},token=await session(env.DB);
 const r=await authPost({env,request:request('/api/auth',{method:'POST',token,body:{action:'logout'}})});
 assert.equal(r.status,200);assert.match(r.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Lax; Max-Age=0/);
 assert.equal((await get({env,request:request('/api/sync',{token})})).status,401);
});
test('malformed logout cookie is ignored cleanly while clearing cookie',async()=>{
 const r=await authPost({env:{},request:request('/api/auth',{method:'POST',token:'not-a-hex-token',body:{action:'logout'}})});
 assert.equal(r.status,200);
 assert.match(r.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Lax; Max-Age=0/);
});
test('constant-time state comparison rejects mismatched or malformed states',async()=>{
 const { timingSafeHexEqual } = await import('../server/security.js');
 const a='a'.repeat(64), b='b'.repeat(64);
 assert.equal(timingSafeHexEqual(a,a),true);
 assert.equal(timingSafeHexEqual(a,b),false);
 assert.equal(timingSafeHexEqual(a,'short'),false);
 assert.equal(timingSafeHexEqual('ZZ'+'a'.repeat(62),'ZZ'+'a'.repeat(62)),false);
});
test('OAuth requires configured server credentials',async()=>{
 const r=await authGet({env:{},request:request('/api/auth?action=login')});assert.equal(r.status,503);
});
test('OAuth callback verifies state, uses PKCE, creates session, and cannot replay',async(t)=>{
 const env={DB:database(),APP_ORIGIN:'https://hifz.test',GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'test-secret'};
 const login=await authGet({env,request:request('/api/auth?action=login')});
 const location=new URL(login.headers.get('Location')),state=location.searchParams.get('state');
 assert.equal(location.hostname,'accounts.google.com');assert.equal(location.searchParams.get('code_challenge_method'),'S256');
 let calls=0;
 t.mock.method(globalThis,'fetch',async(url,options)=>{calls++;
 if(url.endsWith('/token')) {assert.ok(options.body.get('code_verifier'));assert.equal(options.body.get('client_id'),'test-client');return Response.json({access_token:'verified-provider-token'});}
 assert.equal(options.headers.Authorization,'Bearer verified-provider-token');
 return Response.json({sub:'123456',email:'real@example.test',email_verified:true,name:'Real User'});
 });
 const callback=(cookieState=state)=>new Request(`https://hifz.test/api/auth?action=callback&code=code&state=${state}`,{headers:{Cookie:`${OAUTH_COOKIE}=${cookieState}`}});
 const bad=await authGet({env,request:callback('b'.repeat(64))});assert.equal(bad.headers.get('Location'),'/?signin=failed');assert.equal(calls,0);
 const good=await authGet({env,request:callback()});assert.equal(good.headers.get('Location'),'/?signin=success');assert.equal(calls,2);
 const sessionCookie=good.headers.getSetCookie().find(c=>c.startsWith(SESSION_COOKIE+'='));assert.match(sessionCookie,/HttpOnly; Secure; SameSite=Lax/);
 const who=await authGet({env,request:new Request('https://hifz.test/api/auth',{headers:{Cookie:sessionCookie.split(';')[0]}})});
 assert.equal((await who.json()).user.id,'google:123456');
 const replay=await authGet({env,request:callback()});assert.equal(replay.headers.get('Location'),'/?signin=failed');assert.equal(calls,2);
});

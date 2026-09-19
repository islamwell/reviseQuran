// Exercise the compiled Pages entrypoint in workerd with a real local D1 binding.
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { readFileSync } from 'node:fs';
import { hashToken, randomToken, SESSION_COOKIE } from '../server/security.js';
import assert from 'node:assert/strict';
const mf=new Miniflare(convertV4MiniflareOptions({name:'hifzflow-test',modules:true,scriptPath:'.wrangler/build/index.js',compatibilityDate:'2026-09-19',compatibilityFlags:['nodejs_compat'],d1Databases:['DB']}));
try {
 const db=await mf.getD1Database('DB');
 for(const stmt of readFileSync(new URL('../migrations/0001_secure_sync.sql',import.meta.url),'utf8').split(';').filter(x=>x.trim())) await db.prepare(stmt).run();
 const token=randomToken();await db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').bind(await hashToken(token),'google:test','test@example.test','Test',Date.now()+60000).run();
 const headers={Cookie:`${SESSION_COOKIE}=${token}`,'X-Hifz-Account':'google:test',Origin:'https://hifz.test','Content-Type':'application/json'},data={memorized:{},stats:{},logs:[]};
 const save=revision=>mf.dispatchFetch('https://hifz.test/api/sync',{method:'POST',headers,body:JSON.stringify({data,baseRevision:revision})});
 const result=await save(0);assert.equal(result.status,200,await result.clone().text());
 const concurrent=await Promise.all([save(1),save(1)]);assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
 const read=await mf.dispatchFetch('https://hifz.test/api/sync',{headers});assert.equal((await read.json()).revision,2);
 const unauth=await mf.dispatchFetch('https://hifz.test/api/sync');assert.equal(unauth.status,401);
 const out=await mf.dispatchFetch('https://hifz.test/api/auth',{method:'POST',headers,body:JSON.stringify({action:'logout'})});assert.equal(out.status,200);
 const revoked=await mf.dispatchFetch('https://hifz.test/api/sync',{headers});assert.equal(revoked.status,401);
 console.log('PASS: compiled Pages worker + local D1; save/restore, concurrent conflict, unauthorized denial, logout revocation.');
} finally {await mf.dispose();}

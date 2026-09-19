import test from 'node:test';
import assert from 'node:assert/strict';
import { SyncClient } from '../lib/sync-client.js';
import { data } from './helpers.js';
function storage() {const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),m};}
function fixture(options={}) {
 const store=options.storage||storage(),user={id:'google:alice',email:'alice@example.test'},statuses=[],applied=[];
 const server={revision:options.revision??1,data:options.data??data(),posts:0,fail:false,conflict:false};
 const fetcher=async(url,init={})=>{
  if(server.fail) throw new Error('offline');
  if(url==='/api/auth') return Response.json({success:true,configured:true,user:options.guest?null:user});
  if(init.method==='POST') {
   server.posts++;
   const p=JSON.parse(init.body);
   if(server.conflict||p.baseRevision!==server.revision)return Response.json({success:false,conflict:true},{status:409});
   server.data=p.data;server.revision++;
   return Response.json({success:true,userId:user.id,revision:server.revision});
  }
  return Response.json({success:true,userId:user.id,revision:server.revision,data:server.data});
 };
 const c=new SyncClient({storage:store,prefix:'test',draftId:options.draftId,defaults:()=>({memorized:{},stats:{},logs:[]}),fetcher,
  apply:(d,u)=>applied.push({d,u}),status:s=>statuses.push(s)});
 return {c,store,user,server,statuses,applied,fetcher};
}
test('restores cloud before any upload on a new device',async()=>{
 const f=fixture();await f.c.start();assert.equal(f.server.posts,0);assert.deepEqual(f.c.data,data());assert.equal(f.statuses.at(-1),'Synced');
});
test('guests never send progress to shared cloud storage',async()=>{
 const f=fixture({guest:true});await f.c.start();f.c.changed(data());await f.c.sync();assert.equal(f.server.posts,0);assert.equal(f.c.user,null);
});
test('failed upload preserves durable draft and does not report synced',async()=>{
 const f=fixture();await f.c.start();f.c.changed({...data(),dailyGoal:20});f.server.fail=true;await f.c.sync();
 assert.equal(f.c.dirty,true);assert.equal(JSON.parse(f.store.getItem(f.c.key())).data.dailyGoal,20);assert.notEqual(f.statuses.at(-1),'Synced');
 f.server.fail=false;await f.c.sync();assert.equal(f.server.data.dailyGoal,20);assert.equal(f.c.dirty,false);
});
test('offline reload retains account draft until session is verified',async()=>{
 const f=fixture();await f.c.start();f.c.changed({...data(),dailyGoal:30});
 const next=fixture({storage:f.store});next.server.fail=true;await next.c.start();
 assert.equal(next.c.data.dailyGoal,30);assert.equal(next.c.verified,false);assert.equal(next.server.posts,0);
});
test('remote edits conflict with pending local edits without data loss',async()=>{
 const f=fixture();await f.c.start();f.c.changed({...data(),dailyGoal:20});f.server.data={...data(),dailyGoal:30};f.server.revision++;
 await f.c.sync();assert.equal(f.c.conflict,true);assert.equal(f.server.posts,0);assert.equal(f.c.data.dailyGoal,20);assert.equal(f.server.data.dailyGoal,30);
 await f.c.resolve('cloud');assert.equal(f.c.data.dailyGoal,30);assert.equal(f.c.conflict,false);assert.equal(f.server.posts,0);
 assert.ok([...f.store.m.keys()].some(k=>k.includes(':recovery:')));
});
test('explicit local conflict resolution uses latest revision and saves recovery copy',async()=>{
 const f=fixture();await f.c.start();f.c.changed({...data(),dailyGoal:20});f.server.revision++;await f.c.sync();
 await f.c.resolve('local');assert.equal(f.server.data.dailyGoal,20);assert.equal(f.c.dirty,false);assert.equal(f.c.conflict,false);
});
test('concurrent server conflict is not reported as success',async()=>{
 const f=fixture();await f.c.start();f.c.changed(data());f.server.conflict=true;await f.c.sync();assert.equal(f.c.conflict,true);assert.equal(f.c.dirty,true);assert.notEqual(f.statuses.at(-1),'Synced');
});
test('old service worker offline 200 response cannot become a successful save',async()=>{
 const f=fixture();await f.c.start();f.c.changed(data());f.c.fetcher=async()=>Response.json({offline:true});await f.c.sync();
 assert.equal(f.c.dirty,true);assert.notEqual(f.statuses.at(-1),'Synced');
});
test('wrong-account response pauses sync without accepting foreign data',async()=>{
 const f=fixture();await f.c.start();f.c.changed(data());f.c.fetcher=async()=>Response.json({success:false},{status:403});await f.c.sync();
 assert.equal(f.c.verified,false);assert.equal(f.c.dirty,true);
});
test('edits made during upload are not marked synced until another save completes',async()=>{
 const f=fixture();await f.c.start();f.c.changed({...data(),dailyGoal:20});
 let block,entered;const started=new Promise(r=>entered=r),gate=new Promise(r=>block=r);let once=true;
 f.c.fetcher=async(url,options)=>{const response=await f.fetcher(url,options);if(options.method==='POST'&&once){once=false;entered();await gate;}return response;};
 const work=f.c.sync();await started;f.c.changed({...data(),dailyGoal:30});block();await work;
 assert.equal(f.server.data.dailyGoal,30);assert.equal(f.server.posts,2);assert.equal(f.c.dirty,false);
});
test('dirty draft survives session expiry and can be resumed after sign-in',async()=>{
 const f=fixture();await f.c.start();f.c.changed({...data(),dailyGoal:20});
 f.c.fetcher=async()=>Response.json({success:false},{status:401});await f.c.sync();assert.equal(f.c.verified,false);
 f.c.fetcher=f.fetcher;await f.c.start();assert.equal(f.server.data.dailyGoal,20);assert.equal(f.c.dirty,false);
});

test('another browser tab cannot erase an unsent draft across reload',async()=>{
 const a=fixture({draftId:'tab-a'});await a.c.start();a.c.changed({...data(),dailyGoal:20});
 const b=fixture({storage:a.store,draftId:'tab-b'});await b.c.start();b.c.changed({...data(),dailyGoal:30});
 const reloaded=fixture({storage:a.store,draftId:'tab-a'});reloaded.server.fail=true;await reloaded.c.start();
 assert.equal(reloaded.c.data.dailyGoal,20);assert.equal(reloaded.c.dirty,true);
});

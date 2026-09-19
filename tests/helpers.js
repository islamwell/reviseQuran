import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { hashToken, SESSION_COOKIE } from '../server/security.js';
export function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../migrations/0001_secure_sync.sql', import.meta.url), 'utf8'));
  return { sqlite, prepare(sql) { return { bind(...args) { return {
    async first() { return sqlite.prepare(sql).get(...args) || null; },
    async run() { return sqlite.prepare(sql).run(...args); },
  }; } }; } };
}
export const data = () => ({ memorized: {114:true}, stats: {'114:0': {a:{lvl:3,iv:14,last:1700000000000},m:null}}, logs: [], dailyGoal:10 });
export function request(path='/api/sync', {method='GET', token, user='google:alice', body, origin='https://hifz.test'}={}) {
  return new Request('https://hifz.test'+path, {method, headers:{'Content-Type':'application/json',Origin:origin,'X-Hifz-Account':user,...(token?{Cookie:`${SESSION_COOKIE}=${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});
}
export async function session(DB, user='google:alice', expires=Date.now()+60000) {
  const token=crypto.randomUUID().replaceAll('-','').repeat(2);
  await DB.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').bind(await hashToken(token),user,user+'@example.test','Test User',expires).run();
  return token;
}

// Test the production output on strict static hosting, with browser HTTP caching disabled.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright';

const root = resolve('dist');
let brokenAsset = null;
const missingRequests = [];
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml', '.png':'image/png' };
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (pathname === '/setup.html') { res.setHeader('Content-Type','text/html'); res.end('<!doctype html><title>Service worker test setup</title>'); return; }
  if (pathname.startsWith('/api/')) { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({success:true,configured:false,user:null})); return; }
  if (brokenAsset && pathname.startsWith('/assets/') && pathname.endsWith('.js')) {
    res.statusCode = brokenAsset === '404' ? 404 : 200;
    res.setHeader('Content-Type','text/html');
    res.end('<!doctype html><title>Incorrect SPA fallback</title>'); return;
  }
  const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
  if (!file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try {
    const content = await readFile(file);
    res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream'); res.end(content);
  } catch { missingRequests.push(pathname); res.writeHead(404).end('Not found'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const launch = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
  : existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' };
let browser;
async function noHttpCache(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
}
async function context() {
  const ctx = await browser.newContext({ viewport:{width:430,height:932}, serviceWorkers:'allow' });
  // External fonts are deliberately absent; core Arabic/English reading must still work.
  await ctx.route('https://**/*', route => route.abort());
  return ctx;
}
try {
  browser = await chromium.launch({ headless:true, ...launch });
  const ctx = await context();
  let page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await noHttpCache(page);
  await page.goto(origin + '/setup.html');
  await page.evaluate(async () => { await caches.open('other-app-cache'); await caches.open('hifzflow-v2.0.2'); });
  await page.goto(origin + '/', { waitUntil:'domcontentloaded' });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.locator('#onboard.open').waitFor();
  await page.locator('#obList [data-sn="114"]').click();
  await page.locator('#onboard .ob-foot button').click();
  const cache = await page.evaluate(async () => {
    const names = await caches.keys();
    const name = names.find(name => name.startsWith('hifzflow-precache-'));
    return { names, urls: (await (await caches.open(name)).keys()).map(r => new URL(r.url).pathname) };
  });
  assert.ok(cache.names.includes('other-app-cache'), 'must not delete unrelated app caches');
  assert.ok(!cache.names.includes('hifzflow-v2.0.2'), 'old HifzFlow cache must be replaced');
  assert.ok(cache.urls.some(p => /^\/assets\/.*\.js$/.test(p)));
  assert.ok(cache.urls.some(p => /^\/assets\/.*\.css$/.test(p)));
  assert.ok(!cache.urls.includes('/app.js') && !cache.urls.includes('/style.css'));
  assert.ok(!cache.urls.includes('/_headers'), '_headers must not be precached as a static asset');
  // Close the online page: offline startup must succeed in a fresh page, not only in memory.
  await page.close();
  await ctx.setOffline(true);
  page = await ctx.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await noHttpCache(page);
  await page.goto(origin + '/?reload=offline-test', { waitUntil:'domcontentloaded' });
  await page.waitForFunction(() => document.querySelectorAll('#surahHeatmapGrid .hm-cell').length === 52);
  const dataset = await page.evaluate(async () => {
    const response = await fetch('/data/quran_63_114.json?v=uncached-query');
    const data = await response.json();
    return { status:response.status, surahs:Object.keys(data).length, ayahs:Object.values(data).reduce((n,s)=>n+s.ayahs.length,0) };
  });
  assert.deepEqual(dataset, {status:200,surahs:52,ayahs:1048});
  const icons = await page.evaluate(async () => {
    const manifest = await (await fetch('/manifest.json')).json();
    return Promise.all(manifest.icons.map(async i => { const r=await fetch(i.src); return {status:r.status,type:r.headers.get('Content-Type'),bytes:(await r.arrayBuffer()).byteLength}; }));
  });
  assert.ok(icons.every(i => i.status===200 && i.type==='image/png' && i.bytes>100));
  await page.locator('nav [data-v="quran"]').click();
  await page.locator('#quranSurahList .surah-card').last().getByRole('button', {name:'Ayah List & Ratings'}).click();
  assert.equal(await page.locator('#ayahSheetContent .ar-big').count(), 6);
  assert.equal(await page.locator('#ayahSheetContent .en-big').count(), 6);
  assert.ok((await page.locator('#ayahSheetContent .ar-big').first().textContent()).trim().length>10);
  await page.locator('#ayahSheetContent .ar-big').first().click();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('hifzflow-v1.1')).stats['114:0'].a.lvl), 1);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => document.querySelectorAll('#surahHeatmapGrid .hm-cell').length===52);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('hifzflow-v1.1')).stats['114:0'].a.lvl), 1);
  const api = await page.evaluate(async () => {
    const r=await fetch('/api/sync', {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    const names=await caches.keys();
    const cached=(await Promise.all(names.map(async n => (await (await caches.open(n)).keys()).map(r=>new URL(r.url).pathname)))).flat();
    return {status:r.status,body:await r.json(),apiCached:cached.some(p=>p.startsWith('/api/'))};
  });
  assert.deepEqual(api, {status:503,body:{success:false,offline:true},apiCached:false});
  assert.equal(await page.evaluate(() => fetch('/assets/does-not-exist.js').then(r=>r.ok).catch(()=>false)), false);
  assert.notEqual(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');
  assert.deepEqual(errors, []);
  if (process.env.OFFLINE_SCREENSHOT) await page.screenshot({path:process.env.OFFLINE_SCREENSHOT});
  await ctx.close();
  console.log('PASS: strict hosting installs hashed JS/CSS, data and icons; fresh offline startup, repeated reloads, 1,048 ayahs, persisted ratings, truthful API failure, and scoped cache cleanup.');

  for (const mode of ['404', 'html']) {
    brokenAsset = mode;
    const bad = await context();
    const p = await bad.newPage();
    await p.goto(origin + '/setup.html');
    const state = await p.evaluate(async () => {
      const registration = await navigator.serviceWorker.register('/sw.js');
      const worker = registration.installing || registration.waiting || registration.active;
      return new Promise((resolve,reject) => {
        const timer=setTimeout(()=>reject(new Error('Install did not settle')),20000);
        const check=()=>{if(['redundant','activated'].includes(worker.state)){clearTimeout(timer);resolve(worker.state);}};
        worker.addEventListener('statechange',check); check();
      });
    });
    assert.equal(state, 'redundant', `${mode} assets must reject installation`);
    assert.equal(await p.evaluate(async()=> (await caches.keys()).some(n=>n.startsWith('hifzflow-precache-'))), false);
    await bad.close();
    console.log(`PASS: ${mode==='404'?'missing assets (404)':'HTML fallback masquerading as JavaScript (200)'} cannot produce an installed offline cache.`);
  }
  assert.deepEqual(missingRequests.filter(p=>p!=='/favicon.ico'), []);
} finally {
  if (browser) await browser.close();
  await new Promise(resolve=>server.close(resolve));
}

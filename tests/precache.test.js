import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { generatePrecache } from '../build/precache.js';
const template = await readFile(new URL('../build/service-worker.js', import.meta.url), 'utf8');
async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'hifz-precache-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = ['index.html', 'manifest.json', 'data/quran_63_114.json', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'assets/index-test123.js', 'assets/index-test123.css'];
  for (const file of files) {
    await mkdir(join(directory, file, '..'), { recursive: true });
    await writeFile(join(directory, file), file + ' content');
  }
  return { directory, files };
}
test('precache uses the emitted hashed assets and actual file contents', async t => {
  const { directory, files } = await fixture(t);
  await writeFile(join(directory, 'sw.js'), 'obsolete worker');
  await writeFile(join(directory, 'assets/debug.js.map'), 'source map');
  const { entries } = await generatePrecache(directory, template);
  assert.deepEqual(entries.map(e => e.url), files.map(f => '/' + f).sort());
  for (const entry of entries) {
    const expected = 'sha256-' + createHash('sha256').update(await readFile(join(directory, entry.url.slice(1)))).digest('base64');
    assert.equal(entry.integrity, expected);
  }
  const worker = await readFile(join(directory, 'sw.js'), 'utf8');
  assert.ok(!worker.includes('__PRECACHE_ENTRIES__'));
  assert.ok(!worker.includes('__PRECACHE_VERSION__'));
});
test('cache version is deterministic and changes with content or worker logic', async t => {
  const { directory } = await fixture(t);
  const first = await generatePrecache(directory, template);
  assert.equal((await generatePrecache(directory, template)).version, first.version);
  await writeFile(join(directory, 'data/quran_63_114.json'), 'new content');
  const second = await generatePrecache(directory, template);
  assert.notEqual(second.version, first.version);
  assert.notEqual((await generatePrecache(directory, template + '\n// revised worker')).version, second.version);
});
test('a missing required offline resource fails the build', async t => {
  const { directory } = await fixture(t);
  await rm(join(directory, 'icons/icon-192.png'));
  await assert.rejects(generatePrecache(directory, template), /missing icons\/icon-192.png/);
});

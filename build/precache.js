import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const CACHEABLE = /\.(?:html|js|css|json|svg|png|ico|webp|woff2?|ttf)$/;
async function listAssets(directory, prefix = '') {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    if (entry.isDirectory()) files.push(...await listAssets(join(directory, entry.name), relative + '/'));
    else if (entry.isFile() && relative !== 'sw.js' && !relative.startsWith('.') && CACHEABLE.test(relative)) files.push(relative);
  }
  return files.sort();
}
export async function generatePrecache(outDir, template) {
  const files = await listAssets(outDir);
  for (const required of ['index.html', 'manifest.json', 'data/quran_63_114.json', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png']) {
    if (!files.includes(required)) throw new Error(`Offline build is missing ${required}`);
  }
  const entries = await Promise.all(files.map(async file => ({
    url: '/' + file,
    integrity: 'sha256-' + createHash('sha256').update(await readFile(join(outDir, file))).digest('base64'),
  })));
  const version = createHash('sha256').update(template).update(JSON.stringify(entries)).digest('hex').slice(0, 24);
  const worker = template.replace('__PRECACHE_VERSION__', JSON.stringify(`hifzflow-precache-${version}`))
    .replace('__PRECACHE_ENTRIES__', JSON.stringify(entries, null, 2));
  await writeFile(join(outDir, 'sw.js'), worker);
  return { entries, version };
}

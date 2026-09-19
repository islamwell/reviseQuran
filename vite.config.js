import { defineConfig } from 'vite';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { generatePrecache } from './build/precache.js';

let outputDirectory;
export default defineConfig({
  plugins: [{
    name: 'hifzflow-production-precache',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      if (config.base !== '/') throw new Error('HifzFlow currently requires deployment at the origin root.');
      outputDirectory = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const template = await readFile(new URL('./build/service-worker.js', import.meta.url), 'utf8');
      await generatePrecache(outputDirectory, template);
    },
  }],
});

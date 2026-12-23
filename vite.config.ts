import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Zero-dependency Vite plugin that injects built asset filenames into dist/sw.js
 * so the cache-first PWA Service Worker precaches the exact production bundle.
 */
function swPrecachePlugin(): Plugin {
  return {
    name: 'aetheria-sw-precache',
    writeBundle(options, bundle) {
      const outDir = options.dir ?? resolve(process.cwd(), 'dist');
      const swPath = resolve(outDir, 'sw.js');
      try {
        const assets = Object.keys(bundle)
          .filter((name) => name.endsWith('.js') || name.endsWith('.css'))
          .map((name) => `./${name}`);
        const raw = readFileSync(swPath, 'utf-8');
        const updated = raw.replace(
          '/*__PRECACHE_ASSETS__*/[]',
          JSON.stringify(assets),
        );
        writeFileSync(swPath, updated, 'utf-8');
      } catch {
        // Ignore if sw.js isn't present in dev mode
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [swPrecachePlugin()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});

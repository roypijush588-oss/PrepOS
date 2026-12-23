import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const rootDir = import.meta.dirname;

function collectPrecacheFiles(dir: string, baseDir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const fullPath = path.join(dir, entry.name);
    const rel = path.relative(baseDir, fullPath).split(path.sep).join('/');
    if (rel === 'sw.js' || rel.startsWith('assets/aistudio')) {
      continue;
    }
    if (entry.isDirectory()) {
      results.push(...collectPrecacheFiles(fullPath, baseDir));
    } else if (!rel.endsWith('.map')) {
      results.push(`/${rel}`);
    }
  }
  return results;
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'inject-sw-precache',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const swPath = path.join(distDir, 'sw.js');
          if (!fs.existsSync(swPath)) {
            return;
          }
          const files = collectPrecacheFiles(distDir, distDir).sort();
          const precacheUrls = ['/', ...files];
          const hashInput = crypto.createHash('sha256');
          for (const relUrl of files) {
            const abs = path.join(distDir, relUrl.slice(1));
            hashInput.update(relUrl);
            hashInput.update(fs.readFileSync(abs));
          }
          const buildHash = hashInput.digest('hex').slice(0, 10);
          let swContent = fs.readFileSync(swPath, 'utf-8');
          swContent = swContent.replace(
            "const CACHE_VERSION = 'v2';",
            `const CACHE_VERSION = 'v2-${buildHash}';`
          );
          swContent = swContent.replace(
            /\/\*__PRECACHE_MANIFEST__\*\/\s*\[[\s\S]*?\];/,
            `${JSON.stringify(precacheUrls, null, 2)};`
          );
          fs.writeFileSync(swPath, swContent, 'utf-8');
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

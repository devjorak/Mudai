import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(({command}) => {
  return {
    // Use '/' in dev preview so Vite middleware resolves modules reliably,
    // and './' in production builds so dist/ deploys cleanly to GitHub Pages, PWA, and Android assets.
    base: command === 'build' ? './' : '/',
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'prepare-pages-and-android-bundle',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const rootDir = import.meta.dirname;
          const distDir = path.resolve(rootDir, 'dist');
          if (!fs.existsSync(distDir)) {
            return;
          }

          // 1. Copy src/assets into dist/ as a safety fallback for any static asset lookups.
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }

          // 2. Ensure GitHub Pages SPA fallback (404.html) and .nojekyll exist in dist/
          const indexHtml = path.join(distDir, 'index.html');
          if (fs.existsSync(indexHtml)) {
            fs.copyFileSync(indexHtml, path.join(distDir, '404.html'));
          }
          fs.writeFileSync(path.join(distDir, '.nojekyll'), '');

          // 3. Remove any AI Studio preview attachments from dist/ so production bundles stay clean
          const previewAttachmentsDir = path.join(distDir, 'assets', 'aistudio');
          if (fs.existsSync(previewAttachmentsDir)) {
            fs.rmSync(previewAttachmentsDir, {recursive: true, force: true});
          }

          // 4. Mirror dist/ into docs/ so GitHub Pages branch deployment (main -> /docs) also works immediately
          try {
            const docsDir = path.resolve(rootDir, 'docs');
            fs.rmSync(docsDir, {recursive: true, force: true});
            fs.mkdirSync(docsDir, {recursive: true});
            fs.cpSync(distDir, docsDir, {
              recursive: true,
              force: true,
              filter: (src) => !src.includes(`${path.sep}aistudio`),
            });
          } catch {
            // Optional mirror skipped in read-only or container build environments
          }

          // 5. Mirror dist/ into android/app/src/main/assets/www/ so Android Studio builds a 100% standalone APK
          try {
            const androidMainDir = path.resolve(rootDir, 'android/app/src/main');
            if (fs.existsSync(androidMainDir)) {
              const androidWwwDir = path.join(androidMainDir, 'assets/www');
              fs.rmSync(androidWwwDir, {recursive: true, force: true});
              fs.mkdirSync(androidWwwDir, {recursive: true});
              fs.cpSync(distDir, androidWwwDir, {
                recursive: true,
                force: true,
                filter: (src) => !src.includes(`${path.sep}aistudio`),
              });
            }
          } catch {
            // Optional mirror skipped in read-only or container build environments
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

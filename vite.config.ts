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

          // 1. Ensure GitHub Pages SPA fallback (404.html) and .nojekyll exist in dist/
          const indexHtml = path.join(distDir, 'index.html');
          if (fs.existsSync(indexHtml)) {
            fs.copyFileSync(indexHtml, path.join(distDir, '404.html'));
          }
          fs.writeFileSync(path.join(distDir, '.nojekyll'), '');

          // 2. Remove any AI Studio preview attachments from dist/ so production bundles stay clean
          const previewAttachmentsDir = path.join(distDir, 'assets', 'aistudio');
          if (fs.existsSync(previewAttachmentsDir)) {
            fs.rmSync(previewAttachmentsDir, {recursive: true, force: true});
          }

          // 3. Mirror dist/ into docs/ so GitHub Pages branch deployment (main -> /docs) also works immediately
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

          // 4. Mirror dist/ into android/app/src/main/assets/www/ so Android Studio builds a 100% standalone AAB/APK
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
    build: {
      target: 'es2020',
      cssMinify: true,
      reportCompressedSize: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (id.includes('firebase')) return 'vendor-firebase';
            if (id.includes('motion') || id.includes('framer-motion')) return 'vendor-motion';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) {
              return 'vendor-react';
            }
          },
        },
      },
    },
    esbuild: {
      drop: command === 'build' ? ['debugger'] : [],
    },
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

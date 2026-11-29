import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { existsSync, readFileSync } from 'fs';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// The app shows its version (from package.json) in the top-right menu
const appVersion: string = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')).version;

/**
 * The face detector's WASM (auto-reframe) ships with the app so it works offline: served at /mediapipe/
 * from node_modules in dev, written into dist/mediapipe/ by the build. Only the SIMD build is shipped
 * (every current Chromium and Electron has WASM SIMD).
 */
const MEDIAPIPE_FILES = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'];
const mediapipeDir = path.resolve(__dirname, 'node_modules/@mediapipe/tasks-vision/wasm');
function mediapipeWasm(): Plugin {
  return {
    name: 'mediapipe-wasm',
    configureServer(server) {
      server.middlewares.use('/mediapipe', (req, res, next) => {
        const name = (req.url || '').split('?')[0].replace(/^\//, '');
        if (!MEDIAPIPE_FILES.includes(name)) return next();
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.end(readFileSync(path.join(mediapipeDir, name)));
      });
    },
    generateBundle() {
      for (const name of MEDIAPIPE_FILES) {
        const file = path.join(mediapipeDir, name);
        if (!existsSync(file)) this.error(`Missing ${file}: run npm install`);
        this.emitFile({ type: 'asset', fileName: `mediapipe/${name}`, source: readFileSync(file) });
      }
    },
  };
}

export default defineConfig(() => {
  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
    plugins: [
      react(),
      tailwindcss(),
      mediapipeWasm(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['logo.png', 'favicon.ico', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
        manifest: {
          id: '/',
          name: 'Husnexa Captionit',
          short_name: 'Captionit',
          description:
            'Local-first video captioning studio for spoken Urdu, Punjabi, and Arabic clips with RTL Nastaliq typography, 5 Hz blinking emojis, retro VHS/CRT styling, and one-click caption styles.',
          theme_color: '#f4f5fb',
          background_color: '#f4f5fb',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          runtimeCaching: [
            {
              // Face detector for auto-reframe (large, so cached when first used instead of precached)
              urlPattern: ({ url }) => url.pathname.startsWith('/mediapipe/') || url.pathname.startsWith('/models/'),
              handler: 'CacheFirst',
              options: { cacheName: 'face-detector', cacheableResponse: { statuses: [200] } },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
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
      // The app writes job files (captions, transcripts, SRT) into data/ and uploads/ while you edit;
      // watching them made Vite reload the whole page on every caption drag.
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : { ignored: ['**/data/**', '**/uploads/**', '**/dist/**', '**/dist-server/**', '**/dist-desktop/**'] },
    },
  };
});

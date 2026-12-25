import fs from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
import { VitePWA } from 'vite-plugin-pwa';

const EXCALIDRAW_FONTS = path.resolve(import.meta.dirname, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts');

/** Serves the canvas fonts from our own server, at /excalidraw/fonts. */
const excalidrawFonts = (): Plugin => ({
  name: 'excalidraw-fonts',
  configureServer(server) {
    server.middlewares.use('/excalidraw/fonts', (req, res, next) => {
      const file = path.join(EXCALIDRAW_FONTS, path.normalize(decodeURIComponent((req.url || '').split('?')[0])));
      if (!file.startsWith(EXCALIDRAW_FONTS) || !file.endsWith('.woff2') || !fs.existsSync(file)) { next(); return; }
      res.setHeader('Content-Type', 'font/woff2');
      fs.createReadStream(file).pipe(res);
    });
  },
  generateBundle() {
    for (const name of fs.readdirSync(EXCALIDRAW_FONTS, { recursive: true }) as string[]) {
      if (!name.endsWith('.woff2')) { continue; }
      this.emitFile({
        type: 'asset',
        fileName: `excalidraw/fonts/${name.split(path.sep).join('/')}`,
        source: fs.readFileSync(path.join(EXCALIDRAW_FONTS, name)),
      });
    }
  },
});

/** Files that not everybody needs: the canvas with its diagram import, the editor in other languages, and the error reports. */
const isExtra = (moduleId: string) => /\/CanvasEditor\.tsx$|@sentry\/browser\/|@blocknote\/core\/dist\/(?!en-)[a-z]{2}(-[a-z]+)?-[\w-]+\.js$/.test(moduleId);

/**
 * The files of the app itself, kept on the device so it opens without a connection.
 * Follows the imports, because file names change with every version of a package.
 */
const offlineFiles = () => {
  const files = new Set<string>();
  const plugin: Plugin = {
    name: 'offline-files',
    generateBundle(_options, bundle) {
      const add = (name: string) => {
        const chunk = bundle[name];
        if (files.has(name) || chunk?.type !== 'chunk' || (chunk.facadeModuleId && isExtra(chunk.facadeModuleId))) { return; }
        files.add(name);
        chunk.viteMetadata?.importedCss.forEach((css) => files.add(css));
        [...chunk.imports, ...chunk.dynamicImports].forEach(add);
      };
      Object.values(bundle).forEach((file) => file.type === 'chunk' && file.isEntry && add(file.fileName));
    },
  };
  return { files, plugin };
};
const offline = offlineFiles();

export default defineConfig(({ mode: _mode }) => ({
  define: {
    __FIREBASE_API_KEY__: JSON.stringify(process.env.VITE_FIREBASE_API_KEY || ''),
    __FIREBASE_AUTH_DOMAIN__: JSON.stringify(process.env.VITE_FIREBASE_AUTH_DOMAIN || ''),
    __FIREBASE_PROJECT_ID__: JSON.stringify(process.env.VITE_FIREBASE_PROJECT_ID || ''),
    __FIREBASE_STORAGE_BUCKET__: JSON.stringify(process.env.VITE_FIREBASE_STORAGE_BUCKET || ''),
    __FIREBASE_MESSAGING_SENDER_ID__: JSON.stringify(process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || ''),
    __FIREBASE_APP_ID__: JSON.stringify(process.env.VITE_FIREBASE_APP_ID || ''),
  },
  server: {
    host: '::',
    port: 8081,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        secure: false,
      },
      '/uploads': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        secure: false,
      },
      '/socket.io': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        ws: true,
      },
    },
    headers: {

      'Content-Security-Policy':
        "script-src 'self' 'unsafe-eval' 'unsafe-inline' blob: https://apis.google.com https://www.googleapis.com https://www.gstatic.com https://www.google.com; " +
        "frame-src 'self' http://127.0.0.1:9099 https://*.firebaseapp.com https://*.google.com https://www.google.com; " +
        "connect-src 'self' http://localhost:* ws://localhost:* http://127.0.0.1:* ws://127.0.0.1:* https://apis.google.com https://*.googleapis.com https://*.firebaseio.com https://*.firebase.google.com https://www.google.com https://www.gstatic.com https://*.ws.pusherapp.com https://api.github.com https://github.com https://*.onrender.com wss://*.onrender.com https://api.pwnedpasswords.com; " +
        "worker-src 'self' blob:; " +
        "object-src 'none';",
    },
  },
  build: {
    // The code is public anyway, and with these an error report names the real file and line.
    sourcemap: Boolean(process.env.VITE_SENTRY_DSN),
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, 'index.html'),
        // Bundle the Firebase messaging SW through Vite so the `define`
        // placeholders get substituted from env at build time.
        'firebase-messaging-sw': path.resolve(import.meta.dirname, 'src/firebase-messaging-sw.js'),
      },
      output: {
        // Keep the SW at a stable, predictable URL for registration.
        entryFileNames: (chunk) =>
          chunk.name === 'firebase-messaging-sw'
            ? 'firebase-messaging-sw.js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
  plugins: [
    react(),
    excalidrawFonts(),
    offline.plugin,
    VitePWA({
      registerType: _mode === 'development' ? 'prompt' : 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['zync-white.webp', 'zync-dark.webp'],
      manifestFilename: 'manifest.json',
      manifest: {
        name: 'ZYNC',
        short_name: 'ZYNC',
        description: 'ZYNC collaboration platform',
        background_color: '#09090b',
        theme_color: '#09090b',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/zync-white.webp',
            sizes: '192x192',
            type: 'image/webp',
          },
          {
            src: '/zync-white.webp',
            sizes: '512x512',
            type: 'image/webp',
          },
          {
            src: '/zync-white.webp',
            sizes: '512x512',
            type: 'image/webp',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // The app itself, so it opens without a connection.
        globPatterns: ['**/*.{js,css,html,ico,svg,webp,json,woff2}'],
        globIgnores: ['excalidraw/**'],
        // The rest of the assets are loaded, and then kept, when somebody uses them.
        manifestTransforms: [
          (entries) => ({
            manifest: entries.filter(({ url }) => !url.startsWith('assets/') || offline.files.has(url)),
            warnings: [],
          }),
        ],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/socket\.io\//],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ sameOrigin, url }) => sameOrigin && /^\/(assets|excalidraw)\//.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'zync-assets', expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 60 } },
          },
        ],
      },
      devOptions: {
        enabled: true,
        suppressWarnings: true,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
}));

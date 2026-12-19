import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import {
  loadChangelog,
  serializeChangelog,
} from './scripts/changelogFragments.ts';
import { selfHostedAssetsPlugin } from './scripts/selfHostedAssetsPlugin.ts';
import { devServerFsDeny } from './scripts/devServerFsDeny.ts';

let __APP_VERSION__ = 'dev';
let __APP_BUILD_ID__ = 'dev';
let __APP_BUILD_DATE__ = 'dev';
try {
  const raw = fs.readFileSync(
    path.resolve(__dirname, 'public/version.json'),
    'utf-8'
  );
  const parsed = JSON.parse(raw);
  __APP_VERSION__ = parsed.version;
  __APP_BUILD_ID__ = parsed.buildId ?? parsed.version;
  __APP_BUILD_DATE__ = parsed.buildDate ?? 'dev';
} catch {
  // version.json hasn't been generated yet (fresh checkout) – fall back to 'dev'
}

const PDFJS_WASM_DIR = path.resolve(__dirname, 'node_modules/pdfjs-dist/wasm');
const PDFJS_WASM_FILES = [
  'jbig2.wasm',
  'jbig2_nowasm_fallback.js',
  'openjpeg.wasm',
  'openjpeg_nowasm_fallback.js',
  'qcms_bg.wasm',
];
const pdfjsWasmPlugin = (): Plugin => ({
  name: 'pdfjs-wasm',
  configureServer(server) {
    server.middlewares.use('/pdfjs-wasm', (req, res, next) => {
      const name = (req.url ?? '').replace(/^\/+/, '').split('?')[0];
      if (!PDFJS_WASM_FILES.includes(name)) return next();
      res.setHeader(
        'Content-Type',
        name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'
      );
      fs.createReadStream(path.join(PDFJS_WASM_DIR, name)).pipe(res);
    });
  },
  generateBundle() {
    for (const name of PDFJS_WASM_FILES) {
      this.emitFile({
        type: 'asset',
        fileName: `pdfjs-wasm/${name}`,
        source: fs.readFileSync(path.join(PDFJS_WASM_DIR, name)),
      });
    }
  },
});

const changelogPlugin = (): Plugin => {
  let outFile: string | null = null;
  return {
    name: 'changelog-fragments',
    configResolved(config) {
      outFile =
        config.command === 'build' && config.publicDir
          ? path.resolve(config.root, config.build.outDir, 'changelog.json')
          : null;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if ((req.url ?? '').split('?')[0] !== '/changelog.json') return next();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(serializeChangelog(loadChangelog(__dirname)));
      });
    },
    closeBundle() {
      if (outFile && fs.existsSync(outFile)) {
        fs.writeFileSync(outFile, serializeChangelog(loadChangelog(__dirname)));
      }
    },
  };
};

const FIRESTORE_GUARD = path.resolve(
  __dirname,
  'utils/firestoreViewAsGuard.ts'
);
const firestoreViewAsGuardPlugin = (): Plugin => ({
  name: 'firestore-view-as-guard',
  enforce: 'pre',
  resolveId(source, importer) {
    if (source !== 'firebase/firestore' || !importer) return null;
    const from = importer.split(String.fromCharCode(92)).join('/');
    if (from.includes('/node_modules/')) return null;
    if (path.resolve(importer.split('?')[0]) === FIRESTORE_GUARD) return null;
    return FIRESTORE_GUARD;
  },
});

const commonServerConfig = {
  port: 3000,
  host: 'localhost',
};

export default defineConfig({
  server: {
    ...commonServerConfig,
    fs: { deny: devServerFsDeny(__dirname) },
    watch: {
      ignored: (p: string) =>
        p
          .split(String.fromCharCode(92))
          .join('/')
          .includes('/.claude/worktrees/'),
    },
  },
  preview: commonServerConfig,
  plugins: [
    ...(process.env.VITEST ? [] : [firestoreViewAsGuardPlugin()]),
    react(),
    pdfjsWasmPlugin(),
    selfHostedAssetsPlugin(),
    changelogPlugin(),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(__APP_VERSION__),
    __APP_BUILD_ID__: JSON.stringify(__APP_BUILD_ID__),
    __APP_BUILD_DATE__: JSON.stringify(__APP_BUILD_DATE__),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
      ...(process.env.GRADER_PROFILE
        ? { 'react-dom/client': 'react-dom/profiling' }
        : {}),
    },
  },
  build: {
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 20,
            },
            {
              name: (id: string) =>
                `firebase-${/[\\/]node_modules[\\/]@?firebase[\\/](app|auth|firestore|storage|functions)/.exec(id)?.[1] ?? 'core'}`,
              test: /[\\/]node_modules[\\/]@?firebase[\\/]/,
              priority: 20,
            },
            {
              name: 'dnd-kit',
              test: /[\\/]node_modules[\\/]@dnd-kit[\\/]/,
              priority: 20,
            },
            {
              name: 'imgly-bg-removal',
              test: /[\\/]node_modules[\\/]@imgly[\\/]background-removal[\\/]/,
              priority: 20,
            },
            {
              name: 'utils',
              test: /[\\/]node_modules[\\/](html-to-image|jszip)[\\/]/,
              priority: 20,
            },
            { name: 'startup', tags: ['$initial'], priority: 10 },
          ],
        },
      },
    },
  },
});

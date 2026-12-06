// Builds the Claude connector's chat pages (quiz preview card, sketch canvas and its widget page) into dist/mcp-app, apart from the app's chunks.
import path from 'path';
import { defineConfig, type PluginOption } from 'vite';
import base from './vite.config';

const plugins = (base.plugins ?? []).filter(
  (p: PluginOption) =>
    !(
      p &&
      typeof p === 'object' &&
      'name' in p &&
      (p.name === 'pdfjs-wasm' || p.name === 'self-hosted-assets')
    )
);

export default defineConfig({
  ...base,
  plugins,
  base: '/mcp-app/',
  publicDir: false,
  // Lazy chunks load relative to the script, since the card's page runs on Claude's origin.
  experimental: {
    renderBuiltUrl: (_file, { hostType }) =>
      hostType === 'js' ? { relative: true } : undefined,
  },
  build: {
    outDir: 'dist/mcp-app',
    emptyOutDir: true,
    // The card is one page that loads the student player; the main app's 500 kB warning does not apply.
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      input: {
        'quiz-preview': path.resolve(__dirname, 'mcpApps/quiz-preview.html'),
        'sketch-canvas': path.resolve(__dirname, 'mcpApps/sketch-canvas.html'),
        'playground-widget': path.resolve(
          __dirname,
          'mcpApps/playground-widget.html'
        ),
      },
    },
  },
});

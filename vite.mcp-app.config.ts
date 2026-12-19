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
  experimental: {
    renderBuiltUrl: (_file, { hostType }) =>
      hostType === 'js' ? { relative: true } : undefined,
  },
  build: {
    outDir: 'dist/mcp-app',
    emptyOutDir: true,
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

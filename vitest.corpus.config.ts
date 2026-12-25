import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: [
        './tests/setTz.ts',
        './tests/setup.ts',
        './tests/setup-dom.ts',
      ],
      include: ['tests/importCorpus/**/*.test.ts'],
    },
  })
);

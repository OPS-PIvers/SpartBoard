import { resolve } from 'node:path';
import { defineConfig, mergeConfig, configDefaults } from 'vitest/config';
import { weightedShardSequencer } from './scripts/weightedShardSequencer.ts';
import viteConfig from './vite.config';
import { domTestFiles } from './scripts/domTestFiles.ts';

process.env.TZ = 'UTC';

const domTests = domTestFiles(import.meta.dirname);

export default mergeConfig(
  viteConfig,
  defineConfig({
    resolve: {
      alias: [
        {
          find: /^mathlive$/,
          replacement: resolve(
            import.meta.dirname,
            'node_modules/mathlive/mathlive.min.mjs'
          ),
        },
      ],
    },
    test: {
      globals: true,
      pool: 'threads',
      exclude: [
        ...configDefaults.exclude,
        'tests/e2e/**',
        'tests/e2e-emulator/**',
        'tests/rules/**',
        'tests/perf/**',
        'tests/importCorpus/**',
        'functions/**',
        '.claude/worktrees/**',
        '.pnpm-store/**',
      ],
      projects: [
        {
          extends: true,
          test: {
            name: 'node',
            environment: 'node',
            setupFiles: ['./tests/setTz.ts', './tests/setup.ts'],
            include: ['**/*.test.ts'],
            exclude: domTests,
          },
        },
        {
          extends: true,
          test: {
            name: 'dom',
            environment: 'jsdom',
            setupFiles: [
              './tests/setTz.ts',
              './tests/setup.ts',
              './tests/setup-dom.ts',
              './tests/setup-axe.ts',
            ],
            include: ['**/*.{test,spec}.{tsx,js,jsx,mjs}', ...domTests],
          },
        },
      ],
      coverage: {
        exclude: ['locales/**'],
        thresholds: {
          lines: 30,
          functions: 30,
          statements: 30,
          branches: 30,
        },
      },
      sequence: { sequencer: weightedShardSequencer('root') },
    },
  })
);

import { defineConfig, mergeConfig, configDefaults } from 'vitest/config';
import { weightedShardSequencer } from './scripts/weightedShardSequencer.ts';
import viteConfig from './vite.config';

process.env.TZ = 'UTC';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      globals: true,
      environment: 'jsdom',
      pool: 'threads',
      setupFiles: [
        './tests/setTz.ts',
        './tests/setup.ts',
        './tests/setup-axe.ts',
      ],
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

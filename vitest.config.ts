import { defineConfig, mergeConfig, configDefaults } from 'vitest/config';
import viteConfig from './vite.config';
import { weightedShardSequencer } from './scripts/weightedShardSequencer.ts';

process.env.TZ = 'UTC';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      globals: true,
      environment: 'jsdom',
      pool: 'threads',
      sequence: { sequencer: weightedShardSequencer('root') },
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
    },
  })
);

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { weightedShardSequencer } from './scripts/weightedShardSequencer.ts';

const RULES_DIR = fileURLToPath(new URL('./tests/rules', import.meta.url));

const storageSuites = readdirSync(RULES_DIR)
  .filter((name) => name.endsWith('.test.ts'))
  .filter((name) =>
    /storage:\s*\{/.test(readFileSync(`${RULES_DIR}/${name}`, 'utf8'))
  )
  .map((name) => `tests/rules/${name}`);

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
  test: {
    environment: 'node',
    globals: true,
    sequence: { sequencer: weightedShardSequencer('rules') },
    testTimeout: 30000,
    hookTimeout: 30000,
    projects: [
      {
        extends: true,
        test: {
          name: 'rules',
          include: ['tests/rules/**/*.test.ts'],
          exclude: storageSuites,
        },
      },
      {
        extends: true,
        test: {
          name: 'rules-storage',
          include: storageSuites,
          fileParallelism: false,
        },
      },
    ],
  },
});

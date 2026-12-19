import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execFileSync } from 'child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');

function readWorkflow(name: string): string {
  return readFileSync(resolve(repoRoot, '.github/workflows', name), 'utf-8');
}

function lintAppLines(yaml: string): string[] {
  return yaml
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => !l.startsWith('#') && l.includes('pnpm run lint:app'));
}

describe('Node worker_threads do not inherit the parent --max-old-space-size (empirical)', () => {
  it('a worker spawned the way ESLint spawns lint workers ignores the raised parent heap flag', () => {
    const probe = resolve(__dirname, 'fixtures/eslintWorkerMemoryProbe.mjs');
    const bigHeapMb = 9000;
    const output = execFileSync(
      process.execPath,
      [`--max-old-space-size=${bigHeapMb}`, probe],
      { encoding: 'utf-8', timeout: 10_000 }
    );
    const parsed = JSON.parse(output) as { maxOldGenerationSizeMb: unknown };
    const workerMaxOldGenMb = Number(parsed.maxOldGenerationSizeMb);
    expect(Number.isFinite(workerMaxOldGenMb)).toBe(true);
    expect(workerMaxOldGenMb).toBeLessThan(bigHeapMb);
  });
});

describe('CI workflow: type-aware ESLint concurrency must not assume NODE_OPTIONS applies per worker', () => {
  const workflows = [
    'pr-validation.yml',
    'firebase-deploy.yml',
    'firebase-dev-deploy.yml',
  ];

  for (const name of workflows) {
    it(`${name}'s lint:app step(s) do not pass --concurrency`, () => {
      const yaml = readWorkflow(name);
      const lines = lintAppLines(yaml);
      expect(
        lines.length,
        `expected a 'pnpm run lint:app' step in ${name}`
      ).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line).not.toMatch(/--concurrency/);
      }
    });
  }
});

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const workflowsDir = resolve(__dirname, '../.github/workflows');

function readWorkflow(name: string): string {
  return readFileSync(resolve(workflowsDir, name), 'utf-8');
}

function includesFunctionsTests(yaml: string): boolean {
  return yaml.split('\n').some((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) return false;
    return (
      trimmed.includes('pnpm run test:all') ||
      trimmed.includes('pnpm test:all') ||
      trimmed.includes('pnpm -C functions')
    );
  });
}

describe('CI workflow: functions tests must run in deploy pipelines', () => {
  it('firebase-deploy.yml (production) runs the functions test suite', () => {
    const yaml = readWorkflow('firebase-deploy.yml');
    expect(includesFunctionsTests(yaml)).toBe(true);
  });

  it('firebase-dev-deploy.yml (dev preview) runs the functions test suite', () => {
    const yaml = readWorkflow('firebase-dev-deploy.yml');
    expect(includesFunctionsTests(yaml)).toBe(true);
  });

  it('pr-validation.yml already runs the functions test suite (baseline)', () => {
    const yaml = readWorkflow('pr-validation.yml');
    expect(includesFunctionsTests(yaml)).toBe(true);
  });
});

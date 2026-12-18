import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const workflowsDir = resolve(__dirname, '../.github/workflows');

function readWorkflow(name: string): string {
  return readFileSync(resolve(workflowsDir, name), 'utf-8');
}

function includesRulesTests(yaml: string): boolean {
  return yaml.split('\n').some((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) return false;
    return (
      trimmed.includes('pnpm run test:rules') ||
      trimmed.includes('pnpm test:rules')
    );
  });
}

function firstMatchIndex(
  yaml: string,
  predicate: (line: string) => boolean
): number {
  const lines = yaml.split('\n');
  return lines.findIndex((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) return false;
    return predicate(trimmed);
  });
}

function jobNeeds(yaml: string, jobName: string): string[] | null {
  const lines = yaml.split('\n');
  const jobStart = lines.findIndex(
    (l) => l.trim() === `${jobName}:` && /^ {2}\S/.test(l)
  );
  if (jobStart === -1) return null;
  const nextJobStart = lines.findIndex(
    (l, i) => i > jobStart && /^ {2}\S.*:\s*$/.test(l)
  );
  const blockEnd = nextJobStart === -1 ? lines.length : nextJobStart;
  const needsLine = lines
    .slice(jobStart, blockEnd)
    .find((l) => /^\s*needs:/.test(l));
  if (!needsLine) return null;
  const match = needsLine.match(/needs:\s*\[(.*)\]/);
  if (!match) return null;
  return match[1].split(',').map((s) => s.trim());
}

describe('CI workflow: Firestore rules tests must run in deploy pipelines', () => {
  it('firebase-deploy.yml (production) runs the Firestore rules test suite before deploying rules', () => {
    const yaml = readWorkflow('firebase-deploy.yml');
    expect(includesRulesTests(yaml)).toBe(true);

    const rulesTestLine = firstMatchIndex(yaml, (l) =>
      l.includes('pnpm run test:rules')
    );
    const deployLine = firstMatchIndex(yaml, (l) =>
      l.includes('Deploy Firebase Rules, Indexes, Functions, Storage')
    );
    expect(deployLine).toBeGreaterThan(-1);
    expect(rulesTestLine).toBeGreaterThan(-1);
    expect(rulesTestLine).toBeLessThan(deployLine);
  });

  it('firebase-dev-deploy.yml (dev preview) runs the Firestore rules test suite before deploying rules', () => {
    const yaml = readWorkflow('firebase-dev-deploy.yml');
    expect(includesRulesTests(yaml)).toBe(true);

    const rulesTestLine = firstMatchIndex(yaml, (l) =>
      l.includes('pnpm run test:rules')
    );
    const deployLine = firstMatchIndex(yaml, (l) =>
      l.includes('Deploy Firebase Rules, Indexes, Functions, Storage')
    );
    expect(deployLine).toBeGreaterThan(-1);
    expect(rulesTestLine).toBeGreaterThan(-1);
    expect(rulesTestLine).toBeLessThan(deployLine);

    expect(jobNeeds(yaml, 'deploy')).toContain('rules');
  });

  it('pr-validation.yml already runs the Firestore rules test suite (baseline)', () => {
    const yaml = readWorkflow('pr-validation.yml');
    expect(includesRulesTests(yaml)).toBe(true);
  });
});

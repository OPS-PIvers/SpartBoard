import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
  extensionImports,
  needsJob,
  rulesImports,
} from '@/.github/scripts/needs-job.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rules = (changed: string[]) => needsJob('rules', changed, root);
const extension = (changed: string[]) => needsJob('extension', changed, root);

describe('needs-job.mjs rules', () => {
  it('runs rules tests for rules, their tests, their scripts and shared config', () => {
    for (const path of [
      'firestore.rules',
      'storage.rules',
      'tests/rules/quiz.test.ts',
      'scripts/runRulesTests.mjs',
      'scripts/rulesAst/parse.mjs',
      'firebase.json',
      'pnpm-lock.yaml',
      'package.json',
      '.github/workflows/pr-validation.yml',
      '.github/scripts/needs-job.mjs',
    ]) {
      expect(rules([path]), path).toBe(true);
    }
  });

  it('runs rules tests when app code their tests import changes', () => {
    const imports = rulesImports(root);
    expect(imports.has('utils/quizResponseKey.ts')).toBe(true);
    expect(imports.has('types.ts')).toBe(true);
    expect(rules(['utils/quizResponseKey.ts'])).toBe(true);
  });

  it('skips rules tests for app, functions and doc changes they never read', () => {
    expect(rules(['components/widgets/Clock/Widget.tsx'])).toBe(false);
    expect(rules(['functions/src/aiRouter.ts'])).toBe(false);
    expect(rules(['docs/ONBOARDING.md', 'AGENT_BACKLOG.md'])).toBe(false);
  });

  it('wires the decision into PR Validation and keeps the count guard running', () => {
    const workflow = readFileSync(
      resolve(root, '.github/workflows/pr-validation.yml'),
      'utf-8'
    );
    expect(workflow).toContain('node .github/scripts/needs-job.mjs rules');
    expect(workflow).toContain("needs.changes.outputs.rules == 'true'");
    expect(workflow).toContain(
      "(needs.rules.result == 'success' || needs.rules.result == 'skipped')"
    );
  });
});

describe('needs-job.mjs extension', () => {
  it('runs the benchmark for the extension, the tour components and shared config', () => {
    for (const path of [
      'extension/manifest.json',
      'extension/src/overlay/overlay.css',
      'components/tours/TourBar.tsx',
      'pnpm-lock.yaml',
      '.github/workflows/pr-validation.yml',
    ]) {
      expect(extension([path]), path).toBe(true);
    }
  });

  it('runs the benchmark when app code the extension imports changes', () => {
    const imports = extensionImports(root);
    expect(imports.has('utils/selectMenu.ts')).toBe(true);
    expect([...imports].filter((p) => p.includes('node_modules'))).toEqual([]);
    expect(extension(['utils/selectMenu.ts'])).toBe(true);
  });

  it('skips the benchmark for unrelated code, types, wording and docs', () => {
    for (const path of [
      'components/widgets/Clock/Widget.tsx',
      'functions/src/aiRouter.ts',
      'types.ts',
      'locales/en.json',
      'extension/README.md',
    ]) {
      expect(extension([path]), path).toBe(false);
    }
  });

  it('wires the decision into PR Validation and keeps the build and zip running', () => {
    const workflow = readFileSync(
      resolve(root, '.github/workflows/pr-validation.yml'),
      'utf-8'
    );
    expect(workflow).toContain('node .github/scripts/needs-job.mjs extension');
    const build = workflow
      .split('- name: Build and zip the extension')[1]
      ?.split('- name:')[0];
    expect(build).toContain('pnpm run build:extension');
    expect(build).not.toMatch(/^\s*if:/m);
  });
});

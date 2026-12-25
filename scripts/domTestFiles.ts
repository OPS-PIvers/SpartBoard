import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const USES_THE_DOM =
  /@vitest-environment|jsdom|@testing-library|renderHook|\bdocument\.|\bwindow\b|\bnavigator\b|DOMParser|localStorage|sessionStorage|FileReader|\bElement\b|HTML\w*Element|createElement|\bFile\(|\bEvent\(|'react'/;

const SKIPPED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.claude',
  '.pnpm-store',
  'functions',
]);

export const usesTheDom = (source: string): boolean =>
  USES_THE_DOM.test(source);

export function domTestFiles(root: string): string[] {
  return globSync('**/*.test.ts', {
    cwd: root,
    exclude: (path) => SKIPPED_DIRS.has(path.split(/[\\/]/).at(-1) ?? ''),
  })
    .filter((path) => usesTheDom(readFileSync(join(root, path), 'utf-8')))
    .map((path) => path.split('\\').join('/'))
    .sort();
}

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';
import {
  affectedTests,
  MAX_SHARDS,
  runtimeSpecifiers,
  shardCount,
} from '@/.github/scripts/affected-tests.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function repo(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'affected-'));
  for (const [path, source] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), source);
  }
  return (...changed: string[]) =>
    affectedTests(changed, dir, Object.keys(files));
}

const picked = repo({
  'types.ts': 'export type A = string;',
  'utils/a.ts': "import type { A } from '@/types';\nexport const a = 1;",
  'utils/b.ts': "export { a } from './a';",
  'utils/a.test.ts': "import { a } from './a';",
  'utils/b.test.ts': "import { b } from './b';",
  'utils/lone.test.ts': "import { x } from 'vitest';",
  'utils/mocks.test.ts': "vi.mock('@/utils/a', () => ({}));",
  'tests/guard.test.ts': "readFileSync('firestore.rules', 'utf-8');",
  'tests/sample.test.ts': 'const code = "import { q } from \'@/gone\'";',
  'tests/setup.ts': "import '@/i18n';",
  'i18n.ts': 'export {};',
  'tests/rules/r.test.ts': "import { a } from '@/utils/a';",
});
const always = ['tests/guard.test.ts', 'tests/sample.test.ts'];

describe('affectedTests', () => {
  it('follows imports, re-exports and mocks back to the tests', () => {
    expect(picked('utils/a.ts')).toEqual([
      'utils/a.test.ts',
      'utils/b.test.ts',
      'utils/mocks.test.ts',
      ...always,
    ]);
    expect(picked('utils/b.ts')).toEqual(['utils/b.test.ts', ...always]);
  });

  it('runs a changed test, and always the ones that read repo files', () => {
    expect(picked('utils/lone.test.ts')).toEqual([
      'utils/lone.test.ts',
      ...always,
    ]);
    expect(picked('firestore.rules')).toEqual(always);
  });

  it('ignores type-only imports, which type-check covers', () => {
    expect(picked('types.ts')).toEqual(always);
  });

  it('runs everything for shared config and anything the setup files load', () => {
    for (const path of [
      'package.json',
      'pnpm-lock.yaml',
      'vite.config.ts',
      'vitest.config.ts',
      '.github/workflows/pr-validation.yml',
      'tests/setup.ts',
      'i18n.ts',
    ])
      expect(picked(path), path).toBeNull();
  });

  it('refuses to guess when app code imports a file that is gone', () => {
    const broken = repo({
      'utils/a.ts': "import './deleted';",
      'utils/a.test.ts': "import './a';",
    });
    expect(() => broken('utils/deleted.ts')).toThrow(/can't resolve/);
  });

  it('runs everything when a script the Vitest config loads changes', () => {
    const configured = repo({
      'vitest.config.ts': "import { dom } from './scripts/dom.ts';",
      'scripts/dom.ts': 'export const dom = [];',
      'utils/a.test.ts': "import { a } from 'vitest';",
    });
    expect(configured('scripts/dom.ts')).toBeNull();
  });

  it('runs everything on the full split rather than hand Vitest an empty list', () => {
    const untested = repo({
      'utils/a.ts': 'export const a = 1;',
      'utils/b.test.ts': "import { b } from 'vitest';",
    });
    expect(untested('utils/a.ts')).toBeNull();
  });

  it('counts vi.importActual as an import and import type as none', () => {
    expect(
      runtimeSpecifiers(
        "import type { A } from './a';\nawait vi.importActual<typeof B>('./b');"
      )
    ).toEqual(['./b']);
  });
});

describe('shardCount', () => {
  it('uses one runner per 280 files, up to the full split', () => {
    expect(shardCount(null)).toBe(MAX_SHARDS);
    expect(shardCount(Array.from({ length: 200 }, String))).toBe(1);
    expect(shardCount(Array.from({ length: 1300 }, String))).toBe(5);
    expect(shardCount(Array.from({ length: 9000 }, String))).toBe(MAX_SHARDS);
  });
});

describe('pr-validation.yml', () => {
  const yaml = readFileSync(
    resolve(root, '.github/workflows/pr-validation.yml'),
    'utf-8'
  );

  it('narrows the tests only for PRs into a dev branch', () => {
    expect(yaml).toContain(
      "AFFECTED_ONLY: ${{ github.event_name == 'pull_request' && startsWith(github.base_ref, 'dev-') }}"
    );
  });

  it('skips the count guard when only the affected tests ran', () => {
    expect(yaml).toMatch(
      /test-counts:[\s\S]*?if: \$\{\{ !cancelled\(\) && needs\.changes\.outputs\.unit_tests == 'all'/
    );
  });
});

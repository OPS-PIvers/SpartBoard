import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import { readFileSync, writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// Fails when a file builds its own role="menu" panel instead of MenuPanel or OverflowMenu (list only shrinks, like tests/copyGuard.test.ts).
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = resolve(
  repoRoot,
  'tests/fixtures/handrolledMenuBaseline.json'
);
const HOMES = new Set([
  'components/common/MenuPanel.tsx',
  'components/common/OverflowMenu.tsx',
]);

const filesWithMenuRole = (): string[] =>
  execFileSync(
    'git',
    [
      'grep',
      '-lP',
      String.raw`(?<!\[)role=("|\{['"])menu\b`,
      '--',
      'components/*.tsx',
      ':!*.test.*',
      ':!components/dev/*',
      ':!components/playground/*',
    ],
    { cwd: repoRoot, encoding: 'utf8' }
  )
    .split('\n')
    .filter((f) => f && !HOMES.has(f))
    .sort();

describe('menu panel guard', () => {
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as string[];
  const found = filesWithMenuRole();

  it('builds no new role="menu" panel by hand', () => {
    const added = found.filter((f) => !baseline.includes(f));
    expect(
      added,
      'A hand-built menu panel. Use MenuPanel and MenuRow from components/common/MenuPanel, or OverflowMenu for a kebab, right-click or labelled trigger.'
    ).toEqual([]);
  });

  it('shrinks the baseline when a file moves onto the shared menu', () => {
    const gone = baseline.filter((f) => !found.includes(f));
    if (gone.length > 0 && process.env.UPDATE_MENU_BASELINE === '1') {
      writeFileSync(
        BASELINE_PATH,
        `${JSON.stringify(
          baseline.filter((f) => found.includes(f)),
          null,
          2
        )}\n`
      );
      return;
    }
    expect(
      gone,
      'These files no longer hand-build a menu. Remove them from tests/fixtures/handrolledMenuBaseline.json (UPDATE_MENU_BASELINE=1 pnpm exec vitest run tests/menuPanel.static.test.ts).'
    ).toEqual([]);
  });
});

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join, relative, resolve, dirname, sep } from 'path';
import { fileURLToPath } from 'url';

// Fails on a new handrolled tab strip outside components/common; use EditorTabs, SegmentedTabs or SegmentedControl.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = join(
  repoRoot,
  'tests/fixtures/tabStripGuardBaseline.json'
);
const SKIP = ['components/common', 'components/dev', 'components/playground'];
const TAB_ROLE = /(?<!\[)role=(?:"tab(?:list)?"|\{[^}]*['"]tab(?:list)?['"])/;
const toRel = (abs: string) => relative(repoRoot, abs).split(sep).join('/');

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const abs = join(dir, name);
    const rel = toRel(abs);
    if (SKIP.some((s) => rel === s || rel.startsWith(`${s}/`))) return [];
    if (statSync(abs).isDirectory()) return files(abs);
    return /\.tsx$/.test(rel) && !/\.(test|spec)\.tsx$/.test(rel) ? [abs] : [];
  });

const counts = (): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const abs of files(join(repoRoot, 'components'))) {
    const n = readFileSync(abs, 'utf8')
      .split('\n')
      .filter((l) => TAB_ROLE.test(l) && !l.includes('allow-tabs:')).length;
    if (n > 0) out[toRel(abs)] = n;
  }
  return out;
};

describe('tab strip guard', () => {
  const current = counts();
  if (process.env.TAB_STRIP_GUARD_WRITE_BASELINE === '1') {
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify(current, Object.keys(current).sort(), 2)}\n`
    );
  }
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Record<
    string,
    number
  >;

  it('adds no new handrolled tab strip (use EditorTabs, SegmentedTabs or SegmentedControl, or allow-tabs: reason on the line)', () => {
    const grown = Object.entries(current)
      .filter(([file, n]) => n > (baseline[file] ?? 0))
      .map(([file]) => file);
    expect(grown).toEqual([]);
  });

  it('has no stale baseline entries (lower or delete them in tests/fixtures/tabStripGuardBaseline.json)', () => {
    const stale = Object.entries(baseline)
      .filter(([file, n]) => (current[file] ?? 0) < n)
      .map(([file]) => file);
    expect(stale).toEqual([]);
  });
});

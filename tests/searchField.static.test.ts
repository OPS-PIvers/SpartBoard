import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const OWN_SEARCH_BOXES = [
  'components/dev/DistrictFoldersDevHarness.tsx',
  'components/plc/search/PlcSearchBox.tsx',
  'components/tours/editor/TourAnchorList.tsx',
  'components/widgets/MusicWidget/PersonalSpotifyDefaultTabBar.tsx',
];

const filesMatching = (pattern: string) =>
  execFileSync(
    'git',
    ['grep', '-lE', pattern, '--', 'components/*.tsx', ':!*.test.*'],
    { cwd: repoRoot, encoding: 'utf8' }
  )
    .split('\n')
    .filter(Boolean);

const SHARED = 'components/common/SearchField.tsx';

describe('search field guard', () => {
  it('builds every search box with the shared SearchField', () => {
    const inputs = new Set(filesMatching(String.raw`<input\b`));
    const own = [
      ...new Set([
        ...filesMatching('type="search"'),
        ...filesMatching(String.raw`<Search\b`).filter((f) => inputs.has(f)),
      ]),
    ]
      .filter((f) => f !== SHARED)
      .sort();
    expect(
      own,
      'A hand-built search box. Use SearchField from components/common/SearchField (icon, clear button and Escape-clears are built in; pass its tour anchor as anchor).'
    ).toEqual([...OWN_SEARCH_BOXES].sort());
  });

  it('keeps one SearchField component', () => {
    expect(filesMatching(String.raw`export const SearchField\b`)).toEqual([
      SHARED,
    ]);
  });
});

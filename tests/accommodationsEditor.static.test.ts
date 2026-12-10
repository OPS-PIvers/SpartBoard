import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// Caseload and Edit Class must show one accommodations editor; see components/classes/AccommodationsPanel.tsx.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f: string) => readFileSync(resolve(repoRoot, f), 'utf8');

const filesRendering = (tag: string): string[] =>
  execFileSync(
    'git',
    [
      'grep',
      '-l',
      `<${tag}\\b`,
      '--',
      '*.tsx',
      ':!*.test.*',
      ':!components/dev/*',
    ],
    { cwd: repoRoot, encoding: 'utf8' }
  )
    .split('\n')
    .filter(Boolean)
    .sort();

describe('accommodations editor guard', () => {
  it('renders the standing rules only through the shared panel, the group editor and the one-section stepper', () => {
    expect(filesRendering('StandingAccommodationRules')).toEqual([
      'components/classes/AccommodationsPanel.tsx',
      'components/classes/RosterGroupsPanel.tsx',
      'components/supportStaff/studentSupports/AccommodationsDialog.tsx',
    ]);
  });

  it('gives Caseload and Edit Class the same AccommodationsPanel', () => {
    for (const f of [
      'components/supportStaff/SharedAccommodationsEditor.tsx',
      'components/classes/RosterAccommodationsByStudent.tsx',
    ])
      expect(read(f), f).toMatch(/<AccommodationsPanel\b/);
  });

  it('keeps the rules free of per-surface look switches', () => {
    const src = read('components/classes/StandingAccommodationRules.tsx');
    const props = src.match(
      /export interface StandingAccommodationRulesProps \{([\s\S]*?)\n\}/
    )?.[1];
    const keys = [...(props ?? '').matchAll(/^\s{2}(\w+)\??:/gm)].map(
      (m) => m[1]
    );
    expect(keys).toEqual([
      'override',
      'onUpdate',
      'readAloudAvailable',
      'speechToTextAvailable',
      'onSharingChange',
      'only',
    ]);
    expect(src).not.toMatch(/<select\b/);
  });
});

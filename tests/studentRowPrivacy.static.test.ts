import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// Students can see monitors and rosters, so no student row may reveal Support staff or modifications.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function sources(...dirs: string[]): string[] {
  return execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...dirs],
    { cwd: repoRoot, encoding: 'utf8' }
  )
    .split('\n')
    .filter((f) => /\.tsx?$/.test(f) && !/\.(test|dev)\.tsx?$/.test(f));
}

const read = (f: string) => readFileSync(resolve(repoRoot, f), 'utf8');

describe('student row privacy', () => {
  it('shows the Support staff chip only on the caseload view', () => {
    const users = sources('components')
      .filter((f) => !f.startsWith('components/dev/'))
      .filter((f) => /<RosterSupportChip\b/.test(read(f)));
    expect(users).toEqual([
      'components/supportStaff/caseload/StudentRunView.tsx',
    ]);
  });

  it('never marks an assignment roster row as modified', () => {
    const hits = sources('components', 'utils', 'hooks').filter((f) =>
      /modifiedNote|studentOverrideModifiedNote/.test(read(f))
    );
    expect(hits).toEqual([]);
  });
});

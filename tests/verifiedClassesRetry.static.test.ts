import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// A class-targeted session write without withVerifiedClassesRetry shows teachers a raw "Missing or insufficient permissions".
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const SESSION_CREATE_FILES = [
  'hooks/useQuizAssignments.ts',
  'hooks/useMiniAppSession.ts',
  'hooks/useVideoActivitySession.ts',
  'hooks/useVideoActivityAssignments.ts',
  'hooks/useGuidedLearningSession.ts',
  'hooks/useFlashcardAssignments.ts',
];

const read = (f: string) => readFileSync(resolve(repoRoot, f), 'utf8');

describe('class-targeted session writes retry a refused class', () => {
  it.each(SESSION_CREATE_FILES)('%s wraps its session write', (f) => {
    expect(read(f)).toMatch(/withVerifiedClassesRetry\(/);
  });

  it('every class edit wraps its batch', () => {
    const files = execFileSync(
      'git',
      [
        'ls-files',
        '--cached',
        '--others',
        '--exclude-standard',
        '--',
        'hooks',
        'components',
        'context',
      ],
      { cwd: repoRoot, encoding: 'utf8' }
    )
      .split('\n')
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .filter((f) => /stageAssignmentClassEdit\(/.test(read(f)));
    expect(files.length).toBeGreaterThan(0);
    const missing = files.filter(
      (f) => !/withVerifiedClassesRetry\(/.test(read(f))
    );
    expect(missing).toEqual([]);
  });
});

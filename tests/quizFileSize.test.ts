import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { QUIZ_FILE_LINE_LIMITS } from './quizFileSize.baseline';

const repoRoot = resolve(__dirname, '..');
const lineCount = (text: string) =>
  text.split('\n').length - (text.endsWith('\n') ? 1 : 0);

describe('Quiz file size ratchet (QUIZ_WIDGET_STRUCTURE.md D18)', () => {
  it.each(Object.entries(QUIZ_FILE_LINE_LIMITS))(
    '%s does not grow past %i lines',
    (file, limit) => {
      const full = join(repoRoot, file);
      expect(
        existsSync(full),
        `${file} moved: point its entry in tests/quizFileSize.baseline.ts at the new path.`
      ).toBe(true);
      const lines = lineCount(readFileSync(full, 'utf8'));
      expect(
        lines,
        `${file} is ${lines} lines, over its limit of ${limit}. Put new code in a hook or component of its own. If it must grow, raise its number in tests/quizFileSize.baseline.ts with a one-line reason above it, and give the reason in the PR description.`
      ).toBeLessThanOrEqual(limit);
    }
  );
});

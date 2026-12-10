import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative, resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// Fails when code turns HTML into plain text by hand instead of with richTextToPlainText.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const FIX =
  'Show or export rich text (a student answer above all) as plain text with richTextToPlainText from utils/richTextPlainText.ts. It decodes every entity, not just &nbsp;, and keeps line breaks and lists. For a quiz answer, use formatQuizAnswerText.';

// Existing hand-rolled converters, each kept for a reason.
const ALLOWED: Record<string, string> = {
  'utils/richTextPlainText.ts': 'the shared helper',
  'utils/writtenAnnotations.ts':
    'htmlToPlainText: annotation offsets must match the DOM walk that renders highlights',
  'utils/writingResponseState.ts':
    'word count, mirrored in functions; never shown',
  'hooks/useQuizSession.ts': 'blank-answer check; never shown',
  'utils/quizSections.ts': 'blank-answer check; never shown',
  'utils/quizReadAloudApi.ts': 'read-aloud speech text, mirrored in functions',
  'utils/googleCalendarService.ts': 'Google Calendar event descriptions',
  'components/widgets/QRWidget/deriveSyncedUrl.ts':
    'URL text from a Text widget',
};

const PATTERN =
  /\/&nbsp;\/|(?:const|function)\s+(?:stripHtml|htmlToText|stripTags|toPlainText|htmlToPlain\w*|decodeHtmlEntities|decodeEntities)\b/;

const DIRS = ['components', 'utils', 'hooks', 'context'];

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });

describe('rich text to plain text goes through one helper', () => {
  it('has no new hand-rolled HTML-to-text converters', () => {
    const offenders = DIRS.flatMap((d) => walk(join(repoRoot, d)))
      .map((f) => relative(repoRoot, f).replace(/\\/g, '/'))
      .filter((f) => !Object.hasOwn(ALLOWED, f))
      .filter((f) => PATTERN.test(readFileSync(join(repoRoot, f), 'utf8')));
    expect(offenders, FIX).toEqual([]);
  });

  it('keeps the allowlist current', () => {
    const stale = Object.keys(ALLOWED).filter(
      (f) => !PATTERN.test(readFileSync(join(repoRoot, f), 'utf8'))
    );
    expect(
      stale,
      'Remove allowlist entries that no longer convert HTML.'
    ).toEqual([]);
  });

  it('formatQuizAnswerText, the source for exports and answer views, uses the helper', () => {
    const src = readFileSync(
      join(repoRoot, 'utils/assignmentExportShared.ts'),
      'utf8'
    );
    expect(src).toMatch(/richTextToPlainText\(raw\)/);
  });
});

import { describe, expect, it } from 'vitest';
import { planChecks } from './checkChanged.mjs';

const names = (
  files: string[],
  opts?: { lint?: boolean; deleted?: string[] }
) => planChecks(files, opts).map((s: { name: string }) => s.name);

describe('planChecks', () => {
  it('runs nothing for no changes', () => {
    expect(names([])).toEqual([]);
  });

  it('only formats a docs change', () => {
    expect(names(['docs/ONBOARDING.md'])).toEqual(['prettier']);
  });

  it('lints, tests and guards an app change without a full type-check', () => {
    expect(names(['components/widgets/Clock/Widget.tsx'])).toEqual([
      'prettier',
      'eslint (app)',
      'unit tests (related)',
      'guard tests',
    ]);
  });

  it('checks generated MCP lists and types when a widget settings schema changes', () => {
    expect(names(['components/widgets/Countdown/settings.schema.ts'])).toEqual(
      expect.arrayContaining(['generated MCP lists', 'type-check (app)'])
    );
  });

  it('type-checks when shared types change', () => {
    expect(names(['types.ts'])).toContain('type-check (app)');
  });

  it('runs the rules, anchors and pin checks for their files', () => {
    const plan = names([
      'firestore.rules',
      'config/tourSurfaces/quiz.ts',
      'package.json',
    ]);
    expect(plan).toEqual(
      expect.arrayContaining(['rules size', 'tour anchors', 'pin tests'])
    );
  });

  it('checks functions and the extension in their own packages', () => {
    expect(
      names(['functions/src/aiRouter.ts', 'extension/src/content.ts'])
    ).toEqual(
      expect.arrayContaining([
        'eslint (functions)',
        'eslint (extension)',
        'guard tests',
        'functions tests (related)',
        'type-check (functions)',
        'type-check (extension)',
      ])
    );
  });

  it('skips lint with --no-lint', () => {
    expect(names(['utils/time.ts'], { lint: false })).not.toContain(
      'eslint (app)'
    );
  });

  it('runs the guards for storage.rules alone', () => {
    expect(names(['storage.rules'])).toEqual(['guard tests']);
  });

  it('type-checks the package of a deleted code file', () => {
    expect(names([], { deleted: ['utils/gone.ts'] })).toEqual([
      'type-check (app)',
    ]);
    expect(names([], { deleted: ['functions/src/gone.ts'] })).toEqual([
      'type-check (functions)',
    ]);
  });
});

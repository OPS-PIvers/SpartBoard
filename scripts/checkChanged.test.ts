import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GENERATORS, planChecks, regenerate } from './checkChanged.mjs';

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
      'generated files',
      'prettier',
      'eslint (app)',
      'unit tests (related)',
      'guard tests',
    ]);
  });

  it('checks types when a widget settings schema changes', () => {
    expect(names(['components/widgets/Countdown/settings.schema.ts'])).toEqual(
      expect.arrayContaining(['generated files', 'type-check (app)'])
    );
  });

  it('checks generated files when a source outside the code changes', () => {
    expect(names(['docs/live-tours/AUTHORING.md'])).toContain(
      'generated files'
    );
    expect(names(['locales/en.json'])).toContain('generated files');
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
      'generated files',
      'type-check (app)',
    ]);
    expect(names([], { deleted: ['functions/src/gone.ts'] })).toEqual([
      'generated files',
      'type-check (functions)',
    ]);
  });
});

describe('regenerate', () => {
  const step = { cmd: ['check'], update: { UPDATE_WIDGET_CATALOGUE: '1' } };
  const fake = (results: boolean[]) => {
    const updates: boolean[] = [];
    const exec = (_cmd: string[], env?: Record<string, string>) => {
      updates.push(!!env?.UPDATE_WIDGET_CATALOGUE);
      return env?.UPDATE_WIDGET_CATALOGUE ? true : (results.shift() ?? false);
    };
    return { updates, exec };
  };

  it('writes nothing when the files are current', () => {
    const { updates, exec } = fake([true]);
    expect(regenerate(step, exec)).toBe(true);
    expect(updates).toEqual([false]);
  });

  it('rewrites again when one generated file feeds another', () => {
    const { updates, exec } = fake([false, false, true]);
    expect(regenerate(step, exec)).toBe(true);
    expect(updates).toEqual([false, true, false, true, false]);
  });

  it('gives up on a failure that rewriting does not fix', () => {
    expect(regenerate(step, fake([]).exec)).toBe(false);
  });
});

describe('GENERATORS', () => {
  const headers = (dir: string) =>
    readdirSync(resolve(process.cwd(), dir), {
      recursive: true,
      encoding: 'utf8',
    })
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) => {
        const head = readFileSync(join(process.cwd(), dir, f), 'utf8').slice(
          0,
          600
        );
        const found =
          /by (tests\/\S+\.test\.ts)\b.*?rerun it with (UPDATE_\w+)=1/.exec(
            head
          );
        return found ? [`${found[1]} ${found[2]}`] : [];
      });

  it('covers every generated file that names its update switch', () => {
    const named = [...headers('functions/src'), ...headers('config')];
    const listed = new Set(GENERATORS.map((g) => g.join(' ')));
    expect(named.length).toBeGreaterThan(10);
    expect(named.filter((n) => !listed.has(n))).toEqual([]);
  });
});

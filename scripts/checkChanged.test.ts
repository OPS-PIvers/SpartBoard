import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  extensionVersionNotice,
  GENERATORS,
  installIsStale,
  planChecks,
  nearestTests,
  regenerate,
  runSteps,
} from './checkChanged.mjs';

const names = (
  files: string[],
  opts?: {
    lint?: boolean;
    quick?: boolean;
    cloud?: boolean;
    deleted?: string[];
  }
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
      'lint (app)',
      'unit tests (related)',
      'guard tests',
    ]);
  });

  it('runs the memory-heavy full lint only in a cloud session, and not in a quick run', () => {
    const files = ['utils/time.ts'];
    expect(names(files, { cloud: true })).toContain('full lint (app)');
    expect(names(files)).not.toContain('full lint (app)');
    expect(names(files, { cloud: true, quick: true })).not.toContain(
      'full lint (app)'
    );
  });

  it('type-checks any app change in a cloud session', () => {
    expect(
      names(['components/widgets/Clock/Widget.tsx'], { cloud: true })
    ).toContain('type-check (app)');
    expect(names(['docs/ONBOARDING.md'], { cloud: true })).toEqual([
      'prettier',
    ]);
  });

  it('names only guard tests that exist', () => {
    const steps = planChecks(['utils/time.ts', 'functions/src/aiRouter.ts']);
    const files = (name: string) =>
      steps
        .filter((s: { name: string }) => s.name === name)
        .flatMap((s: { cmd: string[] }) => s.cmd)
        .filter((arg: string) => arg.endsWith('.test.ts'));
    const root = files('guard tests');
    const functions = files('functions guard tests').map(
      (file: string) => `functions/${file}`
    );
    expect(root.length).toBeGreaterThan(5);
    expect(functions.length).toBeGreaterThan(0);
    expect(
      [...root, ...functions].filter((file: string) => !existsSync(file))
    ).toEqual([]);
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
    expect(names(['tsconfig.json'])).toContain('generated files');
  });

  it('type-checks when shared types change', () => {
    expect(names(['types.ts'])).toContain('type-check (app)');
  });

  it('runs the rules, anchors and pin checks for their files', () => {
    const plan = names([
      'firestore.rules',
      'functions/src/shared/tour/tourSurfaces/quiz.ts',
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
        'functions guard tests',
        'type-check (functions)',
        'type-check (extension)',
      ])
    );
  });

  it('skips lint with --no-lint', () => {
    expect(names(['utils/time.ts'], { lint: false })).not.toContain(
      'lint (app)'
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

describe('nearestTests', () => {
  const importing = [
    { path: 'a.test.ts', distance: 1 },
    { path: 'b.test.ts', distance: 1 },
    { path: 'c.test.ts', distance: 2 },
    { path: 'd.test.ts', distance: 5 },
  ];

  it('stops at the reach and counts what it leaves to CI', () => {
    expect(nearestTests(importing, { distance: 2, files: 10 })).toEqual({
      picked: ['a.test.ts', 'b.test.ts', 'c.test.ts'],
      left: 1,
    });
    expect(nearestTests(importing, { distance: 9, files: 1 })).toEqual({
      picked: ['a.test.ts'],
      left: 3,
    });
  });

  it('replaces the related run, and an empty pick runs none', () => {
    const cmds = (tests: string[] | null) =>
      planChecks(['utils/time.ts'], { tests })
        .filter((s: { name: string }) => s.name.startsWith('unit tests'))
        .map((s: { cmd: string[] }) => s.cmd.slice(2).join(' '));
    expect(cmds(['a.test.ts'])).toEqual(['vitest run a.test.ts']);
    expect(cmds([])).toEqual([]);
    expect(cmds(null)).toEqual(['vitest related --run utils/time.ts']);
  });
});

describe('runSteps', () => {
  it('runs every step, keeps to its lanes and reports failures in step order', async () => {
    let running = 0;
    let most = 0;
    const steps = ['one', 'two', 'three', 'four'].map((name) => ({ name }));
    const failed = await runSteps(
      steps,
      2,
      async ({ name }: { name: string }) => {
        most = Math.max(most, ++running);
        await new Promise((r) => setTimeout(r, name === 'one' ? 20 : 1));
        running--;
        return name !== 'one' && name !== 'three';
      }
    );
    expect(failed).toEqual(['one', 'three']);
    expect(most).toBe(2);
  });
});

describe('extensionVersionNotice', () => {
  const inRepo = (
    version: string,
    run: (notice: (files: string[]) => string | null) => void
  ) => {
    const root = mkdtempSync(join(tmpdir(), 'check-changed-'));
    const write = (file: string, text: string) => {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    };
    try {
      write('extension/manifest.json', JSON.stringify({ version }));
      write(
        'extension/src/content.ts',
        ['a', 'b', 'c', 'd'].map((n) => `import '@/utils/${n}';`).join('\n')
      );
      mkdirSync(join(root, 'extension/scripts'));
      for (const n of ['a', 'b', 'c', 'd', 'appOnly'])
        write(`utils/${n}.ts`, '');
      run((files) => extensionVersionNotice(files, ['1.2.0'], root));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it('warns when a bundled shared file changes with no bump', () => {
    inRepo('1.2.0', (notice) => {
      expect(notice(['utils/a.ts'])).toContain('utils/a.ts');
      expect(
        notice(['utils/a.ts', 'utils/b.ts', 'utils/c.ts', 'utils/d.ts'])
      ).toContain('utils/c.ts and 1 more');
    });
  });

  it('says nothing once the version is raised', () => {
    inRepo('1.2.1', (notice) => {
      expect(notice(['utils/a.ts'])).toBeNull();
    });
  });

  it('says nothing for an app-only file', () => {
    inRepo('1.2.0', (notice) => {
      expect(notice(['utils/appOnly.ts'])).toBeNull();
    });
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
  const fresh = () => false;

  it('writes nothing when the files are current', () => {
    const { updates, exec } = fake([true]);
    expect(regenerate(step, exec, fresh)).toBe(true);
    expect(updates).toEqual([false]);
  });

  it('rewrites again when one generated file feeds another', () => {
    const { updates, exec } = fake([false, false, true]);
    expect(regenerate(step, exec, fresh)).toBe(true);
    expect(updates).toEqual([false, true, false, true, false]);
  });

  it('gives up on a failure that rewriting does not fix', () => {
    expect(regenerate(step, fake([]).exec, fresh)).toBe(false);
  });

  it('rewrites nothing when the install is behind the lockfile', () => {
    const { updates, exec } = fake([false]);
    expect(regenerate(step, exec, () => true)).toBe(false);
    expect(updates).toEqual([false]);
  });
});

describe('installIsStale', () => {
  it('compares the installed lockfile with the committed one', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-changed-'));
    const write = (file: string, text: string) =>
      writeFileSync(join(root, file), text);
    try {
      write('pnpm-lock.yaml', 'vite: 2\n');
      expect(installIsStale(root)).toBe(true);
      mkdirSync(join(root, 'node_modules/.pnpm'), { recursive: true });
      write('node_modules/.pnpm/lock.yaml', 'vite: 1\n');
      expect(installIsStale(root)).toBe(true);
      write('node_modules/.pnpm/lock.yaml', 'vite: 2\n');
      expect(installIsStale(root)).toBe(false);
      write('pnpm-lock.yaml', '---\npnpm: 12\n\n---\nvite: 2\n');
      expect(installIsStale(root)).toBe(false);
      write('pnpm-lock.yaml', '---\npnpm: 12\n\n---\nvite: 3\n');
      expect(installIsStale(root)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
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
    expect(named.length).toBeGreaterThan(5);
    expect(named.filter((n) => !listed.has(n))).toEqual([]);
  });

  it('lists only tests that exist and own a generated file', () => {
    const named = new Set([...headers('functions/src'), ...headers('config')]);
    expect(GENERATORS.filter(([test]) => !existsSync(test))).toEqual([]);
    expect(GENERATORS.filter((g) => !named.has(g.join(' ')))).toEqual([]);
  });
});

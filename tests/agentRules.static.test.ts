import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execFileSync } from 'child_process';
import { FEATURE_DEFAULTS } from '@/config/featureDefaults';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { WIDGET_GRADE_LEVELS } from '@/config/widgetGradeLevels';
import { TOOLS } from '@/config/tools';
import { WIDGET_COMPONENTS } from '@/components/widgets/WidgetRegistry';
import { readFragments, loadChangelog } from '@/scripts/changelogFragments';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const sourceFiles = (glob: string): string[] =>
  execFileSync('git', ['ls-files', glob], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((f) => f && !f.includes('.test.'));
const read = (f: string) => readFileSync(resolve(root, f), 'utf8');

describe('agent rules enforced as code (replaces prose in CLAUDE.md)', () => {
  it('uses pnpm only: no other lockfile and a preinstall guard', () => {
    for (const f of ['package-lock.json', 'yarn.lock', 'bun.lockb']) {
      expect(existsSync(resolve(root, f)), `${f} must not exist`).toBe(false);
    }
    expect(pkg.scripts?.preinstall).toContain('pnpm/');
  });

  it('adds no motion library (ask Paul first)', () => {
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    const banned = ['framer-motion', 'motion', 'react-spring', 'gsap'];
    expect(deps.filter((d) => banned.includes(d))).toEqual([]);
  });

  it('has no @ts-ignore or @ts-nocheck outside generated files', () => {
    let hits: string;
    try {
      hits = execFileSync(
        'git',
        [
          'grep',
          '-lE',
          '@ts-(ignore|nocheck)',
          '--',
          '*.ts',
          '*.tsx',
          ':!*.gen.ts',
        ],
        { cwd: root, encoding: 'utf8' }
      );
    } catch (err) {
      if ((err as { status?: number }).status !== 1) throw err;
      hits = '';
    }
    const files = hits
      .split('\n')
      .filter(Boolean)
      .filter((f) => !f.startsWith('tests/'));
    expect(files).toEqual([]);
  });

  it('registers every widget type in tools, grade levels and the component registry', () => {
    const notInDock = new Set([
      'classes',
      'sticker',
      'catalyst-instruction',
      'catalyst-visual',
      'mathTool',
      'onboarding',
      'custom-widget',
      'blooms-detail',
      'ai-responsible-use-card',
    ]);
    const types = Object.keys(WIDGET_DEFAULTS).filter((t) => !notInDock.has(t));
    const tools = new Set(TOOLS.map((t) => t.type as string));
    const missing = (name: string, have: Set<string>) =>
      types.filter((t) => !have.has(t)).map((t) => `${t} missing from ${name}`);
    expect([
      ...missing('config/tools.ts', tools),
      ...missing(
        'config/widgetGradeLevels.ts',
        new Set(Object.keys(WIDGET_GRADE_LEVELS))
      ),
      ...missing(
        'components/widgets/WidgetRegistry.ts',
        new Set(Object.keys(WIDGET_COMPONENTS))
      ),
    ]).toEqual([]);
  });

  it('keeps feature flag ids and internals out of release notes', () => {
    const flagIds = Object.keys(FEATURE_DEFAULTS).filter((id) =>
      id.includes('-')
    );
    const text = (v: unknown): string[] =>
      typeof v === 'string'
        ? [v]
        : Array.isArray(v)
          ? v.flatMap(text)
          : v && typeof v === 'object'
            ? Object.values(v).flatMap(text)
            : [];
    const strings = [
      ...readFragments(root).flatMap((f) => text(f.data)),
      ...text(loadChangelog(root).entries.slice(0, 20)),
    ];
    const bad = strings.filter(
      (s) =>
        /firestore|feature flag|admin_settings|\bpreview flag\b/i.test(s) ||
        flagIds.some((id) =>
          new RegExp(
            `(["'\`])${id}\\1|\\b${id}\\s+flag|\\bflag\\s+${id}\\b`,
            'i'
          ).test(s)
        )
    );
    expect(bad).toEqual([]);
  });

  it('creates no AudioContext outside the shared audio modules', () => {
    const allowed = new Set([
      'utils/timeToolAudio.ts',
      'utils/quizAudio.ts',
      'components/dev/widgetGrader/stubs/media.ts',
      'components/widgets/SoundWidget/Widget.tsx',
    ]);
    const hits = ['components/*.ts*', 'utils/*.ts*', 'hooks/*.ts*']
      .flatMap(sourceFiles)
      .filter((f) =>
        /new\s*\(?\s*(window\.)?(AudioContext|webkitAudioContext|AudioContextClass)\b/.test(
          read(f)
        )
      )
      .filter((f) => !allowed.has(f));
    expect(hits).toEqual([]);
  });

  it('gives hover-revealed controls a touch fallback (baseline only shrinks)', () => {
    const reveal =
      /opacity-0[^"'`]*group-hover:opacity-100|group-hover:opacity-100[^"'`]*opacity-0/;
    const missing = sourceFiles('components/*.tsx')
      .filter(
        (f) => reveal.test(read(f)) && !read(f).includes('touch:opacity-100')
      )
      .sort();
    const baseline = JSON.parse(
      read('tests/fixtures/touchHoverBaseline.json')
    ) as string[];
    expect(
      missing.filter((f) => !baseline.includes(f)),
      'Add touch:opacity-100 to the hover-revealed control; the baseline only shrinks'
    ).toEqual([]);
  });
});

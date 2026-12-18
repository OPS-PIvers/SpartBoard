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
import { readFragments, loadChangelog } from '../scripts/changelogFragments';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

describe('agent rules enforced as code (replaces prose in CLAUDE.md)', () => {
  it('uses pnpm only: no other lockfile and a preinstall guard', () => {
    for (const f of ['package-lock.json', 'yarn.lock', 'bun.lockb']) {
      expect(existsSync(resolve(root, f)), `${f} must not exist`).toBe(false);
    }
    expect(pkg.scripts?.preinstall).toContain('requirePnpm');
  });

  it('adds no motion library (ask Paul first)', () => {
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    const banned = ['framer-motion', 'motion', 'react-spring', 'gsap'];
    expect(deps.filter((d) => banned.includes(d))).toEqual([]);
  });

  it('has no @ts-ignore or @ts-nocheck outside generated files', () => {
    let hits = '';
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
    } catch {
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
        flagIds.some((id) => s.includes(id))
    );
    expect(bad).toEqual([]);
  });
});

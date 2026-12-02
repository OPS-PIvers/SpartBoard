import { describe, it, expect } from 'vitest';
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import {
  FEATURE_DEFAULTS,
  previewOptInWidgets,
} from '@/config/featureDefaults';
import type { GlobalFeature } from '@/types';

// Fails when a preview gates code in a widget folder but that widget's Settings tab can't offer its opt-in switch; shared assign steppers and hooks are mapped by hand.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const FIX =
  "Add the widget to this preview's `previewWidgets` in config/featureDefaults.ts so teachers can opt in from that widget's Settings tab.";

// Widget folder -> the widget types the registry loads from it.
const folderTypes = (): Map<string, string[]> => {
  const src = readFileSync(
    resolve(repoRoot, 'components/widgets/WidgetRegistry.ts'),
    'utf8'
  );
  const block = src.slice(
    src.indexOf('export const WIDGET_COMPONENTS'),
    src.indexOf('\n};', src.indexOf('export const WIDGET_COMPONENTS'))
  );
  const map = new Map<string, string[]>();
  const entry =
    /\n {2}'?([\w-]+)'?: lazy(?:Named)?\(\s*\(\) =>\s*import\('(?:\.|@\/components\/widgets)\/([^/']+)/g;
  for (const m of block.matchAll(entry)) {
    map.set(m[2], [...(map.get(m[2]) ?? []), m[1]]);
  }
  return map;
};

const gitGrep = (args: string[]): string => {
  try {
    return execFileSync('git', ['grep', ...args], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
  } catch (e) {
    // Exit status 1 means no match; anything else is a broken scan.
    if ((e as { status?: number }).status === 1) return '';
    throw e;
  }
};

// Constant name -> feature id, such as `const PEER_FEATURE = 'writing-peer-review'`.
const constants = new Map<string, string>(
  gitGrep([
    '-hoE',
    "const [A-Z][A-Z0-9_]*(: GlobalFeature)? = '[a-z0-9-]+'",
    '--',
    '*.ts',
    '*.tsx',
  ])
    .split('\n')
    .map((l) => /const ([A-Z][A-Z0-9_]*)[^=]*= '([a-z0-9-]+)'/.exec(l))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => [m[1], m[2]])
);

// Feature id -> widget folders whose non-test code gates on it, by literal or constant, optional call included.
const gates = new Map<string, Set<string>>();
for (const line of gitGrep([
  '-oE',
  'canAccessFeature(\\?\\.)?\\(\\s*(\'[a-z0-9-]+\'|"[a-z0-9-]+"|[A-Z][A-Z0-9_]*)',
  '--',
  'components/widgets',
]).split('\n')) {
  const m = /^([^:]+):.*\(\s*['"]?([\w-]+)['"]?$/.exec(line);
  if (!m || /\.test\.tsx?$/.test(m[1])) continue;
  const id = constants.get(m[2]) ?? m[2];
  const folder = m[1].split('/')[2];
  gates.set(id, (gates.get(id) ?? new Set()).add(folder));
}
const gatedFolders = (id: string): string[] => [...(gates.get(id) ?? [])];

const previews = (Object.keys(FEATURE_DEFAULTS) as GlobalFeature[]).filter(
  (id) => FEATURE_DEFAULTS[id].stage === 'preview'
);

describe('preview opt-in widgets', () => {
  it('reads widget folders from the registry', () => {
    const map = folderTypes();
    expect(map.get('QuizWidget')).toContain('quiz');
    expect(map.get('VideoActivityWidget')).toContain('video-activity');
  });

  it('finds known gates', () => {
    expect(gatedFolders('assigned-tab')).toContain('QuizWidget');
    expect(gatedFolders('writing-peer-review')).toContain('Writing');
    expect(gatedFolders('quiz-live-view')).toContain('Writing');
  });

  it('offers every preview in each widget whose code it gates', () => {
    const map = folderTypes();
    const missing: string[] = [];
    for (const id of previews) {
      const offered = previewOptInWidgets(id);
      for (const folder of gatedFolders(id)) {
        const types = map.get(folder);
        if (!types) continue;
        if (!types.some((t) => offered.includes(t as never))) {
          missing.push(`${id} is gated in ${folder} (${types.join('/')})`);
        }
      }
    }
    expect(missing, `${missing.join('\n')}\n${FIX}`).toEqual([]);
  });

  it('shows the Assigned tab preview in each assignment widget', () => {
    expect(previewOptInWidgets('assigned-tab')).toEqual(
      expect.arrayContaining([
        'quiz',
        'video-activity',
        'guided-learning',
        'miniApp',
        'flashcards',
        'writing',
      ])
    );
  });
});

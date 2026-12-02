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

// Fails when a preview gates code inside a widget folder but that widget's Settings tab can't offer its opt-in switch.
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

// Widget folders whose non-test code calls canAccessFeature('<id>').
const gatedFolders = (id: string): string[] => {
  let out = '';
  try {
    out = execFileSync(
      'git',
      [
        'grep',
        '-lE',
        `canAccessFeature\\(\\s*'${id}'`,
        '--',
        'components/widgets',
      ],
      { cwd: repoRoot, encoding: 'utf8' }
    );
  } catch {
    return [];
  }
  return [
    ...new Set(
      out
        .split('\n')
        .filter((p) => p && !/\.test\.tsx?$/.test(p))
        .map((p) => p.split('/')[2])
    ),
  ];
};

const previews = (Object.keys(FEATURE_DEFAULTS) as GlobalFeature[]).filter(
  (id) => FEATURE_DEFAULTS[id].stage === 'preview'
);

describe('preview opt-in widgets', () => {
  it('reads widget folders from the registry', () => {
    const map = folderTypes();
    expect(map.get('QuizWidget')).toContain('quiz');
    expect(map.get('VideoActivityWidget')).toContain('video-activity');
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

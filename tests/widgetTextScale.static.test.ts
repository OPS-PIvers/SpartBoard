import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

// Window text size reaches widget text through --widget-text-scale (set in DraggableWindow).
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(join(repoRoot, file), 'utf8');

const listFiles = (dir: string): string[] =>
  readdirSync(join(repoRoot, dir)).flatMap((name) => {
    const child = join(dir, name);
    if (statSync(join(repoRoot, child)).isDirectory()) return listFiles(child);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [child] : [];
  });

// Lunch Count's redesign applies the same scale through its own --lc-base.
const OWN_SCALE = /--lc-base/;

describe('window text size', () => {
  it('sets the scale on the widget content and the Tailwind text sizes', () => {
    const win = read('components/common/DraggableWindow.tsx');
    expect(win).toMatch(/'--widget-text-scale': resolveBaseTextScale\(/);
    expect(win).toMatch(/className="widget-text-scope /);
    const css = read('index.css');
    const scope = /\.widget-text-scope\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    for (const size of ['xs', 'sm', 'base', 'lg', 'xl', '2xl']) {
      expect(scope).toContain(`--text-${size}: calc(`);
    }
  });

  it('scales every container-sized font literal in widgets', () => {
    const offenders: string[] = [];
    for (const file of listFiles('components/widgets')) {
      const lines = read(file).split('\n');
      lines.forEach((line, i) => {
        const m = /fontSize:\s*(['"`])([^'"`]*cq[^'"`]*)\1/.exec(line);
        if (!m) return;
        if (m[2].includes('--widget-text-scale') || OWN_SCALE.test(m[2]))
          return;
        offenders.push(`${file}:${i + 1}: ${m[2]}`);
      });
    }
    expect(
      offenders,
      'Multiply the size by var(--widget-text-scale, 1) so Window text size applies'
    ).toEqual([]);
  });
});

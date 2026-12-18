import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, expect } from 'vitest';

const CSS_PATH = resolve(__dirname, '../index.css');

function extractReducedMotionBlocks(css: string): string {
  const blocks: string[] = [];
  const prefix = '@media (prefers-reduced-motion: reduce)';
  let searchFrom = 0;
  while (true) {
    const startIdx = css.indexOf(prefix, searchFrom);
    if (startIdx === -1) break;
    const braceStart = css.indexOf('{', startIdx);
    if (braceStart === -1) break;
    let depth = 1;
    let i = braceStart + 1;
    while (i < css.length && depth > 0) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') depth--;
      i++;
    }
    blocks.push(css.slice(braceStart + 1, i - 1));
    searchFrom = i;
  }
  return blocks.join('\n');
}

describe('index.css — reduced-motion safety', () => {
  const css = readFileSync(CSS_PATH, 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
  const reducedMotionCSS = extractReducedMotionBlocks(css);

  it('does NOT suppress .animate-spin inside prefers-reduced-motion blocks', () => {
    const spinSelectorRegex = /(?:^|[,{\n\s])\.animate-spin(?:[,\s}]|$)/m;
    expect(reducedMotionCSS).not.toMatch(spinSelectorRegex);
  });

  it('DOES suppress .animate-spin-slow inside prefers-reduced-motion blocks', () => {
    expect(reducedMotionCSS).toContain('.animate-spin-slow');
  });

  it('DOES suppress .animate-dice-jitter inside prefers-reduced-motion blocks', () => {
    expect(reducedMotionCSS).toContain('.animate-dice-jitter');
  });
});

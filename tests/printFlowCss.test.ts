import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';

const css = readFileSync('index.css', 'utf-8');
const selector =
  /(html:not\(\.steps-printing\)\s+body:has\(\[data-print-flow\]\)[^{]*)\{\s*display: none !important;/
    .exec(css)?.[1]
    .replace(/\s+/g, ' ')
    .trim() ?? '#no-print-rule';

const hidden = () =>
  [...document.querySelectorAll('[id]')]
    .filter((el) => el.matches(selector))
    .map((el) => el.id);

describe('printing a data-print-flow page', () => {
  beforeEach(() => {
    document.documentElement.className = '';
    document.body.innerHTML = `
      <div id="root">
        <div id="app">
          <div id="board"></div>
          <div id="page" data-print-flow><p id="score"></p></div>
          <div id="drive-card"></div>
        </div>
      </div>
      <div id="toolbar" data-steps-print></div>`;
  });

  it('hides everything beside the page and keeps the page', () => {
    expect(hidden()).toEqual(['board', 'drive-card', 'toolbar']);
  });

  it('leaves the steps print view alone', () => {
    document.documentElement.className = 'steps-printing';
    expect(hidden()).toEqual([]);
  });
});

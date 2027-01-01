import { describe, expect, it } from 'vitest';
import {
  checkMiniAppSource,
  miniAppSubmitCheck,
} from './shared/miniAppGrading';
import { MINI_APP_PREVIEW_SCRIPT, stripMiniAppPreview } from './miniAppPreview';

const OLD_PREVIEW_TAG =
  /<script\b[^>]*\bdata-spart-preview\b[^>]*>[\s\S]*?<\/script>\s*/gi;
const OLD_SUBMIT = /\bsubmit\s*['"]?\s*\]?\s*\(|\{[^}]*\bsubmit\b[^}]*\}\s*=/;
const oldLeaks = (html: string, value: string) =>
  new RegExp(
    `(correct|answer|solution)\\w*['"]?\\s*[:=]\\s*\\[?\\s*['"]${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]`,
    'i'
  ).test(html);

const PREVIEW_PIECES = [
  '<script',
  '<SCRIPT ',
  '<scripts',
  ' data-spart-preview',
  ' DATA-SPART-PREVIEW',
  ' data-spart-previews',
  '>',
  '</script>',
  '</SCRIPT>',
  ' ',
  '\n',
  'x',
];
const SUBMIT_PIECES = [
  '{',
  '}',
  '=',
  ' ',
  'submit',
  'Submit',
  '(',
  '"',
  ']',
  'x',
  '\n',
  'submits',
];
const ANSWER_PIECES = [
  'answer',
  'CorrectAnswer',
  'solution_',
  'x',
  '=',
  ':',
  ' ',
  '"',
  "'",
  '[',
  'paris',
  'PARIS',
  'ſx',
  'ÿY',
  'a b',
];

const randomSource = (pieces: string[], seed: number) => {
  let state = seed;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  const length = next() % 14;
  return Array.from({ length }, () => pieces[next() % pieces.length]).join('');
};

const timed = (fn: () => unknown) => {
  const start = performance.now();
  fn();
  return performance.now() - start;
};

describe('mini-app source scanning', () => {
  it('strips the preview script exactly as the old pattern did', () => {
    let stripped = 0;
    for (let seed = 1; seed < 20000; seed++) {
      const html = randomSource(PREVIEW_PIECES, seed);
      const expected = html.split(OLD_PREVIEW_TAG).join('');
      if (expected !== html) stripped += 1;
      expect(stripMiniAppPreview(html)).toBe(expected);
    }
    expect(stripped).toBeGreaterThan(20);
    const app = `<p>hi</p>${MINI_APP_PREVIEW_SCRIPT}\n<p>bye</p>`;
    expect(stripMiniAppPreview(app)).toBe('<p>hi</p><p>bye</p>');
  });

  it('finds submit calls exactly as the old pattern did', () => {
    let found = 0;
    for (let seed = 1; seed < 20000; seed++) {
      const html = `SpartBoard ${randomSource(SUBMIT_PIECES, seed)}`;
      const expected = OLD_SUBMIT.test(html);
      if (expected) found += 1;
      expect(miniAppSubmitCheck(html).submits).toBe(expected);
    }
    expect(found).toBeGreaterThan(20);
  });

  it('flags answers in the code exactly as the old pattern did', () => {
    const values = ['paris', 'PARIS', 'ſx', 'ÿy', 'a b', '"x', "x'x"];
    let leaks = 0;
    for (let seed = 1; seed < 20000; seed++) {
      const html = randomSource(ANSWER_PIECES, seed);
      for (const value of values) {
        const problems = checkMiniAppSource(
          html,
          { questions: [{ id: 'q', type: 'short' }] },
          { questions: { q: { accepted: [value] } } }
        );
        const expected = oldLeaks(html, value);
        if (expected) leaks += 1;
        expect(
          problems.includes('The app shows the answer to q in its code.')
        ).toBe(expected);
      }
    }
    expect(leaks).toBeGreaterThan(20);
  });

  it('scans worst-case sources at the size cap quickly', () => {
    const size = 900_000;
    const fill = (unit: string) => unit.repeat(Math.ceil(size / unit.length));
    const sources = [
      fill('<script data-spart-preview>'),
      fill('<script '),
      fill('{'),
      fill('{ submit'),
      fill('submit '),
      fill('answer'),
      fill('answer= '),
      fill(' '),
      `answer=${' '.repeat(size)}`,
      fill('answer:"aaaa'),
      fill(`answer:"${'a'.repeat(450)}`),
      fill('answer:"'),
    ];
    const key = {
      questions: Object.fromEntries(
        Array.from({ length: 200 }, (_, i) => [
          `q${i}`,
          {
            accepted: Array.from({ length: 100 }, (__, j) =>
              j === 0 ? 'answer:"'.repeat(62) : `${'a'.repeat(450)}${i}-${j}`
            ),
          },
        ])
      ),
    };
    for (const html of sources) {
      const ms = timed(() => {
        stripMiniAppPreview(html);
        miniAppSubmitCheck(html);
        checkMiniAppSource(html, { questions: [] }, key);
      });
      expect(ms).toBeLessThan(10_000);
    }
  }, 60_000);
});

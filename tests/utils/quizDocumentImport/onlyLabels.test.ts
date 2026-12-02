import { describe, expect, it } from 'vitest';
import { onlyLabels } from '@/utils/quizDocumentImport/parseQuestions';

const OLD = /^(?:[\p{L}’' ]{1,20}:\s*)+$/u;

describe('onlyLabels', () => {
  it('matches the old label-only regex on short inputs', () => {
    const alphabet = ['a', 'B', ' ', ':', '\n', '\t', '1', "'", '’', '.'];
    let seed = 7;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let n = 0; n < 5000; n++) {
      const len = 1 + Math.floor(rand() * 14);
      let s = '';
      for (let i = 0; i < len; i++)
        s += alphabet[Math.floor(rand() * alphabet.length)];
      expect(onlyLabels(s), JSON.stringify(s)).toBe(OLD.test(s));
    }
    expect(onlyLabels('Terms: Definitions:')).toBe(true);
    expect(onlyLabels('Match each term with its definition.')).toBe(false);
    expect(onlyLabels(`${'a'.repeat(21)}:`)).toBe(false);
  });

  it('stays fast on a crafted directions line', () => {
    const crafted = `${'ab: '.repeat(60)}1`;
    const start = performance.now();
    expect(onlyLabels(crafted)).toBe(false);
    expect(performance.now() - start).toBeLessThan(50);
  });
});

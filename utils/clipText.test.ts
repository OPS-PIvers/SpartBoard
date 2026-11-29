import { afterEach, describe, expect, it, vi } from 'vitest';
import { clipText } from './clipText';

const FLAG = '🇺🇸';
const FAMILY = '👨‍👩‍👧';

describe('clipText', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns short text unchanged', () => {
    expect(clipText('abc', 5)).toBe('abc');
  });

  it('keeps a surrogate pair whole at the cap', () => {
    expect(clipText('ab😀cd', 3)).toBe('ab');
  });

  it('never splits a flag at the cap', () => {
    expect(clipText('ab' + FLAG + 'cd', 3)).toBe('ab');
    expect(clipText('ab' + FLAG + 'cd', 6)).toBe('ab' + FLAG);
  });

  it('never splits a ZWJ family at the cap', () => {
    expect(clipText('ab' + FAMILY + 'cd', 8)).toBe('ab');
    expect(clipText('ab' + FAMILY + 'cd', 2 + FAMILY.length)).toBe(
      'ab' + FAMILY
    );
  });

  it('keeps flags and ZWJ emoji whole without Intl.Segmenter', () => {
    vi.stubGlobal(
      'Intl',
      Object.create(Intl, { Segmenter: { value: undefined } })
    );
    expect(clipText('ab' + FLAG + 'cd', 3)).toBe('ab');
    expect(clipText('ab' + FAMILY + 'cd', 8)).toBe('ab');
    expect(clipText('ab' + FAMILY + 'cd', 2 + FAMILY.length)).toBe(
      'ab' + FAMILY
    );
  });

  it('clips megabyte input quickly, with and without Intl.Segmenter', () => {
    const big = 'ab😀 '.repeat(250_000);
    const timed = () => {
      const start = performance.now();
      const out = clipText(big, 30_000);
      expect(performance.now() - start).toBeLessThan(500);
      expect(out.length).toBeLessThanOrEqual(30_000);
      expect(big.startsWith(out)).toBe(true);
    };
    timed();
    vi.stubGlobal(
      'Intl',
      Object.create(Intl, { Segmenter: { value: undefined } })
    );
    timed();
  });
});

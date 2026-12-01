import { describe, expect, it } from 'vitest';
import { groupChipFit, twoLineWidth } from './groupChipFit';

const groupChipFontPx = (input: Parameters<typeof groupChipFit>[0]) =>
  groupChipFit(input).fontPx;

const measure = (text: string) => text.length * 0.6;

describe('twoLineWidth', () => {
  it('splits at the space that balances the two lines', () => {
    expect(twoLineWidth('George Washington', measure)).toBeCloseTo(10 * 0.6);
  });

  it('keeps a single word whole', () => {
    expect(twoLineWidth('Supercalifragilistic', measure)).toBeCloseTo(12);
  });
});

describe('groupChipFontPx', () => {
  const base = { cardW: 200, cardH: 240, rowCount: 2, measure };

  it('fits the longest name on two lines inside the chip', () => {
    const names = ['Johnny Bravo', 'Spongebob Squarepants', 'Al'];
    const font = groupChipFontPx({ ...base, names });
    const longest = Math.max(...names.map((n) => twoLineWidth(n, measure)));
    // Chip chrome is 3.8em with the spacer; the name plus chrome must fit the card body.
    expect(font * (longest + 3.8)).toBeLessThanOrEqual(200);
  });

  it('gives short names a bigger size than long ones', () => {
    const short = groupChipFontPx({ ...base, names: ['Al', 'Bo'] });
    const long = groupChipFontPx({
      ...base,
      names: ['Al', 'Bartholomew Featherstonehaugh'],
    });
    expect(short).toBeGreaterThan(long);
  });

  it('raises the cap with the window text size', () => {
    const big = { ...base, cardW: 900, cardH: 900, names: ['Al'] };
    expect(groupChipFontPx({ ...big, textScale: 1 })).toBe(36);
    expect(groupChipFontPx({ ...big, textScale: 1.5 })).toBe(54);
  });

  it('leaves room for a header grown by the window text size', () => {
    const tall = { ...base, rowCount: 6, names: ['Al'] };
    expect(groupChipFontPx({ ...tall, textScale: 1.5 })).toBeLessThan(
      groupChipFontPx({ ...tall, textScale: 1 })
    );
  });

  it('drops the centering spacer in small cards to keep names larger', () => {
    const fit = groupChipFit({
      cardW: 110,
      cardH: 120,
      rowCount: 2,
      measure,
      names: ['Spongebob Squarepants'],
    });
    expect(fit.spacer).toBe(false);
  });
});

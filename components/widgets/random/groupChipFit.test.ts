import { describe, expect, it } from 'vitest';
import {
  groupChipFit,
  pickGroupLayout,
  pickShuffleLayout,
  twoLineWidth,
} from './groupChipFit';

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

describe('pickGroupLayout', () => {
  const names = [
    'Abe L.',
    'Zachariah Z.',
    'Spongebob S.',
    'George Washington',
    'Joel Eriksson-Ek',
    'Al',
  ];
  const fontAt = (width: number, height: number, textScale = 1) =>
    pickGroupLayout({
      groupCount: 12,
      width,
      height,
      rowCount: 2,
      names,
      measure,
      textScale,
    }).fontPx;

  it.each([1, 1.5])(
    'never shrinks names as the widget grows (text scale %s)',
    (scale) => {
      for (let h = 200; h <= 900; h += 50) {
        let prev = 0;
        for (let w = 200; w <= 1600; w += 2) {
          const font = fontAt(w, h, scale);
          expect(font).toBeGreaterThanOrEqual(prev * 0.995);
          prev = font;
        }
      }
      for (let w = 200; w <= 1600; w += 100) {
        let prev = 0;
        for (let h = 200; h <= 900; h += 2) {
          const font = fontAt(w, h, scale);
          expect(font).toBeGreaterThanOrEqual(prev * 0.995);
          prev = font;
        }
      }
    }
  );

  it('does not jump when the centering spacer drops', () => {
    for (let w = 300; w <= 900; w += 1) {
      const a = fontAt(w, 420);
      const b = fontAt(w + 1, 420);
      expect(Math.abs(b - a)).toBeLessThan(1);
    }
  });
});

describe('pickShuffleLayout', () => {
  const roster = [
    'Spongebob Squarepants',
    'Scooby Doo',
    'Theo Roosevelt',
    'Peter Pan',
    'Jimeny Cricket',
    'Connor McDavid',
    'Jesper Wallstedt',
    'Filip Gustafsson',
    'Manny Thedog',
    'Zachariah Zenyth',
    'Justin Jefferson',
    'Peter Parker',
    'Joel Eriksson-Ek',
    'Patrick Star',
    'Danila Yurov',
    'Clark Kent',
    'Jakov Trenin',
    'George Washington',
    'Sample Student',
    'Abe Lincoln',
    'Samual Johnson',
    'Kirk Cousins',
    'Johnny Bravo',
    'Matthew Boldy',
  ];
  const at = (width: number, height: number, names = roster, textScale = 1) =>
    pickShuffleLayout({
      count: names.length,
      width,
      height,
      names,
      measure,
      textScale,
    });

  it('gives a wide widget of 24 names much bigger text than before', () => {
    // The old fit gave these names about 10px at this size.
    expect(at(1690, 360).fontPx).toBeGreaterThan(18);
  });

  it('fits every name inside its cell', () => {
    const layout = at(1690, 360);
    const cellW =
      (1690 - layout.columnGap * (layout.cols - 1)) / layout.cols - 2;
    const longest = Math.max(...roster.map((n) => twoLineWidth(n, measure)));
    expect(layout.fontPx * (longest + 3.8)).toBeLessThanOrEqual(cellW);
    expect(layout.cols * layout.rows).toBeGreaterThanOrEqual(roster.length);
  });

  it('never shrinks names as the widget grows', () => {
    let last = 0;
    for (let w = 200; w <= 2000; w += 40) {
      const font = at(w, w * 0.4).fontPx;
      expect(font).toBeGreaterThanOrEqual(last - 1e-6);
      last = font;
    }
  });

  it('stops growing at the cap, which the window text size raises', () => {
    const few = ['Al', 'Bo', 'Cy'];
    expect(at(1600, 1000, few).fontPx).toBe(36);
    expect(at(1600, 1000, few, 1.5).fontPx).toBe(54);
  });

  it('keeps gaps out of the row gap in lines style', () => {
    const layout = pickShuffleLayout({
      count: 3,
      width: 400,
      height: 300,
      names: ['Al', 'Bo', 'Cy'],
      measure,
      lines: true,
    });
    expect(layout.rowGap).toBe(0);
  });
});

describe('pickShuffleLayout at the smallest size', () => {
  it('keeps every name whole in a small widget, even at the floor', () => {
    const names = [
      'Spongebob Squarepants',
      'George Washington',
      'Joel Eriksson-Ek',
      ...Array.from({ length: 21 }, (_, i) => `Student ${i + 1}`),
    ];
    const layout = pickShuffleLayout({
      count: names.length,
      width: 440,
      height: 245,
      names,
      measure,
    });
    const cellW =
      (440 - layout.columnGap * (layout.cols - 1)) / layout.cols - 2;
    const cellH = (245 - layout.rowGap * (layout.rows - 1)) / layout.rows - 2;
    const one = Math.max(...names.map(measure));
    const two = Math.max(...names.map((n) => twoLineWidth(n, measure)));
    const chrome = 3.8 + 0.7 * 2 * 0.62 + 0.3;
    const oneLine =
      layout.fontPx * (one + chrome) <= cellW && layout.fontPx * 1.15 <= cellH;
    const twoLines =
      layout.fontPx * (two + chrome) <= cellW && layout.fontPx * 2.3 <= cellH;
    expect(oneLine || twoLines).toBe(true);
  });
});

describe('pickShuffleLayout columns', () => {
  it('never leaves a whole column blank', () => {
    for (const n of [7, 21, 27, 33]) {
      const names = Array.from({ length: n }, (_, i) => `Kid${i}`);
      for (const [w, h] of [
        [1900, 150],
        [1200, 400],
        [600, 600],
      ]) {
        const l = pickShuffleLayout({
          count: n,
          width: w,
          height: h,
          names,
          measure,
        });
        expect(Math.ceil(n / l.rows)).toBe(l.cols);
      }
    }
  });
});

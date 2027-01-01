import { describe, expect, it } from 'vitest';
import { countsText, parseTourCounts, sumTourCounts } from './useTourCounts';

describe('tour counts', () => {
  it('reads a missing or malformed doc as zeros', () => {
    expect(parseTourCounts(undefined)).toEqual({
      plays: 0,
      finished: 0,
      linkViews: 0,
    });
    expect(
      parseTourCounts({ plays: '3', finished: -1, linkViews: 2.5 })
    ).toEqual({ plays: 0, finished: 0, linkViews: 2 });
  });

  const nb = (t: string) =>
    t
      .split(' · ')
      .map((part) => part.replace(/ /g, '\u00a0'))
      .join(' · ');
  it('shows link views only once the link is on or was viewed', () => {
    const c = { plays: 1, finished: 0, linkViews: 0 };
    expect(countsText(c, false)).toBe(nb('1 view · 0 finished'));
    expect(countsText(c, true)).toBe(
      nb('1 view · 0 finished · 0 link-only views')
    );
    expect(countsText({ ...c, linkViews: 1 }, false)).toBe(
      nb('1 view · 0 finished · 1 link-only view')
    );
  });
});

describe('sumTourCounts', () => {
  it('shows an old count unchanged and adds newer docs to it', () => {
    const old = { plays: 12, finished: 4, linkViews: 3 };
    expect(sumTourCounts([])).toEqual({ plays: 0, finished: 0, linkViews: 0 });
    expect(sumTourCounts([old])).toEqual(old);
    expect(sumTourCounts([old, { plays: 2 }, { linkViews: 1 }])).toEqual({
      plays: 14,
      finished: 4,
      linkViews: 4,
    });
  });
});

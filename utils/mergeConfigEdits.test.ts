import { describe, expect, it } from 'vitest';
import { mergeConfigEdits } from './mergeConfigEdits';

describe('mergeConfigEdits', () => {
  it('writes only the keys that were edited and keeps the rest as stored', () => {
    expect(
      mergeConfigEdits(
        { a: 'new elsewhere', b: 1, c: 3, d: 4 },
        { a: 'old', b: 1, c: 3 },
        { a: 'old', b: 2 }
      )
    ).toEqual({ a: 'new elsewhere', b: 2, d: 4 });
  });

  it('uses the edited config when nothing is stored yet', () => {
    expect(mergeConfigEdits(undefined, undefined, { a: 1 })).toEqual({ a: 1 });
    expect(mergeConfigEdits(undefined, undefined, undefined)).toBeUndefined();
  });
});

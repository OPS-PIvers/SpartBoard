import { describe, it, expect } from 'vitest';
import { heldCopyIsCurrent } from '@/utils/heldCopyIsCurrent';

const copy = {};

describe('heldCopyIsCurrent', () => {
  it('needs a held copy', () => {
    expect(heldCopyIsCurrent({}, [])).toBe(false);
  });

  it('is current when this tab never wrote the board', () => {
    expect(heldCopyIsCurrent({ serverCopy: copy }, [])).toBe(true);
  });

  it('waits for the echo of this tab’s write', () => {
    const entry = { serverCopy: copy, lastWriteAt: 7, lastWriteSeenCount: 1 };
    expect(heldCopyIsCurrent(entry, [3], 1)).toBe(false);
    expect(heldCopyIsCurrent(entry, [3, 7], 2)).toBe(true);
  });

  it('counts a snapshot that arrived after the write resolved, even when it folded in another device’s write', () => {
    const entry = { serverCopy: copy, lastWriteAt: 7, lastWriteSeenCount: 1 };
    expect(heldCopyIsCurrent(entry, [3, 9], 2)).toBe(true);
  });
});

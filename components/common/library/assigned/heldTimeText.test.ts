import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { heldTimeText } from './heldStudentsData';

const at = (y: number, m: number, d: number, h: number) =>
  new Date(y, m, d, h).getTime();

describe('heldTimeText for a student let in now', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(at(2026, 2, 3, 9));
  });
  afterEach(() => vi.useRealTimers());

  it('shows the day when the pass does not end today', () => {
    const text = (until: number) => heldTimeText({ from: null, until });
    expect(text(at(2026, 2, 3, 15))).toMatch(/^Let in until 3:00\sPM$/);
    expect(text(at(2026, 2, 5, 15))).toMatch(
      /^Let in until Thu, Mar 5, 3:00\sPM$/
    );
    expect(text(at(2027, 2, 3, 3))).toMatch(
      /^Let in until Wed, Mar 3, 2027, 3:00\sAM$/
    );
  });
});

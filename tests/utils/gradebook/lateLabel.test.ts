import { describe, it, expect } from 'vitest';
import { ON_TIME_CUSHION_MS } from '@/functions/src/shared/gradebookCore';
import { lateLabel } from '@/components/gradebook/popovers/popoverFormat';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('lateLabel', () => {
  const due = 1_000_000_000;

  it('is empty for early work and work inside the one-minute cushion', () => {
    expect(lateLabel(due - 1000, due)).toBeNull();
    expect(lateLabel(due + ON_TIME_CUSHION_MS, due)).toBeNull();
  });

  it('counts minutes, then hours, then days', () => {
    expect(lateLabel(due + ON_TIME_CUSHION_MS + 1, due)).toBe('1 minute late');
    expect(lateLabel(due + 5 * MINUTE, due)).toBe('5 minutes late');
    expect(lateLabel(due + HOUR, due)).toBe('1 hour late');
    expect(lateLabel(due + 23 * HOUR, due)).toBe('23 hours late');
    expect(lateLabel(due + DAY + 5 * MINUTE, due)).toBe('1 day late');
    expect(lateLabel(due + 3 * DAY, due)).toBe('3 days late');
  });
});

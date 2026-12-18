import { describe, it, expect } from 'vitest';
import { videoActivityMaxPoints } from '@/utils/videoActivityGrading';
import type { VideoActivityQuestion } from '@/types';

const q = (points?: number, id = 'x'): VideoActivityQuestion =>
  ({ id, type: 'MC', points }) as unknown as VideoActivityQuestion;

describe('videoActivityMaxPoints', () => {
  it('sums per-question points', () => {
    expect(videoActivityMaxPoints([q(2, 'a'), q(3, 'b'), q(5, 'c')])).toBe(10);
  });

  it('defaults a missing/undefined points to 1', () => {
    expect(
      videoActivityMaxPoints([q(undefined, 'a'), q(undefined, 'b'), q(4, 'c')])
    ).toBe(6);
  });

  it('falls back to 100 when there are no questions', () => {
    expect(videoActivityMaxPoints([])).toBe(100);
  });

  it('falls back to 100 when the summed points are 0', () => {
    expect(videoActivityMaxPoints([q(0)])).toBe(100);
  });

  it('deduplicates questions with the same id (Drive-sync duplicate guard)', () => {
    const dup = q(2);
    expect(videoActivityMaxPoints([dup, dup])).toBe(2);
  });
});

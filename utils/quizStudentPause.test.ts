import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config/firebase', () => ({ db: {} }));

import { nextStudentPause } from './quizStudentPause';

describe('nextStudentPause', () => {
  it('pauses an attempt and keeps its added time', () => {
    expect(nextStudentPause({ extraMs: 5000 }, true, 100)).toEqual({
      extraMs: 5000,
      pausedAt: 100,
    });
    expect(nextStudentPause(undefined, true, 100)).toEqual({
      extraMs: 0,
      pausedAt: 100,
    });
  });

  it('resumes with the held time added back to the clock', () => {
    expect(
      nextStudentPause({ extraMs: 1000, pausedAt: 100 }, false, 600)
    ).toEqual({ extraMs: 1500 });
  });

  it('never subtracts time when the clock runs behind the pause', () => {
    expect(nextStudentPause({ pausedAt: 600 }, false, 100)).toEqual({
      extraMs: 0,
    });
  });

  it('changes nothing when the attempt is already in that state', () => {
    expect(nextStudentPause({ pausedAt: 100 }, true, 200)).toBeNull();
    expect(nextStudentPause({ extraMs: 10 }, false, 200)).toBeNull();
    expect(nextStudentPause(null, false, 200)).toBeNull();
  });
});

import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));

import type { PeriodAccess } from '@/types';
import { otherCanMakeUp, type OtherRun } from './assignedRuns';

const run = (over: Partial<OtherRun> = {}): OtherRun => ({
  id: 'a1',
  teacherUid: 't1',
  status: 'active',
  periodAccess: {
    p2: { state: 'closed', openAt: null, closeAt: null } as PeriodAccess,
  },
  ...over,
});

describe('otherCanMakeUp', () => {
  it('offers the make-up on a per-class run', () => {
    expect(otherCanMakeUp('writing', run())).toBe(true);
  });
  it('closes at once on a single-line, view-only or teacher-paced run', () => {
    expect(otherCanMakeUp('flashcards', run({ periodAccess: undefined }))).toBe(
      false
    );
    expect(otherCanMakeUp('mini-app', run({ mode: 'view-only' }))).toBe(false);
    expect(
      otherCanMakeUp('guided-learning', run({ assignmentMode: 'view-only' }))
    ).toBe(false);
    expect(
      otherCanMakeUp('video-activity', run({ sessionMode: 'teacher' }))
    ).toBe(false);
  });
});

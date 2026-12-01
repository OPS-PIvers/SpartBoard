import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config/firebase', () => ({ functions: {} }));

import type { ClassRoster } from '@/types';
import {
  diffStanding,
  sharedStudentOverride,
  withSharedAccommodations,
} from './sharedAccommodations';

const roster = {
  id: 'r1',
  name: 'Math',
  classlinkClassId: 'c1',
  students: [
    { id: 'a', firstName: 'A', lastName: 'A', classLinkSourcedId: 's1' },
    { id: 'b', firstName: 'B', lastName: 'B', classLinkSourcedId: 's2' },
  ],
  defaultOverridesByStudentId: {
    a: { timeMultiplier: 2, onPaper: true },
    b: { readAloud: true },
  },
} as unknown as ClassRoster;

describe('shared accommodations on the teacher side', () => {
  it('leaves students with no support staff untouched', () => {
    const out = withSharedAccommodations(roster, {
      c1: {
        s1: {
          wide: {
            override: { language: 'es' },
            cleared: [],
            changes: {},
            carriedIn: false,
          },
          cls: null,
        },
      },
    });
    expect(out.defaultOverridesByStudentId?.b).toEqual({ readAloud: true });
    expect(out.defaultOverridesByStudentId?.a).toEqual({
      onPaper: true,
      language: 'es',
      timeMultiplier: 2,
    });
  });

  it('uses only the shared set once the roster file is carried in', () => {
    expect(
      sharedStudentOverride(
        { timeMultiplier: 2, onPaper: true },
        {
          wide: null,
          cls: {
            override: { readAloud: true },
            cleared: ['timeMultiplier'],
            changes: {},
            carriedIn: true,
          },
        }
      )
    ).toEqual({ onPaper: true, readAloud: true });
  });

  it('lets a setting the Class already has win over the roster file before carry-in', () => {
    expect(
      sharedStudentOverride(
        { timeMultiplier: 2 },
        {
          wide: null,
          cls: {
            override: { timeMultiplier: 1.5 },
            cleared: [],
            changes: { timeMultiplier: { byEmail: 'p', at: 1 } },
            carriedIn: false,
          },
        }
      )
    ).toEqual({ timeMultiplier: 1.5 });
  });

  it('diffs only standing settings', () => {
    expect(
      diffStanding(
        { timeMultiplier: 2, readAloud: true, onPaper: true },
        { timeMultiplier: 1.5, language: 'es' }
      )
    ).toEqual({
      set: { timeMultiplier: 1.5, language: 'es' },
      clear: ['readAloud'],
    });
  });
});

import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useOtherRuns } from '@/components/assignmentsHub/assignedRuns';
import {
  useUnifiedAssignments,
  type UnifiedAssignmentSources,
} from '@/components/assignmentsHub/useUnifiedAssignments';
import type { ClassRoster, VideoActivityAssignment } from '@/types';

const empty = { assignments: [], records: [], loading: false };
const run = {
  id: 'va1',
  activityTitle: 'Phase Changes',
  className: 'Phase Changes - Dec 24, 7:14 AM',
  status: 'active',
  createdAt: 1,
  updatedAt: 1,
  rosterIds: ['r1'],
  periodNames: ['Period 3'],
} as unknown as VideoActivityAssignment;

vi.mock('@/hooks/useQuizAssignments', () => ({
  useQuizAssignments: () => empty,
}));
vi.mock('@/hooks/useVideoActivityAssignments', () => ({
  useVideoActivityAssignments: () => ({ ...empty, assignments: [run] }),
}));
vi.mock('@/hooks/useGuidedLearningAssignments', () => ({
  useGuidedLearningAssignments: () => empty,
}));
vi.mock('@/hooks/useActivityWallAssignments', () => ({
  useActivityWallAssignments: () => ({
    assignments: [],
    loading: false,
    endAssignment: vi.fn(),
    reopenAssignment: vi.fn(),
  }),
}));
vi.mock('@/hooks/useFlashcardAssignments', () => ({
  useFlashcardAssignments: () => empty,
}));
vi.mock('@/hooks/useWritingAssignmentSessions', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useWritingAssignmentSessions: () => empty,
}));
vi.mock('@/hooks/useMiniAppAssignments', () => ({
  useMiniAppAssignments: () => empty,
}));

const rosters = [{ id: 'r1', name: 'Period 3' }] as ClassRoster[];

describe('video class line on the Assigned lists', () => {
  it('shows the roster instead of repeating the video name', () => {
    const { result } = renderHook(() =>
      useUnifiedAssignments('t1', rosters, true)
    );
    expect(result.current.rows.find((r) => r.id === 'va1')?.className).toBe(
      'Period 3'
    );
  });

  it('labels the run with its periods', () => {
    const sources = {
      videoActivity: { assignments: [run] },
      guidedLearning: empty,
      miniApp: empty,
      flashcards: empty,
      writing: empty,
      activityWall: empty,
    } as unknown as UnifiedAssignmentSources;
    const { result } = renderHook(() => useOtherRuns(sources));
    const input = result.current[0].adapt({
      responses: [],
      needsGrading: 0,
      countsKnown: true,
      classSizes: {},
    });
    expect(input.classes.map((c) => c.label)).toEqual(['Period 3']);
  });
});

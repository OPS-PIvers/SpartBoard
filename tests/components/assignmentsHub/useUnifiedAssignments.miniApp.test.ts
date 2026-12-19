import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useUnifiedAssignments } from '@/components/assignmentsHub/useUnifiedAssignments';
import type { ClassRoster, MiniAppAssignment } from '@/types';

const empty = { assignments: [], records: [], loading: false };
const miniAssignment = {
  id: 'a1',
  sessionId: 's1',
  appId: 'app1',
  appTitle: 'Fraction Pizza',
  assignmentName: 'Fractions - Period 3 warmup',
  teacherUid: 't1',
  status: 'active',
  createdAt: 1,
  updatedAt: 1,
  rosterIds: ['r1'],
} as MiniAppAssignment;

vi.mock('@/hooks/useQuizAssignments', () => ({
  useQuizAssignments: () => empty,
}));
vi.mock('@/hooks/useVideoActivityAssignments', () => ({
  useVideoActivityAssignments: () => empty,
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
vi.mock('@/hooks/useWritingAssignmentSessions', () => ({
  useWritingAssignmentSessions: () => empty,
}));
vi.mock('@/hooks/useMiniAppAssignments', () => ({
  useMiniAppAssignments: () => ({ ...empty, assignments: [miniAssignment] }),
}));

const rosters = [{ id: 'r1', name: 'Period 3' }] as ClassRoster[];

describe('useUnifiedAssignments mini-app rows', () => {
  it('shows the roster as the class and the assignment name as the title', () => {
    const { result } = renderHook(() =>
      useUnifiedAssignments('t1', rosters, true)
    );
    const row = result.current.rows.find((r) => r.id === 'a1');
    expect(row?.className).toBe('Period 3');
    expect(row?.title).toBe('Fractions - Period 3 warmup');
  });
});

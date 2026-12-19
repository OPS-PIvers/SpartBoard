import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUnifiedAssignments } from '@/components/assignmentsHub/useUnifiedAssignments';

const empty = { assignments: [], records: [], loading: false };
const wallSpy = vi.hoisted(() => vi.fn());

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
  useActivityWallAssignments: (uid: string | undefined) => {
    wallSpy(uid);
    return { ...empty, endAssignment: vi.fn(), reopenAssignment: vi.fn() };
  },
}));
vi.mock('@/hooks/useFlashcardAssignments', () => ({
  useFlashcardAssignments: () => empty,
}));
vi.mock('@/hooks/useWritingAssignmentSessions', () => ({
  useWritingAssignmentSessions: () => empty,
}));
vi.mock('@/hooks/useMiniAppAssignments', () => ({
  useMiniAppAssignments: () => empty,
}));

describe('useUnifiedAssignments wall listener', () => {
  beforeEach(() => wallSpy.mockClear());

  it('opens the wall listener for the teacher', () => {
    renderHook(() => useUnifiedAssignments('t1', [], true, false));
    expect(wallSpy).toHaveBeenCalledWith('t1');
  });
});

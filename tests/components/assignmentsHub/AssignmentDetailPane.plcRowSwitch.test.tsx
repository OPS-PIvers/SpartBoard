import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AssignmentDetailPane } from '@/components/assignmentsHub/AssignmentDetailPane';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import { useAssignmentRosterStatus } from '@/hooks/useAssignmentRosterStatus';
import { useAssignmentDetailActions } from '@/hooks/useAssignmentDetailActions';
import type { UnifiedAssignmentRow } from '@/components/assignmentsHub/useUnifiedAssignments';

vi.mock('@/context/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/context/useDashboard', () => ({ useDashboard: vi.fn() }));
vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: () => ({ plcs: [{ id: 'plc-1', name: 'Math PLC' }] }),
}));
vi.mock('@/hooks/usePlcAssessments', () => ({
  usePlcAssessments: () => ({ assessments: [], loading: false, error: null }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', async () => {
  const actual = await vi.importActual<
    typeof import('@/hooks/useAssignmentPseudonyms')
  >('@/hooks/useAssignmentPseudonyms');
  return { ...actual, useAssignmentPseudonymsMulti: vi.fn() };
});
vi.mock('@/hooks/useAssignmentRosterStatus', () => ({
  useAssignmentRosterStatus: vi.fn(),
}));
vi.mock('@/hooks/useAssignmentDetailActions', async () => {
  const actual = await vi.importActual<
    typeof import('@/hooks/useAssignmentDetailActions')
  >('@/hooks/useAssignmentDetailActions');
  return { ...actual, useAssignmentDetailActions: vi.fn() };
});
vi.mock(
  '@/components/widgets/QuizWidget/components/SharePlcResultsModal',
  () => ({
    SharePlcResultsModal: ({ assignment }: { assignment: { id: string } }) => (
      <div data-testid="share-modal">{assignment.id}</div>
    ),
  })
);

function makeRow(
  overrides: Partial<UnifiedAssignmentRow> = {}
): UnifiedAssignmentRow {
  return {
    id: 'a1',
    kind: 'quiz',
    title: 'Quiz',
    className: 'P2',
    status: 'active',
    targetMode: 'class',
    targetSkippedCount: 0,
    createdAt: 0,
    sessionId: 'a1',
    rosterIds: [],
    targetStudents: [],
    overridesBySourcedId: {},
    ...overrides,
  };
}

describe('AssignmentDetailPane PLC state across row switches', () => {
  beforeEach(() => {
    (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      user: { uid: 't1' },
      orgId: 'o1',
      canAccessFeature: () => false,
    });
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      rosters: [],
      addToast: vi.fn(),
    });
    (
      useAssignmentPseudonymsMulti as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValue({
      byStudentUid: new Map(),
      byAssignmentPseudonym: new Map(),
      targetRefKeyByStudentUid: new Map(),
      targetRefKeyByAssignmentPseudonym: new Map(),
    });
    (
      useAssignmentRosterStatus as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValue({
      statusByUid: new Map(),
      totalQuestions: 0,
      loading: false,
    });
    (
      useAssignmentDetailActions as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValue({ saveEdit: vi.fn(), closeNow: vi.fn() });
  });

  it('closes the share-with-PLC modal when another assignment is selected', () => {
    const actions = { share: vi.fn(), stopSharing: vi.fn() };
    const { rerender } = render(
      <AssignmentDetailPane row={makeRow()} quizPlcActions={actions} />
    );
    fireEvent.click(screen.getByText(/Share results with PLC/));
    expect(screen.getByTestId('share-modal')).toHaveTextContent('a1');

    rerender(
      <AssignmentDetailPane
        row={makeRow({ id: 'a2', sessionId: 'a2' })}
        quizPlcActions={actions}
      />
    );
    expect(screen.queryByTestId('share-modal')).not.toBeInTheDocument();
  });

  it('keeps the modal closed when the teacher returns to the first assignment', () => {
    const actions = { share: vi.fn(), stopSharing: vi.fn() };
    const { rerender } = render(
      <AssignmentDetailPane row={makeRow()} quizPlcActions={actions} />
    );
    fireEvent.click(screen.getByText(/Share results with PLC/));
    rerender(
      <AssignmentDetailPane
        row={makeRow({ id: 'a2', sessionId: 'a2' })}
        quizPlcActions={actions}
      />
    );
    rerender(<AssignmentDetailPane row={makeRow()} quizPlcActions={actions} />);
    expect(screen.queryByTestId('share-modal')).not.toBeInTheDocument();
  });

  it('does not disable Stop sharing on another assignment while one is in flight', () => {
    let release: (() => void) | undefined;
    const actions = {
      share: vi.fn(),
      stopSharing: vi.fn(() => new Promise<void>((res) => (release = res))),
    };
    const plc = { id: 'plc-1', name: 'Math PLC' };
    const { rerender } = render(
      <AssignmentDetailPane row={makeRow({ plc })} quizPlcActions={actions} />
    );
    fireEvent.click(screen.getByText('Stop sharing'));
    rerender(
      <AssignmentDetailPane
        row={makeRow({ id: 'a2', sessionId: 'a2', plc })}
        quizPlcActions={actions}
      />
    );
    expect(screen.getByText('Stop sharing')).not.toBeDisabled();
    release?.();
  });
});

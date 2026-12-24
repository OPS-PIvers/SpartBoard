import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GRADEBOOK_KINDS } from '@/utils/gradebook/gradebookCore';
import { hasGradebookResultsView } from '@/utils/gradebook/resultsView';
import { GradebookResultsModal } from './GradebookResultsModal';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 't1' }, canAccessFeature: () => true }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/hooks/useFlashcardAssignments', () => ({
  useFlashcardAssignments: () => ({
    assignments: [{ id: 's1', sessionId: 's1', setTitle: 'Roots' }],
    loading: false,
  }),
}));
vi.mock('@/components/plc/assignments/PlcQuizSessionContent', () => ({
  PlcQuizSessionContent: (p: { initialClass?: { name: string } }) => (
    <p>quiz results in {p.initialClass?.name}</p>
  ),
}));
vi.mock('@/components/plc/assignments/PlcVideoSessionContent', () => ({
  PlcVideoSessionContent: (p: {
    gradeStudentUid?: string;
    initialClass?: { name: string };
  }) => (
    <p>
      video-activity results in {p.initialClass?.name} {p.gradeStudentUid}
    </p>
  ),
}));
vi.mock('./GradebookGuidedLearningResultsContent', () => ({
  GradebookGuidedLearningResultsContent: (p: {
    initialClass?: { name: string };
  }) => <p>guided-learning results in {p.initialClass?.name}</p>,
}));
vi.mock('@/components/widgets/Flashcards/results', () => ({
  FlashcardResultsView: (p: {
    assignment: { setTitle: string };
    screen: string;
    initialClass?: string;
  }) => (
    <p>
      flashcards {p.screen} in {p.initialClass} {p.assignment.setTitle}
    </p>
  ),
}));
vi.mock(
  '@/components/widgets/MiniApp/components/MiniAppAssignmentMonitor',
  () => ({
    MiniAppAssignmentMonitor: (p: { view: string; initialClass?: string }) => (
      <p>
        mini-app {p.view} in {p.initialClass}
      </p>
    ),
  })
);
vi.mock(
  '@/components/widgets/Writing/components/results/WritingResults',
  () => ({
    WritingResults: (p: {
      gradeStudentUid?: string;
      initialClass?: string;
    }) => (
      <p>
        writing results in {p.initialClass} {p.gradeStudentUid}
      </p>
    ),
  })
);

const kinds = GRADEBOOK_KINDS.filter(hasGradebookResultsView);

describe('GradebookResultsModal', () => {
  it.each(kinds)('shows Results for %s on the class picked', (kind) => {
    render(
      <GradebookResultsModal
        kind={kind}
        sessionId="s1"
        title="Unit 1"
        gradeStudentUid="u2"
        initialClass={{ key: 'c1', name: 'Hour 1' }}
        onClose={vi.fn()}
      />
    );
    expect(
      screen.getByText(new RegExp(`^${kind} results in (c1|Hour 1)`))
    ).toBeVisible();
    if (kind === 'writing' || kind === 'video-activity')
      expect(screen.getByText(/ u2$/)).toBeVisible();
  });

  it('covers every kind a teacher can grade', () => {
    expect(kinds).toEqual(
      expect.arrayContaining(['flashcards', 'mini-app', 'writing'])
    );
  });

  it('sits on the same layer as the grader it opens', () => {
    render(
      <GradebookResultsModal
        kind="quiz"
        sessionId="s1"
        title="Unit 1"
        onClose={vi.fn()}
      />
    );
    expect(
      screen.getByRole('dialog', { name: 'Unit 1 results' }).closest('.fixed')
    ).toHaveClass('z-modal');
  });
});

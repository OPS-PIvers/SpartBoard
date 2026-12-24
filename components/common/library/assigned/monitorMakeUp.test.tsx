import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type {
  FlashcardAssignment,
  VideoActivityAssignment,
  VideoActivitySession,
} from '@/types';
import { VideoActivityLiveMonitor } from '@/components/widgets/VideoActivityWidget/components/VideoActivityLiveMonitor';
import { FlashcardResultsView } from '@/components/widgets/Flashcards/results/FlashcardResultsView';
import type { AssignmentMakeUpProps } from './AssignmentMakeUp';

const h = vi.hoisted(
  (): { session: unknown; showConfirm: Mock; closeAll: Mock } => ({
    session: null,
    showConfirm: vi.fn(() => Promise.resolve(false)),
    closeAll: vi.fn(() => Promise.resolve()),
  })
);

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<object>()),
  collection: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(() => new Promise(() => undefined)),
  onSnapshot: vi.fn(() => vi.fn()),
}));
vi.mock('./AssignmentMakeUp', () => ({
  AssignmentMakeUp: (p: AssignmentMakeUpProps) => (
    <div
      role="dialog"
      aria-label={`${p.target.kind} ${p.classes?.map((c) => c.label).join(' and ')}`}
    >
      <button onClick={() => void p.close().then(() => p.onDone(true))}>
        Skip and close
      </button>
    </div>
  ),
}));
vi.mock('@/hooks/useAssignmentClassActions', () => ({
  useAssignmentClassActions: () => ({ closeAll: h.closeAll }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: h.showConfirm }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn(), rosters: [] }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    orgId: null,
    featurePermissions: [],
    canAccessFeature: () => true,
  }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({
    byStudentUid: new Map(),
    targetRefKeyByStudentUid: new Map(),
  }),
  formatStudentName: () => '',
}));
vi.mock('@/hooks/useLtiSessionNames', () => ({
  useLtiSessionNames: () => new Map(),
}));
vi.mock('@/hooks/useFlashcardResults', () => ({
  useFlashcardResults: () => ({
    session: h.session,
    results: [],
    loading: false,
    error: null,
  }),
}));

const periodAccess = {
  c1: { state: 'open', label: 'Period 1' },
  c2: { state: 'open', label: 'Period 2' },
};
const run = {
  id: 's1',
  sessionId: 's1',
  teacherUid: 't1',
  setTitle: 'Cells',
  activityTitle: 'Cells',
  status: 'active',
  periodAccess,
};

describe('Close all on a monitor', () => {
  beforeEach(() => vi.clearAllMocks());

  it('opens the make-up step for a video activity', async () => {
    const onClosed = vi.fn();
    const onEnd = vi.fn();
    render(
      <VideoActivityLiveMonitor
        session={
          {
            ...run,
            assignmentName: 'Cells',
            questions: [],
            publicQuestions: [],
          } as unknown as VideoActivitySession
        }
        responses={[]}
        onEnd={onEnd}
        makeUp={{
          run: run as unknown as VideoActivityAssignment,
          lifecycle: {} as never,
          onClosed,
        }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close all' }));
    expect(
      screen.getByRole('dialog', {
        name: 'video-activity Period 1 and Period 2',
      })
    ).toBeTruthy();
    expect(h.closeAll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Skip and close' }));
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
    expect(h.closeAll).toHaveBeenCalledTimes(1);
    expect(h.showConfirm).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('opens the make-up step for flashcards', async () => {
    h.session = {
      ...run,
      kind: 'check',
      checkMode: 'write',
      termLanguage: 'es-ES',
      cards: [{ id: 'c1', term: 'uno', definition: 'one' }],
    };
    const onEnd = vi.fn();
    render(
      <FlashcardResultsView
        assignment={run as unknown as FlashcardAssignment}
        onBack={vi.fn()}
        onEnd={onEnd}
        makeUpLifecycle={{} as never}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Close all/ }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Skip and close' })
    );
    await waitFor(() => expect(h.closeAll).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(h.showConfirm).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { StudentAssignmentPointer, StudentOverride } from '@/types';

interface PageState {
  pinLogin: boolean;
  paused: boolean;
  status: string;
  pointer: StudentAssignmentPointer | null;
  session: Record<string, unknown>;
}

const state = vi.hoisted((): PageState => ({
  pinLogin: false,
  paused: false,
  status: 'draft',
  pointer: null,
  session: {},
}));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({})),
  onSnapshot: (_ref: unknown, next: (snap: unknown) => void) => {
    next({ exists: () => true, id: 'ws-1', data: () => state.session });
    return () => undefined;
  },
}));
vi.mock('@/context/useDialog', () => ({ useDialog: () => ({}) }));
vi.mock('@/context/useStudentAuth', () => ({
  useStudentAuth: () => ({
    pseudonymUid: 'student-1',
    pinLogin: state.pinLogin,
  }),
}));
vi.mock('@/hooks/useStudentAssignmentPointer', () => ({
  useStudentAssignmentPointer: () => state.pointer,
}));
vi.mock('@/hooks/useTabAwayTracker', () => ({
  useTabAwayTracker: () => ({ release: () => undefined }),
}));
vi.mock('@/utils/serverTime', () => ({ syncServerTime: vi.fn() }));
vi.mock('@/hooks/useWritingPeerReview', () => ({
  useWritingPeerReview: () => ({ notes: [], reviews: null }),
}));
vi.mock('@/components/student/writing/WritingReturnedFeedback', () => ({
  WritingReturnedFeedback: () => null,
}));
vi.mock('@/components/quiz/WrittenResponseEditor', () => ({
  WrittenResponseEditor: () => null,
}));
vi.mock('@/hooks/useWritingPiece', () => ({
  useWritingPiece: () => ({
    response: { status: state.status, tabId: 'me', classId: 'c1', html: '' },
    myTabId: 'me',
    holding: true,
    online: true,
    copyOk: true,
    paused: state.paused,
    seed: { key: 0, html: '' },
    html: '',
    unsent: [],
    notice: null,
    busy: null,
    flushBeforeLeave: () => Promise.resolve(),
    recordAway: vi.fn(),
    bindEditor: vi.fn(),
  }),
}));
vi.mock('@/components/common/PageProtectionGuards', () => ({
  PageProtectionGuards: () => null,
}));
vi.mock('@/utils/quizReadAloudApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/quizReadAloudApi')>()),
  synthesizeQuizAudio: vi.fn(() =>
    Promise.resolve({ path: 'a.mp3', chunks: ['a.mp3'] })
  ),
  resolveReadAloudUrl: vi.fn(() => Promise.resolve('blob:audio')),
}));

import { synthesizeQuizAudio } from '@/utils/quizReadAloudApi';
import { WritingAssignmentPage } from '@/components/student/writing/WritingAssignmentPage';

const withOverride = (override: StudentOverride) => {
  state.pointer = {
    kind: 'writing',
    sessionId: 'ws-1',
    teacherUid: 'teacher-1',
    classId: 'c1',
    override,
    createdAt: 1,
    updatedAt: 1,
  };
};

const noop = () => undefined;
const readPrompt = () => screen.queryByRole('button', { name: 'Read prompt' });

beforeEach(() => {
  vi.clearAllMocks();
  state.pinLogin = false;
  state.paused = false;
  state.status = 'draft';
  state.pointer = null;
  state.session = {
    teacherUid: 'teacher-1',
    status: 'active',
    title: 'My story',
    prompt: 'Write about one moment.',
    grading: { mode: 'ungraded' },
    stimuli: [
      { id: 's1', type: 'text', url: '', label: '', text: 'The creek rose.' },
    ],
  };
  window.history.replaceState({}, '', '/writing/ws-1');
  localStorage.clear();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(noop);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(noop);
});

describe('WritingAssignmentPage: read aloud', () => {
  it('reads the prompt and a source, asking for each only once', async () => {
    withOverride({ readAloud: true });
    render(<WritingAssignmentPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Read prompt' }));
    const stop = await screen.findByRole('button', { name: 'Stop' });
    expect(synthesizeQuizAudio).toHaveBeenLastCalledWith({
      mode: 'writing',
      sessionId: 'ws-1',
      part: { kind: 'question' },
    });
    await waitFor(() => expect(stop).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(stop);
    fireEvent.click(screen.getByRole('button', { name: 'Read prompt' }));
    await waitFor(() => expect(readPrompt()).toBeNull());
    expect(synthesizeQuizAudio).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Read passage aloud' }));
    await waitFor(() =>
      expect(synthesizeQuizAudio).toHaveBeenLastCalledWith({
        mode: 'writing',
        sessionId: 'ws-1',
        part: { kind: 'stimulus', stimulusId: 's1' },
      })
    );
    expect(screen.getAllByText('The creek rose.')).toHaveLength(1);
  });

  it('marks the part being read when a source is read in parts', async () => {
    withOverride({ readAloud: true });
    const text = `${'The creek rose again. '.repeat(300)}It fell.`;
    state.session.stimuli = [
      { id: 's1', type: 'text', url: '', label: '', text },
    ];
    render(<WritingAssignmentPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Read passage aloud' }));
    const pane = await screen.findByTestId('stimulus-read-aloud-pane');
    await waitFor(() => expect(pane.querySelector('p')).toHaveClass('ring-2'));
    expect(pane.querySelectorAll('.ring-2')).toHaveLength(1);
    expect(pane.querySelectorAll('p').length).toBeGreaterThan(1);
  });

  it('never starts by itself, even with Auto-read left on from a quiz', () => {
    localStorage.setItem('quiz_read_aloud_auto', 'true');
    withOverride({ readAloud: true });
    render(<WritingAssignmentPage />);
    expect(readPrompt()).not.toBeNull();
    expect(screen.queryByText('Auto-read')).toBeNull();
    expect(synthesizeQuizAudio).not.toHaveBeenCalled();
  });

  it('looks the same for the class setting and the accommodation', () => {
    withOverride({ readAloud: true });
    const own = render(<WritingAssignmentPage />);
    const ownText = own.container.textContent;
    own.unmount();
    state.pointer = null;
    state.session.readAloudAll = true;
    const all = render(<WritingAssignmentPage />);
    expect(all.container.textContent).toBe(ownText);
    expect(ownText).not.toMatch(/accommodation/i);
  });

  it.each([
    ['without the setting', () => undefined],
    [
      'for a PIN joiner',
      () => {
        state.session.readAloudAll = true;
        state.pinLogin = true;
      },
    ],
    [
      'while the class is paused',
      () => {
        state.session.readAloudAll = true;
        state.paused = true;
      },
    ],
    [
      'once the assignment ended',
      () => {
        state.session.readAloudAll = true;
        state.session.status = 'ended';
      },
    ],
    [
      'for a submitted student once the class closed',
      () => {
        state.session.readAloudAll = true;
        state.session.closeAt = Date.now() - 600_000;
        state.status = 'turned-in';
      },
    ],
  ])('stays hidden %s', (_name, arrange) => {
    arrange();
    render(<WritingAssignmentPage />);
    expect(screen.getByText('Write about one moment.')).toBeInTheDocument();
    expect(readPrompt()).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Read passage aloud' })
    ).toBeNull();
  });
});

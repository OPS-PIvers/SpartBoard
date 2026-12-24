import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({
  session: {},
  response: null as Record<string, unknown> | null,
  unsent: [] as Record<string, unknown>[],
  extra: {},
}));
const showConfirm = vi.hoisted(() => vi.fn());
const turnIn = vi.hoisted(() => vi.fn(() => Promise.resolve()));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({})),
  onSnapshot: (_ref: unknown, next: (snap: unknown) => void) => {
    next({ exists: () => true, id: 'ws-1', data: () => state.session });
    return () => undefined;
  },
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm }),
}));
vi.mock('@/context/useStudentAuth', () => ({
  useStudentAuth: () => ({
    pseudonymUid: 'student-1',
    pinLogin: false,
    classIds: ['class-1'],
  }),
}));
vi.mock('@/hooks/useStudentAssignmentPointer', () => ({
  useStudentAssignmentPointer: () => null,
}));
vi.mock('@/hooks/useTabAwayTracker', () => ({
  useTabAwayTracker: () => ({ release: () => undefined }),
}));
vi.mock('@/hooks/useWritingPeerReview', () => ({
  useWritingPeerReview: () => ({ notes: [], reviews: null }),
}));
vi.mock('@/utils/serverTime', () => ({
  syncServerTime: vi.fn(),
  getServerNow: () => Date.now(),
}));
vi.mock('@/hooks/useWritingPiece', () => ({
  useWritingPiece: (args: { isPaused: (own: string | null) => boolean }) => ({
    response: state.response,
    paused: args.isPaused((state.response?.classId as string) ?? null),
    myTabId: 'tab-1',
    holding: state.response !== null,
    claiming: false,
    online: true,
    turningIn: false,
    seed: { key: 0, html: '<p>My words</p>' },
    html: '<p>My words</p>',
    unsent: state.unsent,
    notice: null,
    busy: null,
    flushBeforeLeave: () => Promise.resolve(),
    recordAway: vi.fn(),
    onDictationInsert: vi.fn(),
    bindEditor: vi.fn(),
    turnIn,
    ...state.extra,
  }),
}));
vi.mock('@/components/common/PageProtectionGuards', () => ({
  PageProtectionGuards: () => null,
}));

import { WritingAssignmentPage } from '@/components/student/writing/WritingAssignmentPage';

const session = (over: Record<string, unknown> = {}) => ({
  teacherUid: 'teacher-1',
  status: 'active',
  title: 'My story',
  prompt: 'Write.',
  classIds: ['class-1'],
  accessMode: 'assignment',
  periodAccess: { 'class-1': { state: 'open', openAt: null, closeAt: null } },
  ...over,
});
const pausedRow = {
  periodAccess: {
    'class-1': { state: 'paused', openAt: null, closeAt: null, pausedAt: 1 },
  },
};
const draft = { status: 'draft', tabId: 'tab-1', classId: 'class-1', html: '' };

beforeEach(() => {
  state.session = session();
  state.response = draft;
  state.unsent = [];
  state.extra = {};
  showConfirm.mockReset();
  turnIn.mockClear();
  window.history.replaceState({}, '', '/writing/ws-1');
});

describe('WritingAssignmentPage while a class is paused', () => {
  it('covers the page and shuts it off for a student who is writing', async () => {
    state.session = session(pausedRow);
    render(<WritingAssignmentPage />);
    await screen.findByText('Paused for your class');
    screen.getByText('Keep this tab open to keep your writing.');
    const title = screen.getByText('My story');
    expect(title.closest('[inert]')).not.toBeNull();
    expect(document.querySelector('[contenteditable="true"]')).toBeNull();
  });

  it('covers Start writing too', async () => {
    state.session = session(pausedRow);
    state.response = null;
    render(<WritingAssignmentPage />);
    await screen.findByText('Paused for your class');
  });

  it('names a single-student pause and shuts the page off', async () => {
    state.session = session({ pausedStudents: { 'student-1': 1 } });
    render(<WritingAssignmentPage />);
    await screen.findByText('Stopped for now');
    expect(screen.getByText('My story').closest('[inert]')).not.toBeNull();
    const editor = document.querySelector('[contenteditable="true"]');
    expect(editor === null || editor.closest('[inert]') !== null).toBe(true);
  });

  it('leaves an open class alone', async () => {
    render(<WritingAssignmentPage />);
    await screen.findByText('My story');
    expect(document.querySelector('[contenteditable="true"]')).not.toBeNull();
    expect(screen.queryByText('Paused for your class')).toBeNull();
  });
});

describe('WritingAssignmentPage unsent writing', () => {
  it.each([
    ['closed', 'because the assignment closed.'],
    ['moved', 'because your writing changed somewhere else.'],
    ['submitted', 'because your writing was already submitted.'],
    ['time-up', 'because time ran out.'],
    [undefined, 'This was not sent. Copy'],
  ])('gives the reason: %s', async (reason, words) => {
    state.unsent = [{ html: '<p>lost</p>', savedAt: 1, stored: true, reason }];
    render(<WritingAssignmentPage />);
    await waitFor(() =>
      expect(document.body.textContent?.replace(/\s+/g, ' ')).toContain(words)
    );
  });
});

describe('WritingAssignmentPage with a time limit', () => {
  it('says 1 minute, not 1 minutes', async () => {
    state.session = session({ timeLimitMinutes: 1 });
    state.response = null;
    render(<WritingAssignmentPage />);
    await screen.findByText('You have 1 minute once you start.');
    expect(screen.queryByText('1 minutes')).toBeNull();
  });

  it('counts down while the student writes', async () => {
    state.session = session({ timeLimitMinutes: 10 });
    state.extra = { deadlineAt: Date.now() + 300_000 };
    render(<WritingAssignmentPage />);
    expect(await screen.findByRole('timer')).toHaveTextContent(/4:59|5:00/);
    expect(screen.getByRole('timer').closest('.sticky')).toHaveClass('h-0');
  });

  it('says why the writing was submitted when time runs out', async () => {
    state.extra = { deadlineAt: Date.now() - 1, timeUp: true };
    const { unmount } = render(<WritingAssignmentPage />);
    await screen.findByText("Time's up. Submitting your writing.");
    expect(screen.queryByRole('timer')).toBeNull();
    unmount();
    state.response = { ...draft, status: 'turned-in', turnedInBy: 'timer' };
    state.extra = { deadlineAt: null, timeUp: true };
    render(<WritingAssignmentPage />);
    await screen.findByText("Time's up. Your writing was submitted.");
  });
});

describe('WritingAssignmentPage Submit', () => {
  const submit = async () =>
    fireEvent.click(await screen.findByRole('button', { name: 'Submit' }));

  it('submits right away while the student could still take it back', async () => {
    render(<WritingAssignmentPage />);
    await submit();
    await waitFor(() => expect(turnIn).toHaveBeenCalledOnce());
    expect(showConfirm).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'asks first when it is final, answer %s',
    async (answer) => {
      state.session = session({ dueAt: Date.now() - 60_000 });
      showConfirm.mockResolvedValue(answer);
      render(<WritingAssignmentPage />);
      await submit();
      await waitFor(() =>
        expect(showConfirm).toHaveBeenCalledWith(
          "You can't change it after this.",
          { title: 'Submit your writing?', confirmLabel: 'Submit' }
        )
      );
      await Promise.resolve();
      expect(turnIn).toHaveBeenCalledTimes(answer ? 1 : 0);
    }
  );
});

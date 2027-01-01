import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth } from '@/config/firebase';
import { useQuizSessionStudent } from '@/hooks/useQuizSession';
import { QuizPasswordRequiredError } from '@/utils/quizPasswords';

const sessionData = vi.hoisted(() => ({
  current: {},
}));
vi.mock('firebase/firestore');
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('@/utils/quizJoinCodes', () => ({
  findQuizSessionsByCode: vi.fn(() =>
    Promise.resolve([{ id: 's1', data: sessionData.current }])
  ),
  addJoinCodePointerToBatch: vi.fn(),
  deleteJoinCodePointerFromBatch: vi.fn(),
}));
vi.mock('firebase/auth', () => ({
  signInAnonymously: vi.fn(),
  signInWithCustomToken: vi.fn(),
}));

const UID = 'sso-1';
const DAY = 86_400_000;
const row = (over: Record<string, unknown> = {}) => ({
  state: 'open',
  openAt: null,
  closeAt: null,
  label: 'P1',
  verified: true,
  ...over,
});

let pointer: Record<string, unknown> | null;
let response: Record<string, unknown>;
let pointerFails: string | null;
let ownTimes: Record<string, unknown> | null | 'refused';

async function open(over: Record<string, unknown>) {
  sessionData.current = {
    id: 's1',
    quizId: 'quiz-1',
    teacherUid: 't1',
    status: 'active',
    sessionMode: 'student',
    currentQuestionIndex: 0,
    startedAt: 1,
    totalQuestions: 1,
    publicQuestions: [],
    classIds: ['A'],
    attemptLimit: 2,
    ...over,
  };
  const { result } = renderHook(() => useQuizSessionStudent());
  let error: unknown = null;
  await act(async () => {
    await result.current.joinQuizSession('ABC123').catch((e: unknown) => {
      error = e;
    });
  });
  const reset = vi
    .mocked(firestore.updateDoc)
    .mock.calls.some(
      ([, patch]) =>
        (patch as unknown as { status?: string }).status === 'joined'
    );
  return { result, error, reset };
}

beforeEach(() => {
  vi.clearAllMocks();
  pointer = null;
  pointerFails = null;
  ownTimes = null;
  response = {
    studentUid: UID,
    classId: 'A',
    status: 'completed',
    completedAttempts: 1,
    score: 80,
    answers: [{ questionId: 'q1', answer: 'A', answeredAt: 1 }],
  };
  (auth as unknown as { currentUser: unknown }).currentUser = {
    uid: UID,
    isAnonymous: false,
    getIdTokenResult: () => Promise.resolve({ claims: { classIds: ['A'] } }),
  };
  vi.mocked(firestore.doc).mockImplementation(((...parts: unknown[]) => ({
    path: parts.slice(1).join('/'),
  })) as never);
  vi.mocked(firestore.getDoc).mockImplementation(((ref: { path: string }) => {
    if (pointerFails && ref.path.startsWith('student_assignments/'))
      return Promise.reject(
        Object.assign(new Error(pointerFails), { code: pointerFails })
      );
    if (ref.path.startsWith('student_times/') && ownTimes === 'refused')
      return Promise.reject(new Error('permission-denied'));
    const data = ref.path.startsWith('student_times/')
      ? ownTimes
      : ref.path.includes('/responses/')
        ? response
        : ref.path.startsWith('student_assignments/')
          ? pointer
          : null;
    return Promise.resolve({ exists: () => data !== null, data: () => data });
  }) as never);
  vi.mocked(firestore.onSnapshot).mockReturnValue(vi.fn());
  vi.mocked(firestore.updateDoc).mockResolvedValue(undefined);
  vi.mocked(firestore.setDoc).mockResolvedValue(undefined);
});

describe('opening a quiz again after submitting, with attempts left', () => {
  const past = Date.now() - DAY;
  const later = Date.now() + DAY;

  it.each([
    [
      'the class close time has passed',
      { periodAccess: { A: row({ closeAt: past }) } },
    ],
    ['the class is closed', { periodAccess: { A: row({ state: 'closed' }) } }],
    ['the class is paused', { periodAccess: { A: row({ state: 'paused' }) } }],
    [
      'the class has not opened yet',
      { periodAccess: { A: row({ openAt: later }) } },
    ],
    ['the quiz is paused', { status: 'paused' }],
    ['the quiz close time has passed', { closeAt: past }],
    ['the quiz has not opened yet', { openAt: later }],
    ['the student is marked absent', { absentUntil: { [UID]: later } }],
    ['the student is paused alone', { pausedStudents: { [UID]: past } }],
    [
      'attempts are unlimited and the class is closed',
      { attemptLimit: null, periodAccess: { A: row({ state: 'closed' }) } },
    ],
    [
      'the class is closed and a password is needed',
      { passwordAll: true, periodAccess: { A: row({ state: 'closed' }) } },
    ],
  ])('keeps the submitted attempt when %s', async (_, over) => {
    const { result, error, reset } = await open(over);
    expect(error).toBeNull();
    expect(reset).toBe(false);
    expect(firestore.updateDoc).not.toHaveBeenCalled();
    expect(result.current.session?.id).toBe('s1');
  });

  it('asks for the password before it clears anything', async () => {
    const { error, reset } = await open({ passwordAll: true });
    expect(error).toBeInstanceOf(QuizPasswordRequiredError);
    expect(reset).toBe(false);
  });

  it.each([
    ['the class is open', { periodAccess: { A: row() } }],
    ['the quiz has no class rows', {}],
    [
      'a Let in pass is running',
      {
        periodAccess: { A: row({ state: 'closed' }) },
        studentAccess: { [UID]: later },
      },
    ],
    [
      'a Let in pass lifts an absent mark',
      { absentUntil: { [UID]: later }, studentAccess: { [UID]: later } },
    ],
    [
      'the password was entered',
      { passwordAll: true, passwordPassed: { [UID]: past } },
    ],
  ])('starts a new attempt when %s', async (_, over) => {
    const { error, reset } = await open(over);
    expect(error).toBeNull();
    expect(reset).toBe(true);
  });

  it('goes by the student own later close time', async () => {
    pointer = { sessionId: 's1', kind: 'quiz', closeAt: later };
    const marked = {
      closeAt: later,
      studentWindows: { classCloseAt: past, closeAt: later },
    };
    expect((await open(marked)).reset).toBe(true);
    pointer = null;
    vi.mocked(firestore.updateDoc).mockClear();
    expect((await open(marked)).reset).toBe(false);
  });

  it('goes by the class once the teacher took the own times away', async () => {
    const openAt = past - DAY;
    pointer = { sessionId: 's1', kind: 'quiz', openAt, closeAt: past };
    const run = { periodAccess: { A: row() } };
    expect((await open(run)).reset).toBe(false);
    const taken = { ...run, ownTimesTaken: { [UID]: openAt } };
    expect((await open(taken)).reset).toBe(true);
  });

  it("keeps the submitted attempt when the student's own times can't be read", async () => {
    pointerFails = 'unavailable';
    const { error, reset } = await open({ periodAccess: { A: row() } });
    expect(error).toBeNull();
    expect(reset).toBe(false);
  });

  it('starts a new attempt for a staff account, which has no own times to read', async () => {
    pointerFails = 'permission-denied';
    const { error, reset } = await open({ periodAccess: { A: row() } });
    expect(error).toBeNull();
    expect(reset).toBe(true);
  });

  it('resumes an unlocked attempt without clearing its answers', async () => {
    response = { ...response, unlocked: true };
    await open({ periodAccess: { A: row() } });
    const patch = vi.mocked(firestore.updateDoc).mock
      .calls[0][1] as unknown as Record<string, unknown>;
    expect(patch.status).toBe('in-progress');
    expect(patch).not.toHaveProperty('answers');
  });
});

describe('questions behind a published result, once the class has closed', () => {
  const contentPath = 'quiz_sessions/s1/content/questions';
  const base = {
    questionsInContent: true,
    attemptLimit: null,
    periodAccess: { A: row({ closeAt: Date.now() - DAY }) },
  };
  type Listener = {
    next: (snap: object) => void;
    error: (err: Error) => void;
  };
  let listeners: Record<string, Listener[]>;
  const emit = (path: string, data: object) =>
    act(() =>
      listeners[path].at(-1)?.next({
        id: path.split('/').pop(),
        exists: () => true,
        data: () => data,
      })
    );
  const deny = () =>
    act(() =>
      listeners[contentPath]
        .at(-1)
        ?.error(
          Object.assign(new Error('denied'), { code: 'permission-denied' })
        )
    );

  beforeEach(() => {
    listeners = {};
    vi.mocked(firestore.onSnapshot).mockImplementation(((
      ref: { path: string },
      next: Listener['next'],
      error: Listener['error']
    ) => {
      (listeners[ref.path] ??= []).push({ next, error });
      return vi.fn();
    }) as never);
  });

  const reads = () => listeners[contentPath].length;
  const live = (over: object) =>
    emit('quiz_sessions/s1', {
      ...sessionData.current,
      ...over,
    });

  it('asks again when the teacher publishes the responses, and shows them', async () => {
    const { result } = await open(base);
    emit('quiz_sessions/s1/responses/sso-1', response);
    deny();
    const before = reads();
    live({ scoreVisibility: 'score-responses-and-answers' });
    expect(reads()).toBe(before + 1);
    emit(contentPath, {
      publicQuestions: [{ id: 'q1', type: 'MC', text: 'Why?' }],
    });
    expect(result.current.session?.publicQuestions).toHaveLength(1);
  });

  it('asks again when results are shown to this student alone', async () => {
    await open(base);
    emit('quiz_sessions/s1/responses/sso-1', response);
    deny();
    const before = reads();
    emit('quiz_sessions/s1/responses/sso-1', {
      ...response,
      resultsOverride: {
        mode: 'shown',
        visibility: 'score-and-responses',
        publishedAt: 1,
      },
    });
    expect(reads()).toBe(before + 1);
  });

  it('asks again when the teacher ends the quiz', async () => {
    await open(base);
    emit('quiz_sessions/s1/responses/sso-1', response);
    deny();
    const before = reads();
    live({ status: 'ended' });
    expect(reads()).toBe(before + 1);
  });

  it('does not ask again when only the score is published', async () => {
    await open(base);
    emit('quiz_sessions/s1/responses/sso-1', response);
    deny();
    const before = reads();
    live({ scoreVisibility: 'score-only' });
    expect(reads()).toBe(before);
  });
});

describe('opening a view-only link', () => {
  it('never calls the roster PIN sign-in for a rostered view-only session', async () => {
    (auth as unknown as { currentUser: object }).currentUser = {
      uid: UID,
      isAnonymous: true,
      getIdTokenResult: () => Promise.resolve({ claims: {} }),
    };
    vi.mocked(firestore.getDoc).mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    } as never);
    sessionData.current = {
      id: 's1',
      quizId: 'quiz-1',
      teacherUid: 't1',
      status: 'active',
      sessionMode: 'student',
      mode: 'view-only',
      rosterIds: ['r1'],
      currentQuestionIndex: 0,
      startedAt: 1,
      totalQuestions: 1,
      publicQuestions: [{ id: 'q1' }],
    };
    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123', '1234');
    });
    expect(result.current.session?.id).toBe('s1');
    expect(
      vi.mocked(httpsCallable).mock.calls.some((c) => c[1] === 'pinLoginV1')
    ).toBe(false);
    expect(firestore.setDoc).not.toHaveBeenCalled();
  });

  it.each([
    ['a signed-in student', false, undefined],
    ['an anonymous viewer', true, '1234'],
    ['an anonymous viewer with no PIN', true, undefined],
  ])('opens for %s and never writes a response', async (_n, anon, pin) => {
    const refused = Object.assign(new Error('denied'), {
      code: 'permission-denied',
    });
    vi.mocked(firestore.setDoc).mockRejectedValue(refused);
    (auth as unknown as { currentUser: object }).currentUser = {
      uid: UID,
      isAnonymous: anon,
      getIdTokenResult: () =>
        Promise.resolve({ claims: anon ? {} : { studentRole: true } }),
    };
    vi.mocked(firestore.getDoc).mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    } as never);
    sessionData.current = {
      id: 's1',
      quizId: 'quiz-1',
      teacherUid: 't1',
      status: 'active',
      sessionMode: 'student',
      mode: 'view-only',
      currentQuestionIndex: 0,
      startedAt: 1,
      totalQuestions: 1,
      publicQuestions: [{ id: 'q1' }],
    };
    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123', pin);
    });
    expect(result.current.error).toBeNull();
    expect(result.current.session?.id).toBe('s1');
    expect(result.current.myResponse).toMatchObject({
      status: 'joined',
      answers: [],
    });
    expect(firestore.setDoc).not.toHaveBeenCalled();
    expect(firestore.updateDoc).not.toHaveBeenCalled();
  });
});

describe("a session that keeps a student's own times on their own doc", () => {
  const later = Date.now() + DAY;
  const closedClass = {
    studentTimesHidden: true,
    periodAccess: { A: row({ state: 'closed' }) },
  };

  it('uses the pass on the doc', async () => {
    ownTimes = { studentAccess: { [UID]: later } };
    const { result, error, reset } = await open(closedClass);
    expect(error).toBeNull();
    expect(reset).toBe(true);
    expect(result.current.session?.studentAccess).toEqual({ [UID]: later });
  });

  it.each([
    ['missing', null],
    ['refused', 'refused' as const],
  ])('falls back to the session when the doc is %s', async (_n, doc) => {
    ownTimes = doc;
    const { error, reset } = await open({
      ...closedClass,
      studentAccess: { [UID]: later },
    });
    expect(error).toBeNull();
    expect(reset).toBe(true);
  });

  it('ignores the doc while the session does not hide times', async () => {
    ownTimes = { studentAccess: { [UID]: later } };
    const { reset } = await open({ periodAccess: closedClass.periodAccess });
    expect(reset).toBe(false);
  });
});

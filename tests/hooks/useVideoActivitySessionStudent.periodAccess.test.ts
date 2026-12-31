import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth } from '@/config/firebase';
import { useVideoActivitySessionStudent } from '@/hooks/useVideoActivitySession';
import type {
  PeriodAccess,
  VideoActivityPublicQuestion,
  VideoActivitySession,
} from '@/types';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  onSnapshot: vi.fn(),
  writeBatch: vi.fn(),
  arrayUnion: vi.fn(),
  increment: vi.fn(),
  runTransaction: vi.fn(),
  orderBy: vi.fn(),
  where: vi.fn(),
  query: vi.fn(),
}));

vi.mock('firebase/auth', () => ({ signInWithCustomToken: vi.fn() }));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('@/config/firebase', () => ({
  db: {},
  auth: { currentUser: null },
  functions: {},
}));

type Ref = { path: string; id: string };
type SnapCb = (snap: { exists: () => boolean; data: () => unknown }) => void;

const period = (
  state: PeriodAccess['state'],
  label: string,
  over: Partial<PeriodAccess> = {}
): PeriodAccess => ({
  state,
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label,
  ...over,
});

const QUESTIONS: VideoActivityPublicQuestion[] = [
  { id: 'q1', timestamp: 5, text: 'Why?', type: 'MC', options: ['a', 'b'] },
] as VideoActivityPublicQuestion[];

function buildSession(
  over: Partial<VideoActivitySession> = {}
): VideoActivitySession {
  return {
    id: 's1',
    activityId: 'act-1',
    activityTitle: 'Mitosis',
    teacherUid: 't1',
    youtubeUrl: 'https://youtu.be/abc',
    questions: [],
    publicQuestions: [],
    questionsInContent: true,
    status: 'active',
    allowedPins: [],
    createdAt: 1,
    classIds: ['A', 'B'],
    accessMode: 'assignment',
    periodAccess: { A: period('closed', 'P1'), B: period('open', 'P3') },
    ...over,
  } as VideoActivitySession;
}

let docs: Record<string, unknown>;
let snapCbs: Record<string, SnapCb>;
const batchSet = vi.fn();
const batchCommit = vi.fn();

function signInAs(uid: string, isAnonymous: boolean, classIds: string[]) {
  (auth as unknown as { currentUser: unknown }).currentUser = {
    uid,
    isAnonymous,
    getIdTokenResult: () => Promise.resolve({ claims: { classIds } }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  docs = {};
  snapCbs = {};
  (doc as Mock).mockImplementation((_db: unknown, ...segs: string[]): Ref => ({
    path: segs.join('/'),
    id: segs[segs.length - 1],
  }));
  (getDoc as Mock).mockImplementation((ref: Ref) =>
    Promise.resolve({
      id: ref.id,
      exists: () => ref.path in docs,
      data: () => docs[ref.path],
    })
  );
  (onSnapshot as Mock).mockImplementation((ref: Ref, cb: SnapCb) => {
    snapCbs[ref.path] = cb;
    return () => undefined;
  });
  (setDoc as Mock).mockResolvedValue(undefined);
  (updateDoc as Mock).mockResolvedValue(undefined);
  const batch = { set: batchSet, commit: batchCommit };
  batchSet.mockReturnValue(batch);
  batchCommit.mockResolvedValue(undefined);
  (writeBatch as Mock).mockReturnValue(batch);
});

async function join(pin?: string, classPeriod?: string) {
  const hook = renderHook(() => useVideoActivitySessionStudent());
  await act(async () => {
    await hook.result.current.joinSession('s1', pin, classPeriod);
  });
  return hook;
}

describe('useVideoActivitySessionStudent — per-period joins', () => {
  it('writes classId on the response and the seat in the same batch', async () => {
    signInAs('sso-1', false, ['A', 'B']);
    docs['video_activity_sessions/s1'] = buildSession();
    const { result } = await join();

    expect(setDoc).not.toHaveBeenCalled();
    const [[responseRef, response], [seat, seatData]] = batchSet.mock.calls as [
      Ref,
      Record<string, unknown>,
    ][];
    expect(responseRef.path).toBe('video_activity_sessions/s1/responses/sso-1');
    expect(response).toMatchObject({
      classId: 'B',
      classPeriod: 'P3',
      answers: [],
    });
    expect(seat.path).toBe('video_activity_sessions/s1/seats/sso-1');
    expect(seatData).toEqual({ responseKey: 'sso-1' });
    expect(batchCommit).toHaveBeenCalledTimes(1);
    expect(result.current.joinStatus).toBe('joined');
    expect(result.current.periodKeys).toEqual(['A', 'B']);
  });

  it('matches an anonymous PIN joiner to the period they picked', async () => {
    signInAs('anon-1', true, []);
    docs['video_activity_sessions/s1'] = buildSession();
    await join('1234', 'P1');

    const [responseRef, response] = batchSet.mock.calls[0] as [
      Ref,
      Record<string, unknown>,
    ];
    expect(responseRef.id).toBe('pin-p1-1234');
    expect(response).toMatchObject({ classId: 'A', classPeriod: 'P1' });
    const [, seatData] = batchSet.mock.calls[1] as [Ref, unknown];
    expect(seatData).toEqual({ responseKey: 'pin-p1-1234' });
  });

  it('refuses an anonymous PIN joiner in assessment mode', async () => {
    signInAs('anon-1', true, []);
    docs['video_activity_sessions/s1'] = buildSession({
      accessMode: 'assessment',
    });
    const { result } = await join('1234', 'P1');

    expect(result.current.joinStatus).toBe('error');
    expect(result.current.error).toMatch(/school sign-in/);
    expect(batchCommit).not.toHaveBeenCalled();
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('refuses a student in none of the targeted periods', async () => {
    signInAs('sso-2', false, ['Z']);
    docs['video_activity_sessions/s1'] = buildSession();
    const { result } = await join();

    expect(result.current.error).toMatch(/not in a class/);
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it('keeps legacy sessions on a plain setDoc with no seat', async () => {
    signInAs('sso-1', false, ['A']);
    docs['video_activity_sessions/s1'] = buildSession({
      periodAccess: undefined,
      accessMode: undefined,
      questionsInContent: undefined,
      publicQuestions: QUESTIONS,
    });
    const { result } = await join();

    expect(batchCommit).not.toHaveBeenCalled();
    const [ref, response] = (setDoc as Mock).mock.calls[0] as [
      Ref,
      Record<string, unknown>,
    ];
    expect(ref.path).toBe('video_activity_sessions/s1/responses/sso-1');
    expect(response).toMatchObject({ classId: 'A' });
    expect(result.current.periodKeys).toEqual([]);
    expect(result.current.contentPending).toBe(false);
    expect(result.current.session?.publicQuestions).toEqual(QUESTIONS);
  });

  it('merges content/questions into the session once the read is allowed', async () => {
    signInAs('sso-1', false, ['B']);
    docs['video_activity_sessions/s1'] = buildSession();
    const { result } = await join();

    expect(result.current.contentPending).toBe(true);
    expect(result.current.session?.publicQuestions).toEqual([]);
    const contentPath = 'video_activity_sessions/s1/content/questions';
    await waitFor(() => expect(snapCbs[contentPath]).toBeDefined());
    act(() => {
      snapCbs[contentPath]({
        exists: () => true,
        data: () => ({ publicQuestions: QUESTIONS }),
      });
    });
    expect(result.current.contentPending).toBe(false);
    expect(result.current.session?.publicQuestions).toEqual(QUESTIONS);
  });

  it('seats an existing response and defers a retake reset until the period opens', async () => {
    signInAs('sso-1', false, ['A']);
    docs['video_activity_sessions/s1'] = buildSession();
    docs['video_activity_sessions/s1/responses/sso-1'] = {
      studentUid: 'sso-1',
      joinedAt: 1,
      answers: [{ questionId: 'q1', answer: 'a', answeredAt: 2 }],
      completedAt: 3,
      score: null,
      completedAttempts: 1,
      classId: 'A',
      classPeriod: 'P1',
    };
    const { result } = await join();

    expect(updateDoc).not.toHaveBeenCalled();
    expect(setDoc).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'video_activity_sessions/s1/seats/sso-1',
      }),
      { responseKey: 'sso-1' }
    );
    expect(result.current.joinStatus).toBe('joined');
    expect(result.current.retakePending).toBe(true);

    await waitFor(() =>
      expect(snapCbs['video_activity_sessions/s1']).toBeDefined()
    );
    await act(async () => {
      snapCbs['video_activity_sessions/s1']({
        exists: () => true,
        data: () =>
          buildSession({
            periodAccess: { A: period('open', 'P1'), B: period('open', 'P3') },
          }),
      });
      await Promise.resolve();
    });
    expect(updateDoc).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'video_activity_sessions/s1/responses/sso-1',
      }),
      { completedAt: null, answers: [] }
    );
    await waitFor(() => expect(result.current.retakePending).toBe(false));
  });

  it('keeps a submitted attempt whose results are published, even when the class reopens', async () => {
    signInAs('sso-1', false, ['A']);
    const published = { scoreVisibility: 'score-only', scorePublishedAt: 9 };
    docs['video_activity_sessions/s1'] = buildSession(
      published as Partial<VideoActivitySession>
    );
    docs['video_activity_sessions/s1/responses/sso-1'] = {
      studentUid: 'sso-1',
      joinedAt: 1,
      answers: [{ questionId: 'q1', answer: 'a', answeredAt: 2 }],
      completedAt: 3,
      score: 80,
      completedAttempts: 1,
      classId: 'A',
      classPeriod: 'P1',
    };
    const { result } = await join();
    expect(result.current.retakePending).toBe(false);
    await act(async () => {
      snapCbs['video_activity_sessions/s1']({
        exists: () => true,
        data: () =>
          buildSession({
            ...(published as Partial<VideoActivitySession>),
            periodAccess: { A: period('open', 'P1'), B: period('open', 'P3') },
          }),
      });
      await Promise.resolve();
    });
    expect(updateDoc).not.toHaveBeenCalled();
  });

  const submitted = {
    studentUid: 'sso-1',
    joinedAt: 1,
    answers: [{ questionId: 'q1', answer: 'a', answeredAt: 2 }],
    completedAt: 3,
    score: 80,
    completedAttempts: 1,
    classId: 'A',
    classPeriod: 'P1',
  };

  it('keeps a waiting attempt when results are published before the class opens', async () => {
    signInAs('sso-1', false, ['A']);
    docs['video_activity_sessions/s1'] = buildSession();
    docs['video_activity_sessions/s1/responses/sso-1'] = submitted;
    const { result } = await join();
    expect(result.current.retakePending).toBe(true);
    await act(async () => {
      snapCbs['video_activity_sessions/s1']({
        exists: () => true,
        data: () =>
          buildSession({
            ...({
              scoreVisibility: 'score-only',
              scorePublishedAt: 9,
            } as Partial<VideoActivitySession>),
            periodAccess: { A: period('open', 'P1'), B: period('open', 'P3') },
          }),
      });
      await Promise.resolve();
    });
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('keeps the submitted attempt on screen when a new attempt is refused', async () => {
    signInAs('sso-1', false, ['A']);
    docs['video_activity_sessions/s1'] = buildSession({
      periodAccess: { A: period('open', 'P1'), B: period('open', 'P3') },
    });
    docs['video_activity_sessions/s1/responses/sso-1'] = submitted;
    (updateDoc as Mock).mockRejectedValueOnce(
      Object.assign(new Error('denied'), { code: 'permission-denied' })
    );
    const { result } = await join();
    expect(updateDoc).toHaveBeenCalled();
    expect(result.current.joinStatus).toBe('joined');
    expect(result.current.error).toBeNull();
  });
});

describe('useVideoActivitySessionStudent — view-only link', () => {
  const viewOnly = () =>
    buildSession({
      mode: 'view-only',
      questionsInContent: undefined,
      periodAccess: undefined,
      classIds: undefined,
      publicQuestions: QUESTIONS,
    });

  it.each([
    ['a signed-in student', false, undefined],
    ['an anonymous viewer', true, '1234'],
  ])('opens for %s and never writes a response', async (_n, anon, pin) => {
    signInAs('viewer-1', anon, []);
    docs['video_activity_sessions/s1'] = viewOnly();
    const refused = Object.assign(new Error('denied'), {
      code: 'permission-denied',
    });
    (setDoc as Mock).mockRejectedValue(refused);
    const { result } = await join(pin);

    expect(result.current.joinStatus).toBe('joined');
    expect(result.current.error).toBeNull();
    expect(result.current.session?.publicQuestions).toHaveLength(1);
    expect(result.current.myResponse).toBeNull();
    expect(setDoc).not.toHaveBeenCalled();
    expect(updateDoc).not.toHaveBeenCalled();
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it('still turns viewers away once the teacher closes the link', async () => {
    signInAs('viewer-1', false, []);
    docs['video_activity_sessions/s1'] = {
      ...viewOnly(),
      status: 'ended',
    };
    const { result } = await join();
    expect(result.current.joinStatus).toBe('error');
    expect(result.current.error).toMatch(/closed by your teacher/);
  });
});

describe('useVideoActivitySessionStudent — whole-session joins', () => {
  const whole = (over: Partial<VideoActivitySession> = {}) =>
    buildSession({
      accessMode: undefined,
      periodAccess: undefined,
      questionsInContent: undefined,
      classPeriodByClassId: { A: 'P1', B: 'P3' },
      ...over,
    });
  const written = () =>
    (setDoc as Mock).mock.calls[0]?.[1] as Record<string, unknown> | undefined;

  it('sends the class from the student claim', async () => {
    signInAs('sso-1', false, ['B', 'Z']);
    docs['video_activity_sessions/s1'] = whole();
    await join(undefined, 'P3');
    expect(written()).toMatchObject({ classId: 'B', classPeriod: 'P3' });
  });

  it('sends the first session class for a student in two of them', async () => {
    signInAs('sso-1', false, ['B', 'A']);
    docs['video_activity_sessions/s1'] = whole();
    await join();
    expect(written()?.classId).toBe('A');
    expect(written()).not.toHaveProperty('classPeriod');
  });

  it('sends the class the activity was assigned to them in', async () => {
    signInAs('sso-1', false, ['A', 'B']);
    docs['video_activity_sessions/s1'] = whole();
    docs['student_assignments/sso-1/items/s1'] = {
      kind: 'video-activity',
      sessionId: 's1',
      teacherUid: 't1',
      classId: 'B',
    };
    await join();
    expect(written()?.classId).toBe('B');
  });

  it.each([
    ['a claim with no session class', false, ['Z']],
    ['an anonymous PIN join', true, []],
  ])('sends no class for %s', async (_label, anonymous, classIds) => {
    signInAs('u-1', anonymous, classIds);
    docs['video_activity_sessions/s1'] = whole();
    await join(anonymous ? '1234' : undefined, anonymous ? 'P1' : undefined);
    expect(written()).toBeDefined();
    expect(written()).not.toHaveProperty('classId');
  });

  it('joins with no class when the claim cannot be read', async () => {
    (auth as unknown as { currentUser: unknown }).currentUser = {
      uid: 'sso-1',
      isAnonymous: false,
      getIdTokenResult: () => Promise.reject(new Error('offline')),
    };
    docs['video_activity_sessions/s1'] = whole();
    const { result } = await join();
    expect(result.current.joinStatus).toBe('joined');
    expect(written()).not.toHaveProperty('classId');
  });

  it('resumes a response that has no class without writing to it', async () => {
    signInAs('sso-1', false, ['A', 'B']);
    docs['video_activity_sessions/s1'] = whole();
    docs['video_activity_sessions/s1/responses/sso-1'] = {
      studentUid: 'sso-1',
      answers: [],
      completedAt: null,
      score: null,
    };
    const { result } = await join();
    expect(result.current.joinStatus).toBe('joined');
    expect(setDoc).not.toHaveBeenCalled();
    expect(updateDoc).not.toHaveBeenCalled();
  });
});

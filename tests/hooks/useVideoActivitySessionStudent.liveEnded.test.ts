import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { act, renderHook } from '@testing-library/react';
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
import type { VideoActivityResponse, VideoActivitySession } from '@/types';
import { initialVideoActivityLiveState } from '@/utils/videoActivityLive';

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

const SESSION_PATH = 'video_activity_sessions/s1';
const RESPONSE_PATH = 'video_activity_sessions/s1/responses/sso-1';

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
    status: 'ended',
    allowedPins: [],
    createdAt: 1,
    expiresAt: 2,
    sessionMode: 'teacher',
    live: { ...initialVideoActivityLiveState(0), askedQuestionIds: ['q1'] },
    sessionOptions: { attemptLimit: 1 },
    ...over,
  } as VideoActivitySession;
}

const answered: VideoActivityResponse = {
  studentUid: 'sso-1',
  joinedAt: 1,
  answers: [{ questionId: 'q1', answer: 'a', answeredAt: 2 }],
  completedAt: 3,
  score: 100,
  completedAttempts: 1,
};

let docs: Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  docs = {};
  (auth as unknown as { currentUser: unknown }).currentUser = {
    uid: 'sso-1',
    isAnonymous: false,
    getIdTokenResult: () => Promise.resolve({ claims: { classIds: [] } }),
  };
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
  (onSnapshot as Mock).mockReturnValue(() => undefined);
  (setDoc as Mock).mockResolvedValue(undefined);
  (updateDoc as Mock).mockResolvedValue(undefined);
  (writeBatch as Mock).mockReturnValue({ set: vi.fn(), commit: vi.fn() });
});

async function join() {
  const hook = renderHook(() => useVideoActivitySessionStudent());
  await act(async () => {
    await hook.result.current.joinSession('s1', undefined);
  });
  return hook;
}

describe('useVideoActivitySessionStudent — ended live session', () => {
  it('loads an ended live session for a student who already answered', async () => {
    docs[SESSION_PATH] = buildSession();
    docs[RESPONSE_PATH] = answered;
    const { result } = await join();

    expect(result.current.joinStatus).toBe('joined');
    expect(result.current.session?.status).toBe('ended');
    expect(updateDoc).not.toHaveBeenCalled();
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('turns away a student with no response in the ended live session', async () => {
    docs[SESSION_PATH] = buildSession();
    const { result } = await join();

    expect(result.current.joinStatus).toBe('error');
    expect(result.current.error).toMatch(/closed by your teacher/);
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('still closes an ended self-paced session to a returning student', async () => {
    docs[SESSION_PATH] = buildSession({
      sessionMode: undefined,
      live: undefined,
    });
    docs[RESPONSE_PATH] = answered;
    const { result } = await join();

    expect(result.current.joinStatus).toBe('error');
    expect(result.current.error).toMatch(/closed by your teacher/);
  });
});

describe('useVideoActivitySessionStudent — submitted work outside its times', () => {
  const HOUR = 3_600_000;
  const selfPaced = (over: Partial<VideoActivitySession>) =>
    buildSession({
      status: 'active',
      sessionMode: undefined,
      live: undefined,
      expiresAt: undefined,
      sessionOptions: { attemptLimit: null },
      ...over,
    });

  beforeEach(() => {
    docs[RESPONSE_PATH] = answered;
  });

  it.each([
    ['just closed', () => ({ closeAt: Date.now() - 30_000 })],
    ['moved to open later', () => ({ openAt: Date.now() + HOUR })],
    ['paused for this student', () => ({ pausedStudents: { 'sso-1': 5 } })],
  ])('keeps the submitted attempt when %s', async (_name, times) => {
    docs[SESSION_PATH] = selfPaced(times());
    const { result } = await join();
    expect(result.current.joinStatus).toBe('joined');
    const listener = (onSnapshot as Mock).mock.calls.find(
      ([ref]) => (ref as Ref).path === SESSION_PATH
    )?.[1] as (snap: object) => void;
    act(() => listener({ exists: () => true, data: () => selfPaced(times()) }));
    expect(updateDoc).not.toHaveBeenCalled();
    expect(result.current.retakePending).toBe(false);
  });

  it("keeps it when the student's own time has passed", async () => {
    docs[SESSION_PATH] = selfPaced({});
    docs['student_assignments/sso-1/items/s1'] = {
      sessionId: 's1',
      kind: 'video-activity',
      closeAt: Date.now() - HOUR,
    };
    await join();
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('still starts a new attempt while the activity is open', async () => {
    docs[SESSION_PATH] = selfPaced({ closeAt: Date.now() + HOUR });
    await join();
    expect(updateDoc).toHaveBeenCalledWith(
      expect.objectContaining({ path: RESPONSE_PATH }),
      { completedAt: null, answers: [] }
    );
  });
});

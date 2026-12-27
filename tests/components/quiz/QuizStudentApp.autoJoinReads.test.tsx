import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import { signInAnonymously } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth } from '@/config/firebase';
import { QuizStudentApp } from '@/components/quiz/QuizStudentApp';
import {
  AttemptLimitReachedError,
  SessionEndedError,
  useQuizSessionStudent,
} from '@/hooks/useQuizSession';
import { QuizPasswordRequiredError } from '@/utils/quizPasswords';

vi.mock('firebase/firestore');
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('firebase/auth', () => ({
  signInAnonymously: vi.fn(),
  signInWithCustomToken: vi.fn(),
  onAuthStateChanged: vi.fn(() => () => undefined),
}));

const LATENCY_MS = 100;
const UID = 'sso-1';
const NOW = Date.UTC(2026, 10, 2, 15);
const OWNER = 'quiz_join_codes/ABC123';
const SESSION = 'quiz_sessions/s1';
const RESPONSE = `quiz_sessions/s1/responses/${UID}`;
const LEDGER = `quiz_attempt_ledger/s1__${UID}`;
const POINTER = `student_assignments/${UID}/items/s1`;
const LOOKUP_READS = [OWNER, `${OWNER}/sessions`, SESSION];

type Row = Record<string, unknown>;
type Write = { op: 'set' | 'update'; path: string; data: Row; at: number };

let docs: Record<string, Row>;
let failures: Record<string, string>;
let latencies: Record<string, number>;
let reads: { path: string; at: number }[];
let writes: Write[];
let listeners: Record<string, ((snap: object) => void)[]>;

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
const snapOf = (path: string) => ({
  id: path.split('/').pop(),
  exists: () => path in docs,
  data: () => docs[path],
});
const read = async <T,>(path: string, value: () => T): Promise<T> => {
  reads.push({ path, at: Date.now() });
  await wait(latencies[path] ?? LATENCY_MS);
  if (failures[path])
    throw Object.assign(new Error(failures[path]), { code: failures[path] });
  return value();
};
const write = async (op: Write['op'], path: string, data: Row) => {
  writes.push({ op, path, data, at: Date.now() });
  await wait(LATENCY_MS);
  docs[path] = { ...(op === 'update' ? docs[path] : {}), ...data };
};
const readPaths = () => reads.map((r) => r.path);
const times = (path: string) => readPaths().filter((p) => p === path).length;
const responseWrites = () => writes.filter((w) => w.path === RESPONSE);

const user = (uid = UID, over: Row = {}) => ({
  uid,
  isAnonymous: false,
  getIdTokenResult: () =>
    Promise.resolve({ claims: { studentRole: true, classIds: ['A'] } }),
  ...over,
});
const setUser = (value: unknown) => {
  (auth as unknown as { currentUser: unknown }).currentUser = value;
};
const session = (over: Row = {}): Row => ({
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
});
const completed = (over: Row = {}): Row => ({
  studentUid: UID,
  status: 'completed',
  completedAttempts: 1,
  score: 80,
  answers: [{ questionId: 'q1', answer: 'A', answeredAt: 1 }],
  ...over,
});

const settle = async <T,>(run: () => Promise<T>) => {
  let value: T | undefined;
  let error: unknown = null;
  await act(async () => {
    void run().then(
      (v) => (value = v),
      (e: unknown) => (error = e)
    );
    await vi.advanceTimersByTimeAsync(3000);
  });
  return { value, error };
};
const setup = () => {
  const { result } = renderHook(() => useQuizSessionStudent());
  return {
    result,
    lookup: (code = 'ABC123', teacher?: string) =>
      settle(() => result.current.lookupSession(code, teacher)),
    join: (code = 'ABC123', pin?: string, period?: string, teacher?: string) =>
      settle(() => result.current.joinQuizSession(code, pin, period, teacher)),
  };
};
const lookupThenJoin = async () => {
  const hook = setup();
  await hook.lookup();
  return { ...hook, ...(await hook.join()) };
};

const unhandled = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: NOW });
  process.on('unhandledRejection', unhandled);
  docs = {
    [OWNER]: { teacherUid: 't1' },
    [`${OWNER}/sessions/s1`]: { sessionId: 's1' },
    [SESSION]: session(),
  };
  failures = {};
  latencies = {};
  reads = [];
  writes = [];
  listeners = {};
  setUser(user());
  window.history.replaceState({}, '', '/quiz?code=ABC123');

  const path = (...parts: unknown[]) =>
    ({ path: parts.slice(1).join('/') }) as never;
  vi.mocked(firestore.doc).mockImplementation(path);
  vi.mocked(firestore.collection).mockImplementation(path);
  vi.mocked(firestore.query).mockImplementation(
    ((ref: object) => ref) as never
  );
  vi.mocked(firestore.getDoc).mockImplementation(((ref: { path: string }) =>
    read(ref.path, () => snapOf(ref.path))) as never);
  vi.mocked(firestore.getDocs).mockImplementation(((ref: { path: string }) =>
    read(ref.path, () => ({
      docs: Object.keys(docs)
        .filter((p) => p.startsWith(`${ref.path}/`))
        .map(snapOf),
    }))) as never);
  vi.mocked(firestore.setDoc).mockImplementation(
    (ref: { path: string }, data: Row) => write('set', ref.path, data)
  );
  vi.mocked(firestore.updateDoc).mockImplementation(((
    ref: { path: string },
    data: Row
  ) => write('update', ref.path, data)) as never);
  vi.mocked(firestore.onSnapshot).mockImplementation(((
    ref: { path: string },
    next: (snap: object) => void
  ) => {
    (listeners[ref.path] ??= []).push(next);
    return vi.fn();
  }) as never);
  vi.mocked(signInAnonymously).mockImplementation(() => {
    setUser(user('anon-1', { isAnonymous: true }));
    return Promise.resolve(undefined as never);
  });
});

afterEach(async () => {
  vi.useRealTimers();
  await new Promise((resolve) => setTimeout(resolve, 0));
  process.off('unhandledRejection', unhandled);
  expect(unhandled).not.toHaveBeenCalled();
});

describe('signed-in quiz link, real app and real hook', () => {
  const openLink = async () => {
    render(
      <StrictMode>
        <QuizStudentApp />
      </StrictMode>
    );
    for (let i = 0; i < 20; i++)
      await act(() => vi.advanceTimersByTimeAsync(LATENCY_MS));
  };

  it('looks the quiz up once and joins after four round trips', async () => {
    await openLink();
    expect(responseWrites()).toHaveLength(1);
    const joinedAt = responseWrites()[0].at;
    const before = reads.filter((r) => r.at < joinedAt).map((r) => r.path);
    const elapsedMs = joinedAt - reads[0].at;
    expect(before).toEqual([...LOOKUP_READS, POINTER, RESPONSE, LEDGER]);
    expect(elapsedMs / LATENCY_MS).toBe(4);
  });

  it('never joins an excluded student', async () => {
    docs[POINTER] = { excluded: true, sessionId: 's1', kind: 'quiz' };
    await openLink();
    expect(screen.getByText(/not for you/i)).toBeInTheDocument();
    expect(readPaths()).toEqual([...LOOKUP_READS, POINTER]);
    expect(writes).toEqual([]);
  });
});

describe('when the lookup may be reused', () => {
  it('reuses it once, then looks up fresh', async () => {
    const { join } = await lookupThenJoin();
    expect(times(SESSION)).toBe(1);
    await join();
    expect(times(SESSION)).toBe(2);
  });

  type JoinArgs = [
    code: string,
    pin?: string,
    period?: string,
    teacher?: string,
  ];
  it.each<[string, JoinArgs, object | null | undefined]>([
    ['a different code', ['XYZ789'], undefined],
    ['a different teacher', ['ABC123', undefined, undefined, 't1'], undefined],
    ['a PIN', ['ABC123', '1234'], undefined],
    ['a picked class', ['ABC123', undefined, 'P1'], undefined],
    ['another account', ['ABC123'], user('sso-2')],
    ['nobody signed in', ['ABC123'], null],
  ])('looks up fresh for %s', async (_, args, next) => {
    docs['quiz_join_codes/XYZ789/sessions/s1'] = { sessionId: 's1' };
    const { lookup, join } = setup();
    await lookup();
    if (next !== undefined) setUser(next);
    await join(...args);
    expect(times(SESSION)).toBe(2);
  });

  it('looks up fresh for an anonymous visitor', async () => {
    setUser(user('anon-1', { isAnonymous: true }));
    docs[SESSION] = session({ mode: 'view-only' });
    const { error } = await lookupThenJoin();
    expect(error).toBeNull();
    expect(times(SESSION)).toBe(2);
  });

  it('looks up fresh once the lookup is five seconds old', async () => {
    const { lookup, join } = setup();
    await lookup();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    docs[SESSION] = session({ status: 'ended' });
    expect((await join()).error).toBeInstanceOf(SessionEndedError);
    expect(times(SESSION)).toBe(2);
  });

  it('forgets an earlier match as soon as another lookup starts', async () => {
    const { lookup, join } = setup();
    await lookup();
    failures[OWNER] = 'unavailable';
    expect((await lookup()).error).not.toBeNull();
    failures = {};
    expect((await join()).error).toBeNull();
    expect(times(SESSION)).toBe(3);
  });

  it('still says no quiz was found when nothing matches', async () => {
    docs = {};
    const { error } = await lookupThenJoin();
    expect((error as Error).message).toBe(
      'No active quiz found with that code.'
    );
    expect(times(OWNER)).toBe(2);
  });

  it('still says the quiz has ended, from a fresh lookup', async () => {
    docs[SESSION] = session({ status: 'ended' });
    const { error } = await lookupThenJoin();
    expect(error).toBeInstanceOf(SessionEndedError);
    expect(times(SESSION)).toBe(2);
  });

  it('looks up fresh on the retry after a password', async () => {
    docs[SESSION] = session({ passwordAll: true });
    const { join, error } = await lookupThenJoin();
    expect(error).toBeInstanceOf(QuizPasswordRequiredError);
    expect(responseWrites()).toEqual([]);
    docs[SESSION] = session({
      passwordAll: true,
      passwordPassed: { [UID]: NOW },
    });
    expect((await join()).error).toBeNull();
    expect(times(SESSION)).toBe(2);
    expect(responseWrites()).toHaveLength(1);
  });

  it('looks up fresh on the retry after a failed join', async () => {
    failures[RESPONSE] = 'unavailable';
    const { join, error } = await lookupThenJoin();
    expect(error).toMatchObject({ code: 'unavailable' });
    failures = {};
    expect((await join()).error).toBeNull();
    expect(times(SESSION)).toBe(2);
  });

  it('looks up fresh and rereads attempts after an absent hold, even if the first ledger read failed', async () => {
    docs[SESSION] = session({ absentUntil: { [UID]: NOW + 86_400_000 } });
    failures[LEDGER] = 'unavailable';
    const { result, lookup } = setup();
    await lookup();
    let done: unknown = null;
    await act(async () => {
      void result.current.joinQuizSession('ABC123').then(
        (id) => (done = id),
        (e: unknown) => (done = e)
      );
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(result.current.markedAbsent).not.toBeNull();
    expect(done).toBeNull();
    failures = {};
    docs[SESSION] = session();
    await act(async () => {
      listeners[SESSION].at(-1)?.(snapOf(SESSION));
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(done).toBe('s1');
    expect(times(SESSION)).toBe(2);
    expect(times(LEDGER)).toBe(2);
    expect(responseWrites()).toHaveLength(1);
  });
});

describe('the attempt ledger', () => {
  it('is skipped when the join drops to an anonymous account', async () => {
    const pinUser = user('pin-login-1', {
      getIdTokenResult: () =>
        Promise.resolve({ claims: { pinLogin: true, pinSessionId: 'other' } }),
    });
    setUser(pinUser);
    const { error } = await lookupThenJoin();
    expect((error as Error).message).toBe('PIN is required');
    expect(readPaths().some((p) => p.startsWith('quiz_attempt'))).toBe(false);
    expect(writes).toEqual([]);
  });

  it('is read for the account the join ends on', async () => {
    setUser(
      user('pin-login-1', {
        getIdTokenResult: () =>
          Promise.resolve({
            claims: { pinLogin: true, pinSessionId: 'other' },
          }),
      })
    );
    vi.mocked(signInAnonymously).mockImplementation(() => {
      setUser(user());
      return Promise.resolve(undefined as never);
    });
    const { error } = await lookupThenJoin();
    expect(error).toBeNull();
    expect(
      readPaths().filter((p) => p.startsWith('quiz_attempt_ledger/'))
    ).toEqual([LEDGER]);
  });

  it('counts as zero when access is denied', async () => {
    failures[LEDGER] = 'permission-denied';
    const { error } = await lookupThenJoin();
    expect(error).toBeNull();
    expect(responseWrites()).toHaveLength(1);
  });

  it('fails the join on any other error, however the reads finish', async () => {
    failures[LEDGER] = 'unavailable';
    latencies[RESPONSE] = 900;
    const { error } = await lookupThenJoin();
    expect(error).toMatchObject({ code: 'unavailable' });
    expect(writes).toEqual([]);
  });

  it.each([
    ['no response and the ledger at the limit', null, 2, false],
    ['a submitted response behind the ledger', completed(), 2, false],
    [
      'a submitted response ahead of the ledger',
      completed({ completedAttempts: 2 }),
      1,
      false,
    ],
    ['both under the limit', completed(), 1, true],
  ])('goes by the higher count with %s', async (_, response, count, open) => {
    if (response) docs[RESPONSE] = response;
    docs[LEDGER] = { completedAttempts: count };
    const { error } = await lookupThenJoin();
    if (open) {
      expect(error).toBeNull();
      expect(responseWrites()).toHaveLength(1);
    } else {
      expect(error).toBeInstanceOf(AttemptLimitReachedError);
      expect(writes).toEqual([]);
    }
  });
});

describe('student work on the reused lookup', () => {
  const joinBothWays = async (over: Row, response: Row) => {
    const outcomes = [];
    for (const reuse of [false, true]) {
      docs[SESSION] = session(over);
      docs[RESPONSE] = response;
      writes = [];
      const { lookup, join, result } = setup();
      if (reuse) await lookup();
      const { error } = await join();
      outcomes.push({
        error,
        writes: writes.map(({ op, path, data }) => ({ op, path, data })),
        sessionId: result.current.session?.id,
        answers: docs[RESPONSE].answers,
      });
    }
    expect(outcomes[1]).toEqual(outcomes[0]);
    return outcomes[1];
  };

  it.each([
    ['a paused quiz', { status: 'paused' }],
    ['a closed quiz', { closeAt: NOW - 1000 }],
  ])('writes nothing over submitted work on %s', async (_, over) => {
    const out = await joinBothWays(over, completed());
    expect(out).toMatchObject({ error: null, writes: [], sessionId: 's1' });
  });

  it('keeps the answers of an unlocked attempt', async () => {
    const out = await joinBothWays({}, completed({ unlocked: true }));
    expect(out.writes).toHaveLength(1);
    expect(out.writes[0].data).not.toHaveProperty('answers');
    expect(out.answers).toEqual(completed().answers);
  });

  it('starts an open retake with the same patch', async () => {
    const out = await joinBothWays({}, completed());
    expect(out.writes).toHaveLength(1);
    expect(out.writes[0].data).toMatchObject({ status: 'joined' });
  });

  it('writes nothing over an attempt in progress', async () => {
    const out = await joinBothWays(
      {},
      completed({ status: 'in-progress', completedAttempts: 0 })
    );
    expect(out).toMatchObject({ error: null, writes: [] });
  });
});

describe('the PIN flow', () => {
  it('still looks up twice and reads the ledger after the response', async () => {
    setUser(user('anon-1', { isAnonymous: true }));
    docs[SESSION] = session({ rosterIds: ['r1'] });
    vi.mocked(httpsCallable).mockReturnValue((() =>
      Promise.resolve({ data: { matched: false } })) as never);
    const { lookup, join } = setup();
    await lookup();
    expect((await join('ABC123', '1234')).error).toBeNull();
    expect(times(SESSION)).toBe(2);
    expect(readPaths().some((p) => p.startsWith('quiz_attempt'))).toBe(false);
  });

  it('keeps the reads in order for a signed-in student who typed a PIN', async () => {
    const { join } = setup();
    await join('ABC123', '1234');
    const at = (path: string) => reads.find((r) => r.path === path)?.at ?? 0;
    expect(at(LEDGER) - at(RESPONSE)).toBe(LATENCY_MS);
  });
});

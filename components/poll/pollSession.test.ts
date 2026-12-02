import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { PollConfig } from '@/types';

const { mockSetDoc, mockDoc, mockGetDoc, mockDeleteDoc } = vi.hoisted(() => ({
  mockSetDoc: vi.fn(),
  mockDoc: vi.fn((..._args: unknown[]) => ({
    __path: _args.slice(1).join('/'),
  })),
  mockGetDoc: vi.fn(),
  mockDeleteDoc: vi.fn(),
}));

const { mockMint, mockResolve, mockClaim } = vi.hoisted(() => ({
  mockMint: vi.fn(),
  mockResolve: vi.fn(),
  mockClaim: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  functions: {},
  isAuthBypass: false,
}));
vi.mock('firebase/functions', () => ({
  httpsCallable: (_fns: unknown, name: string) =>
    ({ mintPollCodeV1: mockMint, claimPollCodeV1: mockClaim })[name] ??
    mockResolve,
}));
vi.mock('firebase/firestore', () => ({
  doc: mockDoc,
  setDoc: mockSetDoc,
  getDoc: mockGetDoc,
  deleteDoc: mockDeleteDoc,
}));

const mockGeneratePollCode = vi.fn(() => 'AAAAA');
vi.mock('@/utils/pollCode', async () => {
  const actual =
    await vi.importActual<typeof import('@/utils/pollCode')>(
      '@/utils/pollCode'
    );
  return { ...actual, generatePollCode: () => mockGeneratePollCode() };
});

import {
  makePollSessionId,
  aggregateVotes,
  toSessionQuestions,
  ensurePollJoinCode,
  lookupPollSessionByCode,
  startPollSession,
  isForeignPollCode,
  toSessionResultsState,
  stopPollSession,
  setSessionQuestionIndex,
  syncSessionResultsState,
  withStoppedSessionEnded,
} from './pollSession';

beforeEach(() => {
  vi.clearAllMocks();
  mockSetDoc.mockResolvedValue(undefined);
  mockGetDoc.mockResolvedValue({ exists: () => false });
  mockDeleteDoc.mockResolvedValue(undefined);
  mockGeneratePollCode.mockReturnValue('AAAAA');
  mockMint.mockImplementation(() =>
    Promise.resolve({ data: { code: mockGeneratePollCode() } })
  );
  mockResolve.mockResolvedValue({ data: { sessionId: null } });
  mockClaim.mockResolvedValue({ data: { claimed: true } });
});

describe('makePollSessionId', () => {
  it('joins teacher uid and poll session id with an underscore', () => {
    expect(makePollSessionId('teacher-1', 'K3F9Q')).toBe('teacher-1_K3F9Q');
  });
});

describe('aggregateVotes', () => {
  it('counts only the requested question’s votes', () => {
    const votes = [
      { id: '0_a', questionIndex: 0, optionIndex: 0 },
      { id: '0_b', questionIndex: 0, optionIndex: 2 },
      { id: '0_c', questionIndex: 0, optionIndex: 0 },
      { id: '1_a', questionIndex: 1, optionIndex: 1 },
    ];
    expect(aggregateVotes(votes, 0, 3)).toEqual([2, 0, 1]);
    expect(aggregateVotes(votes, 1, 3)).toEqual([0, 1, 0]);
  });

  it('ignores out-of-range / non-integer option indices', () => {
    const votes = [
      { id: '0_a', questionIndex: 0, optionIndex: 0 },
      { id: '0_b', questionIndex: 0, optionIndex: 5 },
      { id: '0_c', questionIndex: 0, optionIndex: -1 },
      { id: '0_d', questionIndex: 0, optionIndex: 1.5 },
    ];
    expect(aggregateVotes(votes, 0, 2)).toEqual([1, 0]);
  });

  it('counts a pre-multi-question vote doc against question 0', () => {
    const votes = [{ id: 'voter-1', optionIndex: 1 }];
    expect(aggregateVotes(votes, 0, 2)).toEqual([0, 1]);
    expect(aggregateVotes(votes, 1, 2)).toEqual([0, 0]);
  });

  it('counts a voter once when they hold both a legacy and a keyed doc', () => {
    const votes = [
      { id: 'voter-1', optionIndex: 0 },
      { id: '0_voter-1', questionIndex: 0, optionIndex: 1 },
    ];
    expect(aggregateVotes(votes, 0, 2)).toEqual([0, 1]);
  });
});

describe('toSessionQuestions', () => {
  it('strips vote counts from the participant-facing payload', () => {
    expect(
      toSessionQuestions([
        {
          id: 'q1',
          question: 'A?',
          options: [{ id: 'o1', label: 'Yes', votes: 7 }],
        },
      ])
    ).toEqual([
      { id: 'q1', question: 'A?', options: [{ id: 'o1', label: 'Yes' }] },
    ]);
  });
});

const baseConfig: PollConfig = {
  question: 'Q?',
  options: [
    { id: 'o1', label: 'A', votes: 0 },
    { id: 'o2', label: 'B', votes: 0 },
  ],
};

describe('ensurePollJoinCode', () => {
  it('mints a code and writes an inert session doc', async () => {
    const code = await ensurePollJoinCode(baseConfig, 'teacher-1');
    expect(code).toBe('AAAAA');
    expect(mockDoc).toHaveBeenCalledWith(
      {},
      'poll_sessions',
      'teacher-1_AAAAA'
    );
    expect(mockSetDoc).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        code: 'AAAAA',
        active: false,
        startedAt: null,
        optionCounts: [2],
        currentQuestionIndex: 0,
      }),
      { merge: true }
    );
  });

  it('is a no-op once a code exists', async () => {
    const config = { ...baseConfig, joinCode: 'K3F9Q' };
    expect(await ensurePollJoinCode(config, 'teacher-1')).toBeNull();
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('returns only the code, never a config the caller could stale-write', async () => {
    // Regression: returning `{ ...config, joinCode }` let a mint that resolved
    // after a concurrent edit revert that edit.
    const code = await ensurePollJoinCode(baseConfig, 'teacher-1');
    expect(typeof code).toBe('string');
  });

  it('uses the code the server mints, without reading pointers itself', async () => {
    mockMint.mockResolvedValueOnce({ data: { code: 'FREE1' } });
    expect(await ensurePollJoinCode(baseConfig, 'teacher-1')).toBe('FREE1');
    expect(mockGetDoc).not.toHaveBeenCalled();
  });

  it('never reads pointers itself when the server is unreachable', async () => {
    mockMint.mockRejectedValueOnce({ code: 'functions/unavailable' });
    await expect(ensurePollJoinCode(baseConfig, 'teacher-1')).rejects.toEqual({
      code: 'functions/unavailable',
    });
    expect(mockGetDoc).not.toHaveBeenCalled();
  });

  it('surfaces a refusal from the server', async () => {
    mockMint.mockRejectedValueOnce({ code: 'functions/permission-denied' });
    await expect(ensurePollJoinCode(baseConfig, 'teacher-1')).rejects.toEqual({
      code: 'functions/permission-denied',
    });
  });
});

describe('startPollSession', () => {
  it('keeps the reserved code on a first start so pre-shared links survive', async () => {
    const next = await startPollSession(
      { ...baseConfig, joinCode: 'K3F9Q' },
      'teacher-1',
      'fresh'
    );
    expect(next.joinCode).toBe('K3F9Q');
    expect(next.activePollSessionId).toBe('K3F9Q');
    expect(next.lastPollSessionId).toBeNull();
    expect(mockSetDoc).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        code: 'K3F9Q',
        active: true,
        startedAt: expect.any(Number) as unknown,
        optionCounts: [2],
      }),
      { merge: true }
    );
  });

  it('rotates the code when starting fresh after a previous session', async () => {
    mockGeneratePollCode.mockReturnValue('NEWCD');
    const next = await startPollSession(
      { ...baseConfig, joinCode: 'K3F9Q', lastPollSessionId: 'K3F9Q' },
      'teacher-1',
      'fresh'
    );
    expect(next.joinCode).toBe('NEWCD');
    expect(next.activePollSessionId).toBe('NEWCD');
    expect(next.lastPollSessionId).toBeNull();
    expect(mockSetDoc).toHaveBeenCalledWith(
      { __path: 'poll_sessions/teacher-1_K3F9Q' },
      expect.objectContaining({ questions: [], active: false }),
      { merge: true }
    );
  });

  it("leaves a Synced-board colleague's previous session alone on rotation", async () => {
    mockGeneratePollCode.mockReturnValue('NEWCD');
    await startPollSession(
      {
        ...baseConfig,
        joinCode: 'K3F9Q',
        lastPollSessionId: 'K3F9Q',
        lastPollSessionOwnerUid: 'teacher-2',
      },
      'teacher-1',
      'fresh'
    );
    const paths = mockSetDoc.mock.calls.map(
      (c) => (c[0] as { __path: string }).__path
    );
    expect(paths).toEqual(['poll_sessions/teacher-1_NEWCD']);
  });

  it('reuses the sticky code (and its votes) on resume', async () => {
    const next = await startPollSession(
      { ...baseConfig, joinCode: 'K3F9Q', lastPollSessionId: 'K3F9Q' },
      'teacher-1',
      'resume'
    );
    expect(next.joinCode).toBe('K3F9Q');
    expect(next.activePollSessionId).toBe('K3F9Q');
    expect(next.lastPollSessionId).toBe('K3F9Q');
  });

  it('claims a reused code on a shared board before opening the session', async () => {
    await startPollSession(
      { ...baseConfig, joinCode: 'K3F9Q', lastPollSessionId: 'K3F9Q' },
      'teacher-2',
      'resume',
      'share-1'
    );
    expect(mockClaim).toHaveBeenCalledWith({
      code: 'K3F9Q',
      shareId: 'share-1',
    });
    expect(mockClaim.mock.invocationCallOrder[0]).toBeLessThan(
      mockSetDoc.mock.invocationCallOrder[0]
    );
  });

  it('gets its own code, bound to the board, when the claim is refused', async () => {
    mockClaim.mockRejectedValueOnce({ code: 'functions/permission-denied' });
    mockMint.mockResolvedValueOnce({ data: { code: 'MINE1' } });
    const next = await startPollSession(
      { ...baseConfig, joinCode: 'K3F9Q', joinCodeOwnerUid: 'teacher-1' },
      'teacher-2',
      'resume',
      'share-1'
    );
    expect(mockMint).toHaveBeenCalledWith({ shareId: 'share-1' });
    expect(next.joinCode).toBe('MINE1');
    expect(next.joinCodeOwnerUid).toBe('teacher-2');
    expect(next.activePollSessionId).toBe('MINE1');
    expect(next.lastPollSessionId).toBeNull();
  });

  it('still starts on the same code when the claim call fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockClaim.mockRejectedValueOnce({ code: 'functions/unavailable' });
    const next = await startPollSession(
      { ...baseConfig, joinCode: 'K3F9Q' },
      'teacher-2',
      'fresh',
      'share-1'
    );
    expect(next.activePollSessionId).toBe('K3F9Q');
    expect(mockMint).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('asks the server to bind the code when this teacher ran the last session', async () => {
    const next = await startPollSession(
      {
        ...baseConfig,
        joinCode: 'K3F9Q',
        lastPollSessionId: 'K3F9Q',
        lastPollSessionOwnerUid: 'teacher-1',
      },
      'teacher-1',
      'resume',
      'share-1'
    );
    expect(mockClaim).toHaveBeenCalledWith({
      code: 'K3F9Q',
      shareId: 'share-1',
    });
    expect(next.joinCode).toBe('K3F9Q');
  });

  it('claims nothing for a new code or off a shared board', async () => {
    await startPollSession(baseConfig, 'teacher-1', 'fresh', 'share-1');
    await startPollSession(
      { ...baseConfig, joinCode: 'K3F9Q' },
      'teacher-1',
      'resume'
    );
    expect(mockClaim).not.toHaveBeenCalled();
  });

  it('writes one optionCount entry per question', async () => {
    await startPollSession(
      {
        joinCode: 'K3F9Q',
        currentQuestionIndex: 1,
        questions: [
          {
            id: 'q1',
            question: 'A?',
            options: [
              { id: 'o1', label: 'A', votes: 0 },
              { id: 'o2', label: 'B', votes: 0 },
            ],
          },
          {
            id: 'q2',
            question: 'B?',
            options: [{ id: 'o3', label: 'C', votes: 0 }],
          },
        ],
      },
      'teacher-1',
      'resume'
    );
    expect(mockSetDoc).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        optionCounts: [2, 1],
        currentQuestionIndex: 1,
      }),
      { merge: true }
    );
  });
});

describe('isForeignPollCode', () => {
  const mine = { joinCode: 'A', joinCodeOwnerUid: 't1' } as PollConfig;

  it('is true only for another teacher’s code off a live share', () => {
    expect(isForeignPollCode(mine, 't2')).toBe(true);
    expect(isForeignPollCode(mine, 't1')).toBe(false);
    expect(isForeignPollCode(mine, 't2', 'share-1')).toBe(false);
    expect(isForeignPollCode({ joinCode: 'A' }, 't2')).toBe(false);
    expect(
      isForeignPollCode({ ...mine, lastPollSessionOwnerUid: 't2' }, 't2')
    ).toBe(false);
    expect(
      isForeignPollCode({ ...mine, activePollSessionOwnerUid: 't2' }, 't2')
    ).toBe(false);
  });
});

describe('startPollSession code ownership', () => {
  const stale = {
    ...baseConfig,
    joinCode: 'OTHER',
    joinCodeOwnerUid: 'teacher-1',
    revealedQuestionIds: ['q1'],
    lockedQuestionIds: ['q1'],
    answerShownQuestionIds: ['q1'],
    hiddenResponses: ['x'],
  } as unknown as PollConfig;

  it('mints its own code on a copied board and leaves the original session alone', async () => {
    mockMint.mockResolvedValueOnce({ data: { code: 'MINE1' } });
    const next = await startPollSession(
      { ...stale, lastPollSessionId: 'OTHER' },
      'teacher-2',
      'resume'
    );
    expect(next).toMatchObject({
      joinCode: 'MINE1',
      joinCodeOwnerUid: 'teacher-2',
      activePollSessionId: 'MINE1',
      lastPollSessionId: null,
      revealedQuestionIds: [],
      lockedQuestionIds: [],
      answerShownQuestionIds: [],
      hiddenResponses: [],
    });
    expect(mockMint).toHaveBeenCalledTimes(1);
    expect(mockClaim).not.toHaveBeenCalled();
    expect(mockSetDoc).not.toHaveBeenCalledWith(
      { __path: 'poll_sessions/teacher-1_OTHER' },
      expect.anything(),
      expect.anything()
    );
    expect(mockSetDoc).not.toHaveBeenCalledWith(
      { __path: 'poll_sessions/teacher-2_OTHER' },
      expect.anything(),
      expect.anything()
    );
  });

  it('mints its own code on a copy whose code was only reserved', async () => {
    mockMint.mockResolvedValueOnce({ data: { code: 'MINE1' } });
    const next = await startPollSession(stale, 'teacher-2', 'resume');
    expect(next.joinCode).toBe('MINE1');
    expect(next.joinCodeOwnerUid).toBe('teacher-2');
  });

  it('keeps the minter on their own ex-shared board even when a co-teacher ran the last session', async () => {
    const next = await startPollSession(
      {
        ...stale,
        joinCodeOwnerUid: 'teacher-1',
        lastPollSessionId: 'OTHER',
        lastPollSessionOwnerUid: 'teacher-2',
      },
      'teacher-1',
      'resume'
    );
    expect(mockMint).not.toHaveBeenCalled();
    expect(next).toMatchObject({
      joinCode: 'OTHER',
      joinCodeOwnerUid: 'teacher-1',
      lastPollSessionId: 'OTHER',
    });
  });

  it('lets a co-teacher resume their own session after the share ends', async () => {
    const next = await startPollSession(
      {
        ...stale,
        lastPollSessionId: 'OTHER',
        lastPollSessionOwnerUid: 'teacher-2',
      },
      'teacher-2',
      'resume'
    );
    expect(mockMint).not.toHaveBeenCalled();
    expect(next).toMatchObject({
      joinCode: 'OTHER',
      lastPollSessionId: 'OTHER',
    });
  });

  it('stamps a legacy code its own teacher reuses on their board', async () => {
    const { joinCodeOwnerUid: _owner, ...legacy } = stale;
    const next = await startPollSession(
      {
        ...legacy,
        lastPollSessionId: 'OTHER',
        lastPollSessionOwnerUid: 'teacher-1',
      },
      'teacher-1',
      'resume'
    );
    expect(mockMint).not.toHaveBeenCalled();
    expect(next.joinCodeOwnerUid).toBe('teacher-1');
  });

  it('reuses a legacy code with no recorded owner', async () => {
    const { joinCodeOwnerUid: _owner, ...legacy } = stale;
    const next = await startPollSession(legacy, 'teacher-2', 'resume');
    expect(mockMint).not.toHaveBeenCalled();
    expect(next.joinCode).toBe('OTHER');
    expect(next.joinCodeOwnerUid).toBeUndefined();
  });

  it("keeps another minter's code on a live shared board", async () => {
    const next = await startPollSession(
      stale,
      'teacher-2',
      'resume',
      'share-1'
    );
    expect(mockMint).not.toHaveBeenCalled();
    expect(next.joinCode).toBe('OTHER');
  });

  it('records the minter when a start mints a code', async () => {
    const next = await startPollSession(baseConfig, 'teacher-1', 'fresh');
    expect(next.joinCodeOwnerUid).toBe('teacher-1');
  });

  it('records the minter when a fresh start rotates the code', async () => {
    const next = await startPollSession(
      {
        ...baseConfig,
        joinCode: 'K3F9Q',
        joinCodeOwnerUid: 'teacher-1',
        lastPollSessionId: 'K3F9Q',
      },
      'teacher-1',
      'fresh'
    );
    expect(next.joinCode).toBe('AAAAA');
    expect(next.joinCodeOwnerUid).toBe('teacher-1');
  });
});

describe('stopPollSession', () => {
  it('remembers who ran a shared board session after it stops', async () => {
    const next = await stopPollSession(
      {
        ...baseConfig,
        joinCode: 'K3F9Q',
        activePollSessionId: 'K3F9Q',
        activePollSessionOwnerUid: 'colleague',
      },
      'colleague'
    );
    expect(next.activePollSessionOwnerUid).toBeNull();
    expect(next.lastPollSessionOwnerUid).toBe('colleague');
  });

  it('closes the session and parks the id for resume', async () => {
    const next = await stopPollSession(
      { ...baseConfig, joinCode: 'K3F9Q', activePollSessionId: 'K3F9Q' },
      'teacher-1'
    );
    expect(next.activePollSessionId).toBeNull();
    expect(next.lastPollSessionId).toBe('K3F9Q');
    expect(mockDoc).toHaveBeenCalledWith(
      {},
      'poll_sessions',
      'teacher-1_K3F9Q'
    );
    expect(mockSetDoc).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ active: false }),
      { merge: true }
    );
  });
});

describe('lookupPollSessionByCode', () => {
  const sessionSnap = {
    exists: () => true,
    id: 'teacher-1_K3F9Q',
    data: () => ({ code: 'K3F9Q', active: true }),
  };
  const joined = { data: { sessionId: 'teacher-1_K3F9Q', voterId: 'v1' } };

  it('returns null for an empty or unmatched code', async () => {
    vi.useFakeTimers();
    try {
      expect(await lookupPollSessionByCode('   ')).toBeNull();
      const lookup = lookupPollSessionByCode('K3F9Q');
      await vi.runAllTimersAsync();
      expect(await lookup).toBeNull();
      expect(mockResolve).toHaveBeenCalledTimes(3);
      expect(mockGetDoc).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries a pointer the server has not written yet', async () => {
    vi.useFakeTimers();
    try {
      mockResolve
        .mockResolvedValueOnce({ data: { sessionId: null } })
        .mockResolvedValueOnce(joined);
      mockGetDoc.mockResolvedValueOnce(sessionSnap);
      const lookup = lookupPollSessionByCode('K3F9Q');
      await vi.runAllTimersAsync();
      expect(await lookup).toMatchObject({
        sessionId: 'teacher-1_K3F9Q',
        voterId: 'v1',
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries a failed call and never reads a pointer itself', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      mockResolve
        .mockRejectedValueOnce({ code: 'functions/unavailable' })
        .mockResolvedValueOnce(joined);
      mockGetDoc.mockResolvedValueOnce(sessionSnap);
      const lookup = lookupPollSessionByCode('K3F9Q');
      await vi.runAllTimersAsync();
      expect((await lookup)?.sessionId).toBe('teacher-1_K3F9Q');
      expect(mockDoc).not.toHaveBeenCalledWith({}, 'poll_codes', 'K3F9Q');
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('keeps going without a voter id from an older server', async () => {
    mockResolve.mockResolvedValueOnce({
      data: { sessionId: 'teacher-1_K3F9Q' },
    });
    mockGetDoc.mockResolvedValueOnce(sessionSnap);
    expect(await lookupPollSessionByCode('K3F9Q')).toMatchObject({
      sessionId: 'teacher-1_K3F9Q',
      voterId: '',
    });
  });

  it('gives up when the server never answers', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      mockResolve.mockRejectedValue({ code: 'functions/internal' });
      const lookup = lookupPollSessionByCode('K3F9Q');
      await vi.runAllTimersAsync();
      expect(await lookup).toBeNull();
      expect(mockGetDoc).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('resolves the normalized code on the server, then reads one session doc', async () => {
    mockResolve.mockResolvedValueOnce(joined);
    mockGetDoc.mockResolvedValueOnce(sessionSnap);
    const found = await lookupPollSessionByCode(' k3f-9q ');
    expect(mockResolve).toHaveBeenCalledWith({ code: 'K3F9Q' });
    expect(mockDoc).toHaveBeenCalledWith(
      {},
      'poll_sessions',
      'teacher-1_K3F9Q'
    );
    expect(found).toMatchObject({
      sessionId: 'teacher-1_K3F9Q',
      voterId: 'v1',
    });
  });
});

describe('setSessionQuestionIndex', () => {
  it('pushes the cursor onto the session doc', async () => {
    await setSessionQuestionIndex('teacher-1', 'K3F9Q', 2);
    expect(mockSetDoc).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ currentQuestionIndex: 2 }),
      { merge: true }
    );
  });
});

describe('toSessionResultsState', () => {
  const config: PollConfig = {
    questions: [
      { id: 'q1', question: 'A?', options: [] },
      { id: 'q2', question: 'B?', options: [] },
    ],
    hideResults: true,
    revealedQuestionIds: ['q2', 'gone'],
    lockedQuestionIds: ['q1'],
  };

  it('maps question ids to the indexes the rules check', () => {
    expect(toSessionResultsState(config)).toEqual({
      hideResults: true,
      revealedQuestions: [1],
      lockedQuestions: [0],
      shownAnswers: [],
    });
  });

  it('defaults to visible and unlocked', () => {
    expect(toSessionResultsState({ questions: config.questions })).toEqual({
      hideResults: false,
      revealedQuestions: [],
      lockedQuestions: [],
      shownAnswers: [],
    });
  });
});

describe('syncSessionResultsState', () => {
  const config: PollConfig = {
    questions: [{ id: 'q1', question: 'A?', options: [] }],
    hideResults: true,
    lockedQuestionIds: ['q1'],
  };

  beforeEach(() => mockSetDoc.mockClear());

  it('syncs hide and lock', async () => {
    await syncSessionResultsState('teacher-1', 'K3F9Q', config);
    expect(mockSetDoc).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ hideResults: true, lockedQuestions: [0] }),
      { merge: true }
    );
  });
});

describe('startPollSession results state', () => {
  const hidden: PollConfig = {
    ...baseConfig,
    joinCode: 'K3F9Q',
    lastPollSessionId: 'K3F9Q',
    hideResults: true,
    revealedQuestionIds: ['q-1'],
    lockedQuestionIds: ['q-1'],
  };
  const written = () =>
    mockSetDoc.mock.calls
      .map((call) => call[1] as Record<string, unknown>)
      .reverse()
      .find((data) => 'revealedQuestions' in data);

  it('resume keeps reveals and locks', async () => {
    const next = await startPollSession(hidden, 'teacher-1', 'resume');
    expect(next.lockedQuestionIds).toEqual(hidden.lockedQuestionIds);
    expect(written()).toMatchObject({
      hideResults: true,
      revealedQuestions: [0],
      lockedQuestions: [0],
    });
  });

  it('fresh clears reveals and locks', async () => {
    const next = await startPollSession(hidden, 'teacher-1', 'fresh');
    expect(next.revealedQuestionIds).toEqual([]);
    expect(next.lockedQuestionIds).toEqual([]);
    expect(written()).toMatchObject({
      revealedQuestions: [],
      lockedQuestions: [],
    });
  });
});

describe('toSessionResultsState shown answers', () => {
  const config: PollConfig = {
    questions: [
      {
        id: 'q1',
        question: 'A?',
        options: [
          { id: 'a', label: 'A', votes: 0 },
          { id: 'b', label: 'B', votes: 0, correct: true },
        ],
      },
      {
        id: 'q2',
        question: 'B?',
        options: [{ id: 'c', label: 'C', votes: 0, correct: true }],
      },
    ],
  };

  it('writes no answers until a question is shown', () => {
    expect(toSessionResultsState(config).shownAnswers).toEqual([]);
  });

  it('writes only shown questions as question:option id keys', () => {
    expect(
      toSessionResultsState({ ...config, answerShownQuestionIds: ['q1'] })
        .shownAnswers
    ).toEqual(['q1:b']);
  });

  it('keeps correct flags out of the session questions', () => {
    expect(
      JSON.stringify(toSessionQuestions(config.questions ?? []))
    ).not.toContain('correct');
  });

  it('keeps a rating scale and its end labels on the session question', () => {
    const [q] = toSessionQuestions([
      {
        id: 'q-scale',
        question: 'How sure?',
        kind: 'scale',
        scaleLow: 'Not sure',
        options: [{ id: 'a', label: '1', votes: 2 }],
      },
    ]);
    expect(q).toEqual({
      id: 'q-scale',
      question: 'How sure?',
      kind: 'scale',
      scaleLow: 'Not sure',
      scaleHigh: '',
      options: [{ id: 'a', label: '1' }],
    });
  });
});

describe('word cloud and open response sessions', () => {
  it('lists text questions for the rules', async () => {
    const config: PollConfig = {
      joinCode: 'K3F9Q',
      questions: [
        {
          id: 'q1',
          question: 'Pick',
          options: [{ id: 'a', label: 'A', votes: 0 }],
        },
        { id: 'q2', question: 'One word?', kind: 'words', options: [] },
        { id: 'q3', question: 'Why?', kind: 'text', options: [] },
      ],
    };
    await startPollSession(config, 'teacher-1', 'resume');
    expect(mockSetDoc).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        optionCounts: [1, 0, 0],
        textQuestions: [1, 2],
      }),
      { merge: true }
    );
  });

  it('leaves typed answers out of option tallies', () => {
    expect(
      aggregateVotes(
        [
          { id: '0_a', questionIndex: 0, text: 'hello' },
          { id: '0_b', questionIndex: 0, optionIndex: 1 },
        ],
        0,
        2
      )
    ).toEqual([0, 1]);
  });
});

describe('withStoppedSessionEnded', () => {
  it('drops a stopped session and its code so Start mints a new one', () => {
    expect(
      withStoppedSessionEnded({
        ...baseConfig,
        joinCode: 'K3F9Q',
        lastPollSessionId: 'K3F9Q',
        lastPollSessionOwnerUid: 'teacher-1',
      })
    ).toMatchObject({
      joinCode: null,
      joinCodeOwnerUid: null,
      lastPollSessionId: null,
      lastPollSessionOwnerUid: null,
    });
  });

  it('leaves a live session alone', () => {
    const live = {
      ...baseConfig,
      joinCode: 'K3F9Q',
      activePollSessionId: 'K3F9Q',
      lastPollSessionId: 'K3F9Q',
    };
    expect(withStoppedSessionEnded(live)).toBe(live);
  });
});

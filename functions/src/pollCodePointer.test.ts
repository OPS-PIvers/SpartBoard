import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: (_opts: unknown, handler: unknown) => handler,
}));

import { codeOfSessionId, handlePollSessionWrite } from './pollCodePointer';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

type Db = Parameters<typeof handlePollSessionWrite>[0];

const change = (after: StubData | undefined) => ({
  before: { exists: false, data: () => undefined },
  after: { exists: !!after, data: () => after },
});

const live = (uid: string, over: StubData = {}): StubData => ({
  teacherUid: uid,
  code: 'ABCDE',
  questions: [{ id: 'q1' }],
  active: true,
  updatedAt: 10,
  ...over,
});

const run = async (
  seed: Record<string, StubData>,
  id: string,
  after?: StubData
) => {
  const stored = after ? { [`poll_sessions/${id}`]: after } : {};
  const stub = makeStubFirestore({ ...stored, ...seed });
  await handlePollSessionWrite(stub.db as unknown as Db, id, change(after));
  return stub.store.get('poll_codes/ABCDE');
};

describe('pollCodePointer', () => {
  it('reads the code from the session id', () => {
    expect(codeOfSessionId('t1_ABCDE')).toBe('ABCDE');
    expect(codeOfSessionId('ABCDE')).toBeNull();
    expect(codeOfSessionId('t1_bad code')).toBeNull();
  });

  it('points a reserved code at its session, whichever client wrote it', async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': {
          sessionId: 't1_ABCDE',
          teacherUid: 't1',
          reservedAt: 1,
        },
      },
      't1_ABCDE',
      live('t1', { active: false })
    );
    expect(ptr).toMatchObject({ sessionId: 't1_ABCDE', teacherUid: 't1' });
  });

  it('never starts a pointer for a code that was not minted (security #9)', async () => {
    const ptr = await run({}, 't1_ABCDE', live('t1'));
    expect(ptr).toBeUndefined();
  });

  it("moves a reserved code to a Synced-board member's live session", async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': {
          sessionId: 'tA_ABCDE',
          teacherUid: 'tA',
          memberUids: ['tA', 'tB'],
        },
        'poll_sessions/tA_ABCDE': live('tA', { active: false }),
      },
      'tB_ABCDE',
      live('tB')
    );
    expect(ptr).toMatchObject({
      sessionId: 'tB_ABCDE',
      teacherUid: 'tB',
      memberUids: ['tA', 'tB'],
    });
  });

  it('keeps the board a code is bound to as it moves and parks', async () => {
    const moved = await run(
      {
        'poll_codes/ABCDE': {
          sessionId: 'tA_ABCDE',
          teacherUid: 'tA',
          memberUids: ['tA', 'tB'],
          shareId: 'sb1',
        },
        'poll_sessions/tA_ABCDE': live('tA', { active: false }),
      },
      'tB_ABCDE',
      live('tB')
    );
    expect(moved?.shareId).toBe('sb1');
    const parked = await run(
      {
        'poll_codes/ABCDE': {
          sessionId: 't1_ABCDE',
          teacherUid: 't1',
          shareId: '',
        },
      },
      't1_ABCDE',
      live('t1', { active: false, questions: [] })
    );
    expect(parked?.sessionId).toBeUndefined();
    expect(parked?.shareId).toBe('');
  });

  it('moves the code back to its first holder after a colleague ran it', async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': {
          sessionId: 'tB_ABCDE',
          teacherUid: 'tB',
          memberUids: ['tA', 'tB'],
        },
        'poll_sessions/tB_ABCDE': live('tB', { active: false }),
      },
      'tA_ABCDE',
      live('tA')
    );
    expect(ptr).toMatchObject({ sessionId: 'tA_ABCDE', teacherUid: 'tA' });
  });

  it("never moves an idle teacher's code to a teacher the server has not checked", async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': {
          sessionId: 'tA_ABCDE',
          teacherUid: 'tA',
          updatedAt: Date.now(),
        },
        'poll_sessions/tA_ABCDE': live('tA', { active: false }),
      },
      'tX_ABCDE',
      live('tX', { updatedAt: 99 })
    );
    expect(ptr).toMatchObject({ sessionId: 'tA_ABCDE', teacherUid: 'tA' });
  });

  it("keeps a fresh reservation from another teacher's session", async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': {
          sessionId: 'tA_ABCDE',
          teacherUid: 'tA',
          reservedAt: Date.now(),
        },
      },
      'tX_ABCDE',
      live('tX')
    );
    expect(ptr).toMatchObject({ sessionId: 'tA_ABCDE' });
  });

  it('lets any teacher take a reservation whose session never appeared', async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': {
          sessionId: 'tA_ABCDE',
          teacherUid: 'tA',
          reservedAt: Date.now() - 16 * 60 * 1000,
        },
      },
      'tX_ABCDE',
      live('tX')
    );
    expect(ptr).toMatchObject({ sessionId: 'tX_ABCDE', teacherUid: 'tX' });
    expect(ptr).not.toHaveProperty('memberUids');
  });

  it("never takes a code from another teacher's live session", async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': { sessionId: 'tA_ABCDE', teacherUid: 'tA' },
        'poll_sessions/tA_ABCDE': live('tA'),
      },
      'tB_ABCDE',
      live('tB', { updatedAt: 99 })
    );
    expect(ptr).toMatchObject({ sessionId: 'tA_ABCDE' });
  });

  it('ignores a session whose code field disagrees with its id', async () => {
    const ptr = await run({}, 'tB_ZZZZZ', live('tB', { code: 'ABCDE' }));
    expect(ptr).toBeUndefined();
  });

  it('parks the pointer when its session is retired', async () => {
    const ptr = await run(
      { 'poll_codes/ABCDE': { sessionId: 't1_ABCDE', teacherUid: 't1' } },
      't1_ABCDE',
      live('t1', { active: false, questions: [] })
    );
    expect(ptr?.sessionId).toBeUndefined();
    expect(ptr?.teacherUid).toBe('t1');
  });

  it('reopens a parked code for its own teacher only', async () => {
    const parkedPtr = { teacherUid: 't1', updatedAt: 1 };
    const mine = await run(
      { 'poll_codes/ABCDE': parkedPtr },
      't1_ABCDE',
      live('t1')
    );
    expect(mine?.sessionId).toBe('t1_ABCDE');
    const other = await run(
      { 'poll_codes/ABCDE': parkedPtr },
      't2_ABCDE',
      live('t2')
    );
    expect(other?.sessionId).toBeUndefined();
  });

  it('hands the code to a live rival when the holder retires', async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': {
          sessionId: 'tA_ABCDE',
          teacherUid: 'tA',
          memberUids: ['tB'],
        },
        'poll_sessions/tA_ABCDE': live('tA', { active: false, questions: [] }),
        'poll_sessions/tB_ABCDE': live('tB'),
      },
      'tA_ABCDE'
    );
    expect(ptr).toMatchObject({ sessionId: 'tB_ABCDE', teacherUid: 'tB' });
  });

  it('hands the code to a live rival when the holder goes inactive', async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': {
          sessionId: 'tA_ABCDE',
          teacherUid: 'tA',
          memberUids: ['tB'],
        },
        'poll_sessions/tA_ABCDE': live('tA', { active: false }),
        'poll_sessions/tB_ABCDE': live('tB'),
      },
      'tA_ABCDE'
    );
    expect(ptr).toMatchObject({ sessionId: 'tB_ABCDE' });
  });

  it('never hands the code to a live rival the server has not checked', async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': { sessionId: 'tA_ABCDE', teacherUid: 'tA' },
        'poll_sessions/tA_ABCDE': live('tA', { active: false, questions: [] }),
        'poll_sessions/tX_ABCDE': live('tX'),
      },
      'tA_ABCDE'
    );
    expect(ptr?.sessionId).toBeUndefined();
  });

  it('keeps the pointer on an active holder', async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': { sessionId: 'tA_ABCDE', teacherUid: 'tA' },
        'poll_sessions/tA_ABCDE': live('tA'),
        'poll_sessions/tB_ABCDE': live('tB', { updatedAt: 99 }),
      },
      'tA_ABCDE'
    );
    expect(ptr).toMatchObject({ sessionId: 'tA_ABCDE' });
  });

  it('skips retired and other-code rivals, and clears when none are left', async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': { sessionId: 'tA_ABCDE', teacherUid: 'tA' },
        'poll_sessions/tA_ABCDE': live('tA', { active: false, questions: [] }),
        'poll_sessions/tB_ABCDE': live('tB', { active: false, questions: [] }),
        'poll_sessions/tC_ZZZZZ': live('tC', { code: 'ABCDE' }),
      },
      'tA_ABCDE'
    );
    expect(ptr?.sessionId).toBeUndefined();
  });

  it('decides from the stored session, not a stale event', async () => {
    const stub = makeStubFirestore({
      'poll_sessions/t1_ABCDE': live('t1', { active: false, questions: [] }),
    });
    await handlePollSessionWrite(
      stub.db as unknown as Db,
      't1_ABCDE',
      change(live('t1'))
    );
    expect(stub.store.get('poll_codes/ABCDE')).toBeUndefined();
  });

  it('keeps an inactive holder on a tie with an inactive rival', async () => {
    const ptr = await run(
      {
        'poll_codes/ABCDE': { sessionId: 'tB_ABCDE', teacherUid: 'tB' },
        'poll_sessions/tA_ABCDE': live('tA', { active: false }),
      },
      'tB_ABCDE',
      live('tB', { active: false })
    );
    expect(ptr).toMatchObject({ sessionId: 'tB_ABCDE' });
  });

  describe('the session voter salt', () => {
    const SALT = 'poll_voter_salts/t1_ABCDE';
    const edit = async (
      before: StubData | undefined,
      after: StubData | undefined
    ) => {
      const stub = makeStubFirestore({
        [SALT]: { salt: 'x' },
        ...(after ? { 'poll_sessions/t1_ABCDE': after } : {}),
      });
      await handlePollSessionWrite(stub.db as unknown as Db, 't1_ABCDE', {
        before: { exists: !!before, data: () => before },
        after: { exists: !!after, data: () => after },
      });
      return stub.has(SALT);
    };

    it('goes when the session is deleted or retired', async () => {
      expect(await edit(live('t1'), undefined)).toBe(false);
      expect(
        await edit(live('t1'), live('t1', { active: false, questions: [] }))
      ).toBe(false);
    });

    it('stays while a stopped session can still be resumed, so a device keeps its voter id', async () => {
      expect(await edit(live('t1'), live('t1', { active: false }))).toBe(true);
      expect(await edit(live('t1'), live('t1'))).toBe(true);
    });
  });

  describe('the votes of a resumed session', () => {
    const SESSION = 'poll_sessions/t1_ABCDE';
    const SALT = 'poll_voter_salts/t1_ABCDE';
    const retired = live('t1', { active: false, questions: [] });
    const stopped = live('t1', { active: false });

    const resume = async (
      before: StubData | undefined,
      seed: Record<string, StubData>
    ) => {
      const stub = makeStubFirestore({
        [SESSION]: live('t1'),
        'poll_codes/ABCDE': { teacherUid: 't1', updatedAt: 1 },
        ...seed,
      });
      await handlePollSessionWrite(stub.db as unknown as Db, 't1_ABCDE', {
        before: { exists: !!before, data: () => before },
        after: { exists: true, data: () => live('t1') },
      });
      return stub;
    };

    const votesOn = (
      stub: ReturnType<typeof makeStubFirestore>,
      questionIndex: number
    ) =>
      Array.from(stub.store.keys()).filter((p) =>
        p.startsWith(`${SESSION}/votes/${questionIndex}_`)
      );

    it('counts a rejoining student once after a retired session is resumed', async () => {
      const stub = await resume(retired, {
        [`${SESSION}/votes/0_oldVoterOfAva`]: {
          questionIndex: 0,
          optionIndex: 1,
        },
        [`${SESSION}/votes/1_oldVoterOfAva`]: {
          questionIndex: 1,
          optionIndex: 0,
        },
      });
      expect(votesOn(stub, 0)).toEqual([]);
      expect(votesOn(stub, 1)).toEqual([]);
      await stub.db
        .collection('poll_sessions')
        .doc('t1_ABCDE')
        .collection('votes')
        .doc('0_newVoterOfAva')
        .set({ questionIndex: 0, optionIndex: 1 });
      expect(votesOn(stub, 0)).toEqual([`${SESSION}/votes/0_newVoterOfAva`]);
      expect(stub.store.get('poll_codes/ABCDE')).toMatchObject({
        sessionId: 't1_ABCDE',
      });
    });

    it('clears every page of votes', async () => {
      const seed: Record<string, StubData> = {};
      for (let i = 0; i < 450; i++)
        seed[`${SESSION}/votes/0_voter${i}`] = {
          questionIndex: 0,
          optionIndex: 0,
        };
      const stub = await resume(undefined, seed);
      expect(votesOn(stub, 0)).toEqual([]);
    });

    it('keeps the votes of a stopped session that is resumed', async () => {
      const stub = await resume(stopped, {
        [SALT]: { salt: 'x' },
        [`${SESSION}/votes/0_voterOfAva`]: { questionIndex: 0, optionIndex: 1 },
      });
      expect(votesOn(stub, 0)).toEqual([`${SESSION}/votes/0_voterOfAva`]);
    });

    it('keeps the votes of a stopped session that never had a salt', async () => {
      const stub = await resume(stopped, {
        [`${SESSION}/votes/0_voterOfAva`]: { questionIndex: 0, optionIndex: 1 },
      });
      expect(votesOn(stub, 0)).toEqual([`${SESSION}/votes/0_voterOfAva`]);
    });

    it('keeps votes cast under the new salt when the resume event arrives again', async () => {
      const stub = await resume(retired, {
        [SALT]: { salt: 'new' },
        [`${SESSION}/votes/0_newVoterOfAva`]: {
          questionIndex: 0,
          optionIndex: 1,
        },
      });
      expect(votesOn(stub, 0)).toEqual([`${SESSION}/votes/0_newVoterOfAva`]);
    });

    it('leaves the votes alone while a live session is retired', async () => {
      const stub = await resume(live('t1'), {
        [SESSION]: retired,
        [`${SESSION}/votes/0_voterOfAva`]: { questionIndex: 0, optionIndex: 1 },
      });
      expect(votesOn(stub, 0)).toEqual([`${SESSION}/votes/0_voterOfAva`]);
    });

    it('leaves the votes and joins alone while a retired session stays retired', async () => {
      const stub = await resume(retired, {
        [SESSION]: retired,
        [`${SESSION}/votes/0_voterOfAva`]: { questionIndex: 0, optionIndex: 1 },
        'poll_joins/t1_ABCDE__ava': { sessionId: 't1_ABCDE', voterId: 'old' },
      });
      expect(votesOn(stub, 0)).toEqual([`${SESSION}/votes/0_voterOfAva`]);
      expect(stub.has('poll_joins/t1_ABCDE__ava')).toBe(true);
    });

    it("drops the session's joins so open phones rejoin with a new voter id", async () => {
      const stub = await resume(retired, {
        'poll_joins/t1_ABCDE__ava': { sessionId: 't1_ABCDE', voterId: 'old' },
        'poll_joins/t1_ABCDE__ben': { sessionId: 't1_ABCDE', voterId: 'old2' },
        'poll_joins/t2_FGHJK__ava': { sessionId: 't2_FGHJK', voterId: 'other' },
      });
      expect(stub.has('poll_joins/t1_ABCDE__ava')).toBe(false);
      expect(stub.has('poll_joins/t1_ABCDE__ben')).toBe(false);
      expect(stub.has('poll_joins/t2_FGHJK__ava')).toBe(true);
    });

    it('keeps the joins of a stopped session that is resumed', async () => {
      const stub = await resume(stopped, {
        [SALT]: { salt: 'x' },
        'poll_joins/t1_ABCDE__ava': { sessionId: 't1_ABCDE', voterId: 'v' },
      });
      expect(stub.has('poll_joins/t1_ABCDE__ava')).toBe(true);
    });

    it('finishes the clear on redelivery after a page fails, counting each student once', async () => {
      const seed: Record<string, StubData> = {
        [SESSION]: live('t1'),
        'poll_codes/ABCDE': { teacherUid: 't1', updatedAt: 1 },
      };
      for (let i = 0; i < 450; i++)
        seed[`${SESSION}/votes/0_oldVoter${i}`] = {
          questionIndex: 0,
          optionIndex: 0,
        };
      const stub = makeStubFirestore(seed);
      let voteDeletes = 0;
      stub.hooks.beforeWrite = (op, path) => {
        if (op !== 'delete' || !path.startsWith(`${SESSION}/votes/`)) return;
        voteDeletes += 1;
        if (voteDeletes === 401) throw new Error('commit failed');
      };
      const event = {
        before: { exists: true, data: () => retired },
        after: { exists: true, data: () => live('t1') },
      };
      await expect(
        handlePollSessionWrite(stub.db as unknown as Db, 't1_ABCDE', event)
      ).rejects.toThrow('commit failed');
      expect(votesOn(stub, 0).length).toBeGreaterThan(0);
      expect(stub.store.get('poll_codes/ABCDE')?.sessionId).toBeUndefined();

      await handlePollSessionWrite(stub.db as unknown as Db, 't1_ABCDE', event);
      expect(votesOn(stub, 0)).toEqual([]);
      expect(stub.store.get('poll_codes/ABCDE')).toMatchObject({
        sessionId: 't1_ABCDE',
      });
      await stub.db
        .collection('poll_sessions')
        .doc('t1_ABCDE')
        .collection('votes')
        .doc('0_newVoter0')
        .set({ questionIndex: 0, optionIndex: 0 });
      expect(votesOn(stub, 0)).toEqual([`${SESSION}/votes/0_newVoter0`]);
    });
  });
});

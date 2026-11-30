import { describe, it, expect } from 'vitest';
import {
  handleControlSubAssignment,
  controlPatches,
  type ControlSubAssignmentInput,
} from './subControlAssignment';
import type { SubShareCaller } from './subShareAccess';
import * as admin from './firebaseAdmin';

const NOW = 1_700_000_000_000;
const HOST = 'teacher-uid-1';
const SHARE = 'share-1';
const SESSION = 'session-1';

const SUB: SubShareCaller = {
  uid: 'sub-uid-1',
  email: 'Sub@orono.k12.mn.us',
  emailVerified: true,
  anonymous: false,
  studentRole: false,
};

const stamped = (over: Record<string, unknown> = {}) => ({
  teacherUid: HOST,
  launchedBy: { uid: SUB.uid, email: 'sub@orono.k12.mn.us', shareId: SHARE },
  subMonitorUids: [SUB.uid],
  subMonitorUntil: NOW + 86_400_000,
  status: 'active',
  ...over,
});

interface StubState {
  switchOn?: boolean;
  /** The substitute-sharing kill switch doc; absent means on. */
  subSharing?: Record<string, unknown> | null;
  share?: Record<string, unknown> | null;
  session?: Record<string, unknown> | null;
  /** Response docs under the quiz session, by id. */
  responses?: Record<string, Record<string, unknown>>;
  /** What a response reads as inside the transaction, when it changed after the query. */
  raced?: Record<string, Record<string, unknown>>;
  collection?: string;
  updateTime?: unknown;
  commitError?: Error & { code?: number };
}

interface Written {
  path: string;
  data: Record<string, unknown>;
  precondition?: unknown;
}

function pagedQuery(all: { ref: { path: string } }[]) {
  let after = -1;
  let size = Infinity;
  const q = {
    limit: (n: number) => {
      size = n;
      return q;
    },
    startAfter: (d: { ref: { path: string } }) => {
      after = all.findIndex((x) => x.ref.path === d.ref.path);
      return q;
    },
    get: () =>
      Promise.resolve({ docs: all.slice(after + 1, after + 1 + size) }),
  };
  return q;
}

function stubDb(state: StubState = {}) {
  const {
    switchOn = true,
    subSharing = null,
    share = {
      hostUid: HOST,
      intendedMode: 'substitute',
      expiresAt: NOW + 86_400_000,
      subEmails: ['sub@orono.k12.mn.us'],
    },
    session = stamped(),
    responses = {},
    raced = {},
    collection = 'quiz_sessions',
  } = state;

  const written: Written[] = [];
  const docs: Record<string, Record<string, unknown> | null> = {
    'admin_settings/sub_launch_as_teacher': { enabled: switchOn },
    'global_permissions/substitute-sharing': subSharing,
    [`shared_collections/${SHARE}`]: share,
    [`${collection}/${SESSION}`]: session,
  };

  const responseDocs = Object.entries(responses).map(([id, data]) => ({
    ref: { path: `quiz_sessions/${SESSION}/responses/${id}` },
    data: () => data,
  }));

  const db = {
    doc: (path: string) => ({
      path,
      get: () =>
        Promise.resolve({
          exists: docs[path] != null,
          data: () => docs[path] ?? undefined,
          updateTime: state.updateTime,
        }),
    }),
    collection: (path: string) => ({
      path,
      doc: (id: string) => db.doc(`${path}/${id}`),
      orderBy: () =>
        pagedQuery(path.endsWith('/responses') ? responseDocs : []),
      limit: (n: number) =>
        pagedQuery(path.endsWith('/responses') ? responseDocs : []).limit(n),
    }),
    runTransaction: async <T>(
      fn: (tx: {
        get: (ref: { path: string }) => Promise<unknown>;
        update: (ref: { path: string }, data: Record<string, unknown>) => void;
      }) => Promise<T>
    ) =>
      fn({
        get: (ref) => {
          const id = ref.path.split('/').pop() ?? '';
          // A response that changed between the read and the transaction.
          const data = raced[id] ?? responses[id];
          return Promise.resolve({ exists: data != null, data: () => data });
        },
        update: (ref, data) => {
          written.push({ path: ref.path, data });
        },
      }),
    batch: () => ({
      update: (
        ref: { path: string },
        data: Record<string, unknown>,
        precondition?: unknown
      ) => {
        written.push({ path: ref.path, data, precondition });
      },
      commit: () =>
        state.commitError
          ? Promise.reject(state.commitError)
          : Promise.resolve(),
    }),
  };
  return { db: db as never, written };
}

const deps = { now: () => NOW, serverTurnIn: () => Promise.resolve(false) };

const input = (over: Partial<ControlSubAssignmentInput> = {}) => ({
  shareId: SHARE,
  sessionId: SESSION,
  kind: 'quiz',
  action: 'end',
  ...over,
});

const control = (
  state: StubState = {},
  data: unknown = input(),
  caller: SubShareCaller | null = SUB
) => {
  const { db, written } = stubDb(state);
  return {
    written,
    run: () => handleControlSubAssignment(db, caller, data, deps),
  };
};

describe('handleControlSubAssignment — ending a quiz', () => {
  it('ends the run and the teacher’s row with it', async () => {
    const { run, written } = control();

    const result = await run();

    expect(result).toEqual({ state: 'ended' });
    expect(written.map((w) => w.path)).toEqual([
      `quiz_sessions/${SESSION}`,
      `users/${HOST}/quiz_assignments/${SESSION}`,
    ]);
    const { revealedAnswers, ...ended } = written[0].data;
    expect(ended).toEqual({
      status: 'ended',
      endedAt: NOW,
      autoProgressAt: null,
    });
    // An ended run keeps no answer key on the doc every signed-in user can read.
    expect(
      (revealedAnswers as admin.firestore.FieldValue).isEqual(
        admin.firestore.FieldValue.delete()
      )
    ).toBe(true);
    // The teacher's own deactivate files the row as `inactive`; there is no
    // `ended` in `QuizAssignmentStatus`.
    expect(written[1].data.status).toBe('inactive');
  });

  // A student still answering when the sub ends the run would otherwise never
  // reach the teacher's results.
  it('marks the students still working as completed', async () => {
    const { run, written } = control({
      responses: {
        a: { status: 'in-progress' },
        b: { status: 'joined' },
        c: { status: 'completed' },
      },
    });

    await run();

    const finalized = written.filter((w) => w.path.includes('/responses/'));
    expect(finalized.map((w) => w.path.split('/').pop())).toEqual(['a', 'b']);
    expect(finalized[0].data.status).toBe('completed');
    expect(finalized[0].data.submittedAt).toBe(NOW);
    expect(finalized[0].data.unlocked).toBe(false);
    // A blank attempt uses no slot, as in the idle sweep and Submit for student.
    expect(finalized[0].data).not.toHaveProperty('completedAttempts');
  });

  it('leaves turn-in to the server queue for a teacher with the preview', async () => {
    const { db, written } = stubDb({
      responses: { a: { status: 'in-progress' } },
    });
    await handleControlSubAssignment(db, SUB, input(), {
      now: () => NOW,
      serverTurnIn: () => Promise.resolve(true),
    });
    expect(written.some((w) => w.path.includes('/responses/'))).toBe(false);
  });

  it('finalizes every unfinished response past the first page', async () => {
    const responses: Record<string, Record<string, unknown>> = {};
    for (let i = 0; i < 1000; i++) {
      responses[`r${String(i).padStart(4, '0')}`] = { status: 'in-progress' };
    }
    const { run, written } = control({ responses });
    await run();
    expect(written.filter((w) => w.path.includes('/responses/'))).toHaveLength(
      1000
    );
  });

  it('runs no more than 50 finalize transactions at once', async () => {
    const responses: Record<string, Record<string, unknown>> = {};
    for (let i = 0; i < 120; i++) {
      responses[`r${String(i).padStart(4, '0')}`] = { status: 'in-progress' };
    }
    const { db, written } = stubDb({ responses });
    const real = (
      db as unknown as { runTransaction: (fn: unknown) => Promise<unknown> }
    ).runTransaction;
    let open = 0;
    let peak = 0;
    (
      db as unknown as { runTransaction: (fn: unknown) => Promise<unknown> }
    ).runTransaction = async (fn) => {
      open += 1;
      peak = Math.max(peak, open);
      await new Promise((resolve) => setTimeout(resolve, 1));
      try {
        return await real(fn);
      } finally {
        open -= 1;
      }
    };
    await handleControlSubAssignment(db, SUB, input(), deps);
    expect(peak).toBeLessThanOrEqual(50);
    expect(written.filter((w) => w.path.includes('/responses/'))).toHaveLength(
      120
    );
  });

  it('promotes drafts, clears unlocked and counts the attempt once', async () => {
    const { run, written } = control({
      session: stamped({
        publicQuestions: [{ id: 'q1' }, { id: 'q2' }],
        completenessModel: 1,
      }),
      responses: {
        a: {
          status: 'in-progress',
          unlocked: true,
          completedAttempts: 1,
          answers: [{ questionId: 'q1', answer: 'x', status: 'draft' }],
        },
      },
    });

    await run();

    const [finalized] = written.filter((w) => w.path.includes('/responses/'));
    expect(finalized.data).toEqual({
      status: 'completed',
      submittedAt: NOW,
      turnIn: { at: NOW, claimed: NOW },
      unlocked: false,
      completedAttempts: 2,
      answers: [
        { questionId: 'q1', answer: 'x', status: 'submitted' },
        {
          questionId: 'q2',
          answer: '',
          answeredAt: NOW,
          status: 'submitted',
          unresponded: 'abandoned',
        },
      ],
    });
  });

  it('leaves a response the student turned in after the read', async () => {
    const { run, written } = control({
      responses: { a: { status: 'in-progress', completedAttempts: 0 } },
      raced: { a: { status: 'completed', completedAttempts: 1 } },
    });

    await run();

    expect(written.filter((w) => w.path.includes('/responses/'))).toEqual([]);
  });
});

describe('handleControlSubAssignment — pausing', () => {
  it('pauses and resumes a quiz on both docs', async () => {
    const paused = control({}, input({ action: 'pause' }));
    expect(await paused.run()).toEqual({ state: 'paused' });
    expect(paused.written[0].data).toEqual({
      status: 'paused',
      autoProgressAt: null,
      endedAt: null,
      pausedAt: paused.written[0].data.pausedAt,
    });
    expect(typeof paused.written[0].data.pausedAt).toBe('number');
    expect(paused.written[1].data.status).toBe('paused');

    const resumed = control(
      { session: stamped({ status: 'paused' }) },
      input({ action: 'resume' })
    );
    expect(await resumed.run()).toEqual({ state: 'active' });
    expect(resumed.written[0].data).toEqual({ status: 'active' });
  });

  it('keeps the pause start on a repeat pause but still writes the assignment', async () => {
    const again = control(
      { session: stamped({ status: 'paused', pausedAt: NOW - 600_000 }) },
      input({ action: 'pause' })
    );
    expect(await again.run()).toEqual({ state: 'paused' });
    const session = again.written.find((w) =>
      w.path.startsWith('quiz_sessions/')
    );
    expect(session?.data).not.toHaveProperty('pausedAt');
    expect(again.written.some((w) => w.path.startsWith('users/'))).toBe(true);
  });

  it('writes a repeat pause only if the session has not changed since the read', async () => {
    const again = control(
      {
        session: stamped({ status: 'paused', pausedAt: NOW - 600_000 }),
        updateTime: 'T1',
      },
      input({ action: 'pause' })
    );
    await again.run();
    const session = again.written.find((w) =>
      w.path.startsWith('quiz_sessions/')
    );
    expect(session?.precondition).toEqual({ lastUpdateTime: 'T1' });
  });

  it('asks the sub to retry when a Resume lands during a repeat pause', async () => {
    const raced = control(
      {
        session: stamped({ status: 'paused', pausedAt: NOW - 600_000 }),
        updateTime: 'T1',
        commitError: Object.assign(new Error('stale'), { code: 9 }),
      },
      input({ action: 'pause' })
    );
    await expect(raced.run()).rejects.toMatchObject({
      code: 'failed-precondition',
    });
  });

  it('records the pause so the time limit skips it', async () => {
    const resumed = control(
      {
        session: stamped({
          status: 'paused',
          pausedAt: NOW - 600_000,
          pauseSpans: [{ from: 1, to: 2 }],
        }),
      },
      input({ action: 'resume' })
    );
    await resumed.run();
    expect(resumed.written[0].data).toEqual({
      status: 'active',
      pauseSpans: [
        { from: 1, to: 2 },
        { from: NOW - 600_000, to: NOW },
      ],
    });
  });

  it('adds no span for a pause an earlier Resume already closed', async () => {
    const resumed = control(
      {
        session: stamped({
          status: 'paused',
          pausedAt: 100,
          pauseSpans: [{ from: 100, to: 200 }],
        }),
      },
      input({ action: 'resume' })
    );
    await resumed.run();
    expect(resumed.written[0].data).toEqual({ status: 'active' });
  });

  // The hourly idle sweep would otherwise finish every paused student the moment the run goes active.
  it('refreshes idle responses before the run goes active', async () => {
    const stale = { toMillis: () => NOW - 3_600_000 };
    const fresh = { toMillis: () => NOW - 60_000 };
    const resumed = control(
      {
        session: stamped({ status: 'paused', pausedAt: NOW - 1000 }),
        responses: {
          a: { status: 'in-progress', lastWriteAt: stale },
          b: { status: 'joined', lastWriteAt: fresh },
          c: { status: 'completed', lastWriteAt: stale },
          d: { status: 'joined' },
        },
      },
      input({ action: 'resume' })
    );
    await resumed.run();
    const paths = resumed.written.map((w) => w.path.split('/').slice(-1)[0]);
    expect(paths.slice(0, 2).sort()).toEqual(['a', 'd']);
    expect(paths[2]).toBe(SESSION);
    const lastWrite = resumed.written[0].data.lastWriteAt as {
      toMillis: () => number;
    };
    expect(lastWrite.toMillis()).toBe(NOW);
  });

  it('does not refresh idle responses when resuming a run that is not paused', async () => {
    const stale = { toMillis: () => NOW - 3_600_000 };
    const resumed = control(
      {
        session: stamped({ status: 'active' }),
        responses: { a: { status: 'in-progress', lastWriteAt: stale } },
      },
      input({ action: 'resume' })
    );
    await resumed.run();
    expect(
      resumed.written.filter((w) => w.path.includes('/responses/'))
    ).toEqual([]);
  });

  // The other three kinds have no paused state, so a pause would write a
  // status nothing reads.
  it('refuses to pause anything but a quiz', async () => {
    for (const kind of ['videoActivity', 'guidedLearning', 'flashcards']) {
      await expect(
        control(
          { collection: 'x' },
          input({ kind: kind as 'videoActivity', action: 'pause' })
        ).run()
      ).rejects.toThrow('Only a quiz can be paused');
    }
  });
});

describe('handleControlSubAssignment — the other three kinds', () => {
  it('ends a video activity the way its own teacher control does', async () => {
    const { run, written } = control(
      { collection: 'video_activity_sessions' },
      input({ kind: 'videoActivity' })
    );

    await run();

    expect(written[0].path).toBe(`video_activity_sessions/${SESSION}`);
    expect(written[0].data).toEqual({ status: 'ended', endedAt: NOW });
    expect(written[1].path).toBe(
      `users/${HOST}/video_activity_assignments/${SESSION}`
    );
    expect(written[1].data.status).toBe('inactive');
  });

  it('ends a flashcard run', async () => {
    const { run, written } = control(
      { collection: 'flashcard_sessions' },
      input({ kind: 'flashcards' })
    );

    await run();

    expect(written[0].path).toBe(`flashcard_sessions/${SESSION}`);
    expect(written[0].data.status).toBe('ended');
    expect(written[1].data.endedAt).toBe(NOW);
  });

  // A guided session has no status field at all; students are gated on the
  // close time, and archiving is the teacher's own filing action.
  it('ends a guided activity by closing it, not archiving it', async () => {
    const { run, written } = control(
      {
        collection: 'guided_learning_sessions',
        session: stamped({ status: undefined }),
      },
      input({ kind: 'guidedLearning' })
    );

    await run();

    expect(written[0].data).toEqual({ closeAt: NOW });
    expect(written[1].data).toEqual({ closeAt: NOW, updatedAt: NOW });
    expect(JSON.stringify(written)).not.toContain('archived');
  });
});

describe('handleControlSubAssignment — who may act', () => {
  it('refuses anyone but a verified district staff account', async () => {
    await expect(control({}, input(), null).run()).rejects.toThrow(
      'Sign in first'
    );
    await expect(
      control({}, input(), { ...SUB, anonymous: true }).run()
    ).rejects.toThrow('staff accounts');
    await expect(
      control({}, input(), { ...SUB, emailVerified: false }).run()
    ).rejects.toThrow('verified district account');
    await expect(
      control({}, input(), { ...SUB, email: 'sub@example.com' }).run()
    ).rejects.toThrow('verified district account');
  });

  it('refuses while the org switch is off', async () => {
    await expect(control({ switchOn: false }).run()).rejects.toThrow(
      'is turned off'
    );
  });

  it('refuses while substitute sharing is switched off', async () => {
    const run = control({ subSharing: { enabled: false } });
    await expect(run.run()).rejects.toThrow('Sharing with a substitute');
    expect(run.written).toEqual([]);
  });

  it('refuses an expired share, or one that does not name them', async () => {
    await expect(
      control({
        share: {
          hostUid: HOST,
          intendedMode: 'substitute',
          expiresAt: NOW - 1,
          subEmails: ['sub@orono.k12.mn.us'],
        },
      }).run()
    ).rejects.toThrow('has expired');
    await expect(
      control({
        share: {
          hostUid: HOST,
          intendedMode: 'substitute',
          expiresAt: NOW + 1000,
          subEmails: ['other@orono.k12.mn.us'],
        },
      }).run()
    ).rejects.toThrow('does not name you');
  });

  // The session id is the only thing the caller names, so every other check
  // has to come off the run itself.
  it('refuses a run belonging to another teacher', async () => {
    await expect(
      control({ session: stamped({ teacherUid: 'someone-else' }) }).run()
    ).rejects.toThrow('does not belong to this share');
  });

  it('refuses a run started from a different share', async () => {
    await expect(
      control({
        session: stamped({
          launchedBy: { uid: SUB.uid, email: 'x', shareId: 'other-share' },
        }),
      }).run()
    ).rejects.toThrow('was not started from this share');
  });

  it('refuses a sub who did not start it, and the teacher’s own runs', async () => {
    await expect(
      control({ session: stamped({ subMonitorUids: ['another-sub'] }) }).run()
    ).rejects.toThrow('who started a run');
    await expect(
      control({ session: { teacherUid: HOST, status: 'active' } }).run()
    ).rejects.toThrow('was not started from this share');
  });

  it('refuses once the monitor window has passed', async () => {
    await expect(
      control({ session: stamped({ subMonitorUntil: NOW - 1 }) }).run()
    ).rejects.toThrow('Your time on that run has ended');
  });

  it('refuses a run that no longer exists', async () => {
    await expect(control({ session: null }).run()).rejects.toThrow(
      'no longer exists'
    );
  });
});

describe('handleControlSubAssignment — a run already over', () => {
  it('treats a second end as done, and writes nothing', async () => {
    const { run, written } = control({ session: stamped({ status: 'ended' }) });

    expect(await run()).toEqual({ state: 'ended' });
    expect(written).toEqual([]);
  });

  it('refuses to pause a run that has ended', async () => {
    await expect(
      control(
        { session: stamped({ status: 'ended' }) },
        input({ action: 'pause' })
      ).run()
    ).rejects.toThrow('already ended');
  });

  it('reads a closed guided activity as ended', async () => {
    const { run, written } = control(
      {
        collection: 'guided_learning_sessions',
        session: stamped({ status: undefined, closeAt: NOW - 1 }),
      },
      input({ kind: 'guidedLearning' })
    );

    expect(await run()).toEqual({ state: 'ended' });
    expect(written).toEqual([]);
  });
});

describe('handleControlSubAssignment — the request itself', () => {
  it('refuses a kind or an action it does not know', async () => {
    await expect(
      control({}, input({ kind: 'poll' as 'quiz' })).run()
    ).rejects.toThrow('cannot be controlled from a share');
    await expect(
      control({}, input({ action: 'delete' as 'end' })).run()
    ).rejects.toThrow('action must be pause, resume or end');
  });

  it('refuses an id that is a path', async () => {
    await expect(
      control({}, input({ sessionId: 'a/b' })).run()
    ).rejects.toThrow('must not be a path');
  });
});

describe('controlPatches', () => {
  // Every kind's end has to leave the same two docs the teacher's own control
  // leaves, so the shape is worth pinning on its own.
  it('never writes a status a guided session does not have', () => {
    expect(controlPatches('guidedLearning', 'end', NOW).session.status).toBe(
      undefined
    );
  });

  it('ends every other kind with a status and a time', () => {
    for (const kind of ['quiz', 'videoActivity', 'flashcards'] as const) {
      const { session, state } = controlPatches(kind, 'end', NOW);
      expect(session.status).toBe('ended');
      expect(session.endedAt).toBe(NOW);
      expect(state).toBe('ended');
    }
  });

  // `ended` is a session status. A quiz or video activity assignment only has
  // active, paused and inactive, and the teacher's archived list filters on
  // `inactive`, so writing `ended` there loses the row in the active bucket.
  it('files the assignment under a status its own type has', () => {
    const terminal: Record<string, string> = {
      quiz: 'inactive',
      videoActivity: 'inactive',
      flashcards: 'ended',
    };
    for (const [kind, status] of Object.entries(terminal)) {
      expect(controlPatches(kind as 'quiz', 'end', NOW).assignment.status).toBe(
        status
      );
    }
    expect(controlPatches('guidedLearning', 'end', NOW).assignment.status).toBe(
      undefined
    );
  });
  // ASSIGNED_TAB D20/D24: a sub End marks the quiz closed; a sub Resume clears the marks.
  it('stamps a quiz or video End with closedAt and clears the marks on Resume', () => {
    for (const kind of ['quiz', 'videoActivity'] as const) {
      expect(controlPatches(kind, 'end', NOW).assignment.closedAt).toBe(NOW);
      expect(controlPatches(kind, 'resume', NOW).assignment).toMatchObject({
        closedAt: null,
        doneAt: null,
      });
    }
    expect(
      controlPatches('flashcards', 'end', NOW).assignment
    ).not.toHaveProperty('closedAt');
  });
});

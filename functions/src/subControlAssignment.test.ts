import { describe, it, expect } from 'vitest';
import {
  handleControlSubAssignment,
  handleSubLiveStatus,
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
  subSharing?: Record<string, unknown> | null;
  share?: Record<string, unknown> | null;
  session?: Record<string, unknown> | null;
  responses?: Record<string, Record<string, unknown>>;
  raced?: Record<string, Record<string, unknown>>;
  collection?: string;
  updateTime?: unknown;
  commitError?: Error & { code?: number };
  keyQuestions?: unknown[];
  runs?: { id: string; data: Record<string, unknown> }[];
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
    [`video_activity_sessions/${SESSION}/key/answers`]: state.keyQuestions
      ? { questions: state.keyQuestions }
      : null,
  };
  const queries: unknown[][] = [];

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
      where: (...clause: unknown[]) => {
        queries.push([path, ...clause]);
        const q = {
          where: (...more: unknown[]) => {
            queries.push([path, ...more]);
            return q;
          },
          limit: () => q,
          get: () =>
            Promise.resolve({
              docs: (state.runs ?? []).map((r) => ({
                id: r.id,
                data: () => r.data,
              })),
            }),
        };
        return q;
      },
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
  return { db: db as never, written, queries };
}

const deps = { now: () => NOW };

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
    expect(
      (revealedAnswers as admin.firestore.FieldValue).isEqual(
        admin.firestore.FieldValue.delete()
      )
    ).toBe(true);
    expect(written[1].data.status).toBe('inactive');
  });

  it('leaves turn-in to the server queue', async () => {
    const { run, written } = control({
      responses: { a: { status: 'in-progress' }, b: { status: 'joined' } },
    });
    await run();
    expect(written.some((w) => w.path.includes('/responses/'))).toBe(false);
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

describe('handleControlSubAssignment — a live video activity', () => {
  const liveSession = (over: Record<string, unknown> = {}) =>
    stamped({ sessionMode: 'teacher', status: 'waiting', ...over });
  const KEY = [
    { id: 'q1', correctAnswer: 'Light' },
    { id: 'q2', correctAnswer: 'Chlorophyll' },
  ];
  const live = (event: unknown, session = liveSession()) =>
    control(
      { collection: 'video_activity_sessions', session, keyQuestions: KEY },
      input({ kind: 'videoActivity', action: 'live', event })
    );

  it('starts the run', async () => {
    const { run, written } = live({ type: 'start' });

    expect(await run()).toEqual({ state: 'active' });
    expect(written).toEqual([
      {
        path: `video_activity_sessions/${SESSION}`,
        data: { status: 'active', 'live.updatedAt': NOW },
        precondition: undefined,
      },
    ]);
  });

  it('opens a question at the playhead', async () => {
    const { run, written } = live({
      type: 'open',
      questionId: 'q1',
      playheadSeconds: 42,
    });

    await run();

    expect(written).toHaveLength(1);
    expect(written[0].data).toMatchObject({
      'live.currentQuestionId': 'q1',
      'live.questionPhase': 'open',
      'live.playheadSeconds': 42,
    });
  });

  it('ends the run and the teacher\u2019s row with it', async () => {
    const { run, written } = live({ type: 'end', playheadSeconds: 90 });

    expect(await run()).toEqual({ state: 'ended' });
    expect(written[0].data).toMatchObject({
      status: 'ended',
      endedAt: NOW,
      'live.currentQuestionId': null,
    });
    expect(written[1].path).toBe(
      `users/${HOST}/video_activity_assignments/${SESSION}`
    );
    expect(written[1].data.status).toBe('inactive');
  });

  it('reveals the key answer for the open question, not the caller one', async () => {
    const { run, written } = live(
      { type: 'reveal', revealed: true, correctAnswer: 'Wrong on purpose' },
      liveSession({
        status: 'active',
        live: { currentQuestionId: 'q2', questionPhase: 'open' },
      })
    );

    await run();

    expect(written[0].data).toMatchObject({
      'live.answerRevealed': true,
      'live.revealedAnswer': 'Chlorophyll',
    });
  });

  it('reveals no answer when no question is open', async () => {
    const { run, written } = live(
      { type: 'reveal', revealed: true, correctAnswer: 'Light' },
      liveSession({ status: 'active', live: { currentQuestionId: null } })
    );

    await run();

    expect(written[0].data['live.revealedAnswer']).toBeNull();
  });

  it('refuses to open or skip a question the key does not have', async () => {
    await expect(
      live({ type: 'open', questionId: 'nope', playheadSeconds: 1 }).run()
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      live({
        type: 'skip',
        questionIds: ['q1', 'nope'],
        playheadSeconds: 1,
      }).run()
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('ends a live run through the live end step from the plain End', async () => {
    const { run, written } = control(
      {
        collection: 'video_activity_sessions',
        session: liveSession({
          status: 'active',
          live: { currentQuestionId: 'q1', playheadSeconds: 33 },
        }),
      },
      input({ kind: 'videoActivity', action: 'end' })
    );

    expect(await run()).toEqual({ state: 'ended' });
    expect(written[0].data).toMatchObject({
      status: 'ended',
      endedAt: NOW,
      'live.currentQuestionId': null,
      'live.questionPhase': 'closed',
      'live.playheadSeconds': 33,
    });
    expect(written[1].data.status).toBe('inactive');
  });

  it('writes nothing for an empty skip', async () => {
    const { run, written } = live({
      type: 'skip',
      questionIds: [],
      playheadSeconds: 5,
    });

    await run();

    expect(written).toEqual([]);
  });

  it('refuses a self-paced run', async () => {
    const { run, written } = live(
      { type: 'start' },
      stamped({ status: 'active' })
    );

    await expect(run()).rejects.toMatchObject({ code: 'permission-denied' });
    expect(written).toEqual([]);
  });

  it('refuses a step after the run ended, and treats a second end as done', async () => {
    const ended = liveSession({ status: 'ended' });
    await expect(live({ type: 'start' }, ended).run()).rejects.toMatchObject({
      code: 'permission-denied',
    });
    const again = live({ type: 'end', playheadSeconds: 1 }, ended);
    expect(await again.run()).toEqual({ state: 'ended' });
    expect(again.written).toEqual([]);
  });

  it('refuses a step it does not know, a bad playhead, and another kind', async () => {
    await expect(live({ type: 'rewind' }).run()).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    await expect(
      live({ type: 'resume', playheadSeconds: -1 }).run()
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      control({}, input({ action: 'live', event: { type: 'start' } })).run()
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

describe('handleSubLiveStatus', () => {
  const statusInput = {
    shareId: SHARE,
    kind: 'videoActivity',
    action: 'live-status',
    itemId: 'va-1',
  };
  const liveRun = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    data: stamped({
      sessionMode: 'teacher',
      status: 'active',
      activityId: 'va-1',
      createdAt: NOW - 1000,
      ...over,
    }),
  });
  const status = (
    state: StubState,
    granted: string[] = ['video-activity-live', 'video-activity-live-launch']
  ) => {
    const { db, queries } = stubDb(state);
    const hostHasFeature = (_db: unknown, uid: string, featureId: string) =>
      Promise.resolve(uid === HOST && granted.includes(featureId));
    return {
      queries,
      run: () =>
        handleSubLiveStatus(db, SUB, statusInput, {
          now: () => NOW,
          hostHasFeature,
        }),
    };
  };

  it('says live launch is on only when the host has both flags', async () => {
    expect(await status({}).run()).toEqual({
      liveLaunch: true,
      openSessionId: null,
    });
    expect((await status({}, ['video-activity-live']).run()).liveLaunch).toBe(
      false
    );
  });

  it('skips the run lookup when the host lacks the flags', async () => {
    const { run, queries } = status({ runs: [liveRun('open')] }, [
      'video-activity-live',
    ]);

    expect(await run()).toEqual({ liveLaunch: false, openSessionId: null });
    expect(queries).toEqual([]);
  });

  it('finds the newest open live run this sub started from this share', async () => {
    const { run, queries } = status({
      runs: [
        liveRun('old', { createdAt: NOW - 5000 }),
        liveRun('new'),
        liveRun('ended', { status: 'ended', createdAt: NOW }),
        liveRun('self-paced', { sessionMode: 'student', createdAt: NOW }),
        liveRun('expired', { subMonitorUntil: NOW - 1, createdAt: NOW }),
        liveRun('other-host', { teacherUid: 'someone', createdAt: NOW }),
      ],
    });

    expect((await run()).openSessionId).toBe('new');
    expect(queries).toEqual([
      ['video_activity_sessions', 'launchedBy.shareId', '==', SHARE],
      ['video_activity_sessions', 'activityId', '==', 'va-1'],
      ['video_activity_sessions', 'subMonitorUids', 'array-contains', SUB.uid],
    ]);
  });

  it('refuses another kind', async () => {
    const { db } = stubDb({});
    await expect(
      handleSubLiveStatus(db, SUB, { ...statusInput, kind: 'quiz' })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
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

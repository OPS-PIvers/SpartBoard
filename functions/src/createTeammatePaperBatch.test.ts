import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: () => 'server-timestamp' },
  }),
}));

vi.mock('firebase-functions/v2/https', () => {
  class FakeHttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return {
    onCall: (_opts: unknown, handler: unknown) => handler,
    HttpsError: FakeHttpsError,
  };
});
vi.mock('./functionsInit', () => ({}));
vi.mock('./classlinkShared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./classlinkShared')>()),
  ALLOWED_ORIGINS: [],
}));

const joinSyncGroup = vi.fn();
vi.mock('./plcQuizSyncJoin', () => ({
  handleJoinPlcQuizSyncGroup: (...args: unknown[]) =>
    joinSyncGroup(...args) as unknown,
}));

import {
  handleCreateTeammatePaperBatch,
  handleWithdrawTeammatePaperBatch,
  type TeammatePrintWriteDeps,
} from './createTeammatePaperBatch';
import type { DelegatedPrintCaller } from './getTeammatePrintContext';

type Doc = Record<string, unknown>;
type Db = Parameters<typeof handleCreateTeammatePaperBatch>[0];

const PLC_ID = 'plc-1';
const PLC_QUIZ_ID = 'plc-quiz-1';
const GROUP_ID = 'group-1';
const CALLER_UID = 'teacher-helper';
const TARGET_UID = 'teacher-away';
const THEIR_QUIZ_ID = 'their-quiz-id';
const ROSTER_ID = 'roster-1';
const DRIVE_FILE_ID = 'drive-quiz-file';
const ROSTER_FILE_ID = 'drive-roster-file';
const NOW = 1_700_000_000_000;

const caller: DelegatedPrintCaller = {
  uid: CALLER_UID,
  studentRole: false,
  anonymous: false,
};

const INPUT = {
  plcId: PLC_ID,
  targetUid: TARGET_UID,
  plcQuizId: PLC_QUIZ_ID,
  selections: [{ rosterId: ROSTER_ID, studentIds: ['s1', 's2'] }],
  spareCount: 2,
};

interface Row {
  id: string;
  data: Doc;
}
interface State {
  docs: Record<string, Doc>;
  collections: Record<string, Row[]>;
  failUpdateAt?: (path: string) => boolean;
}

interface Writes {
  sets: Array<{ path: string; data: Doc }>;
  updates: Array<{ path: string; data: Doc }>;
  deletes: string[];
}

function makeDb(state: State): { db: Db; writes: Writes } {
  const writes: Writes = { sets: [], updates: [], deletes: [] };
  const collectionRef = (path: string): Record<string, unknown> => {
    const self: Record<string, unknown> = {
      doc: (id?: string) => docRef(`${path}/${id ?? 'generated-id'}`),
      where: () => self,
      orderBy: () => self,
      limit: () => self,
      get: () => {
        const docs = (state.collections[path] ?? []).map((d) => ({
          id: d.id,
          data: () => d.data,
        }));
        return Promise.resolve({ docs, empty: docs.length === 0 });
      },
    };
    return self;
  };
  const docRef = (path: string): Record<string, unknown> => ({
    path,
    id: path.split('/').pop(),
    get: () =>
      Promise.resolve({
        exists: state.docs[path] !== undefined,
        data: () => state.docs[path],
        get: (field: string) => state.docs[path]?.[field],
        createTime: { toMillis: () => 100 },
      }),
    set: (data: Doc) => {
      writes.sets.push({ path, data });
      state.docs[path] = data;
      return Promise.resolve();
    },
    update: (data: Doc) => {
      if (state.failUpdateAt?.(path))
        return Promise.reject(new Error(`update failed: ${path}`));
      writes.updates.push({ path, data });
      state.docs[path] = { ...(state.docs[path] ?? {}), ...data };
      return Promise.resolve();
    },
    delete: () => {
      writes.deletes.push(path);
      delete state.docs[path];
      return Promise.resolve();
    },
    collection: (sub: string) => collectionRef(`${path}/${sub}`),
  });
  const tx = {
    get: (target: { get: () => Promise<unknown> }) => target.get(),
    set: (ref: { set: (d: Doc) => void }, data: Doc) => ref.set(data),
    update: (ref: { update: (d: Doc) => void }, data: Doc) => ref.update(data),
    delete: (ref: { delete: () => void }) => ref.delete(),
  };
  return {
    db: {
      doc: (path: string) => docRef(path),
      collection: (path: string) => collectionRef(path),
      runTransaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    } as unknown as Db,
    writes,
  };
}

const member = (role: string, displayName: string) => ({
  role,
  status: 'active',
  displayName,
});

const QUESTIONS = [
  {
    id: 'q1',
    type: 'MC',
    text: 'Capital of France?',
    correctAnswer: 'Paris',
    incorrectAnswers: ['Lyon', 'Nice'],
  },
  {
    id: 'q2',
    type: 'MC',
    text: 'Water boils at 100C',
    correctAnswer: 'True',
    incorrectAnswers: ['False'],
  },
  { id: 'q3', type: 'FIB', text: 'Explain', correctAnswer: 'anything' },
];

const ROSTER_FILE = {
  version: 2,
  students: [
    {
      id: 's1',
      firstName: 'Ada',
      lastName: 'Byron',
      pin: '07',
      email: 'ada@school.edu',
    },
    { id: 's2', firstName: 'Alan', lastName: 'Turing', pin: '12' },
    { id: 's3', firstName: 'Grace', lastName: 'Hopper', pin: '19' },
  ],
};

function baseState(over: Partial<State> = {}): State {
  return {
    docs: {
      'admin_settings/paper_answer_sheets': { enabled: true },
      [`plcCreators/${PLC_ID}`]: { creatorUid: TARGET_UID, rootCreateMs: 100 },
      [`plcs/${PLC_ID}`]: {
        members: {
          [CALLER_UID]: member('member', 'Helper Teacher'),
          [TARGET_UID]: member('lead', 'Away Teacher'),
        },
        memberUids: [CALLER_UID, TARGET_UID],
      },
      [`plcs/${PLC_ID}/quizzes/${PLC_QUIZ_ID}`]: { syncGroupId: GROUP_ID },
      [`synced_quizzes/${GROUP_ID}`]: {
        title: 'Unit 3 Common Assessment',
        questions: QUESTIONS,
        version: 2,
      },
      ...(over.docs ?? {}),
    },
    collections: {
      [`users/${TARGET_UID}/quizzes`]: [
        {
          id: THEIR_QUIZ_ID,
          data: {
            title: 'Unit 3 Common Assessment',
            driveFileId: DRIVE_FILE_ID,
            sync: { groupId: GROUP_ID },
          },
        },
      ],
      [`users/${TARGET_UID}/rosters`]: [
        {
          id: ROSTER_ID,
          data: {
            name: 'Period 3',
            driveFileId: ROSTER_FILE_ID,
            studentCount: 3,
          },
        },
      ],
      ...(over.collections ?? {}),
    },
  };
}

function deps(over: Partial<TeammatePrintWriteDeps> = {}) {
  const writeDriveJson = vi.fn(() => Promise.resolve('new-drive-file'));
  const trashDriveFile = vi.fn(() => Promise.resolve());
  return {
    getAccessToken: () => Promise.resolve('token'),
    readDriveJson: (_t: string, fileId: string) =>
      Promise.resolve(
        fileId === ROSTER_FILE_ID
          ? ROSTER_FILE
          : { id: THEIR_QUIZ_ID, title: 'Their copy', questions: QUESTIONS }
      ),
    writeDriveJson,
    trashDriveFile,
    ...over,
  } as TeammatePrintWriteDeps & {
    writeDriveJson: typeof writeDriveJson;
    trashDriveFile: typeof trashDriveFile;
  };
}

const NO_GRANT = {
  getAccessToken: () =>
    Promise.reject(new Error('needs-consent: no refresh token stored')),
};

const create = (
  state: State,
  d: TeammatePrintWriteDeps,
  input: unknown = INPUT,
  who: DelegatedPrintCaller | null = caller
) => {
  const { db, writes } = makeDb(state);
  return {
    writes,
    run: () => handleCreateTeammatePaperBatch(db, who, input, d, NOW),
  };
};

const batchWrite = (writes: Writes) =>
  writes.sets.find((w) => w.path.includes('/paper_batches/'));

beforeEach(() => {
  vi.clearAllMocks();
  joinSyncGroup.mockReset();
  joinSyncGroup.mockResolvedValue({
    groupId: GROUP_ID,
    version: 4,
    alreadyJoined: false,
  });
});

describe('createTeammatePaperBatchV1 — authorization', () => {
  it('refuses an unauthenticated caller', async () => {
    const { run } = create(baseState(), deps(), INPUT, null);
    await expect(run()).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('refuses a student account', async () => {
    const { run } = create(baseState(), deps(), INPUT, {
      ...caller,
      studentRole: true,
    });
    await expect(run()).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('refuses a viewer, who may not act on PLC content', async () => {
    const state = baseState();
    (state.docs[`plcs/${PLC_ID}`].members as Record<string, unknown>)[
      CALLER_UID
    ] = member('viewer', 'Helper Teacher');
    const { run } = create(state, deps());
    await expect(run()).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('refuses when the PLC has turned the feature off', async () => {
    const state = baseState();
    state.docs[`plcs/${PLC_ID}`].features = { printForTeammates: false };
    const { run } = create(state, deps());
    await expect(run()).rejects.toMatchObject({ code: 'failed-precondition' });
  });

  it.each([
    ['Drive reachable', {}],
    ['Drive unreachable', NO_GRANT],
  ])(
    'refuses a viewer target outside the group before writing anything (%s)',
    async (_label, over) => {
      const state = baseState();
      state.collections[`users/${TARGET_UID}/quizzes`] = [];
      (state.docs[`plcs/${PLC_ID}`].members as Record<string, unknown>)[
        TARGET_UID
      ] = member('viewer', 'Away Teacher');
      const d = deps(over);
      const { run, writes } = create(state, d);
      await expect(run()).rejects.toMatchObject({ code: 'permission-denied' });
      expect(writes.sets).toHaveLength(0);
      expect(d.writeDriveJson).not.toHaveBeenCalled();
      expect(joinSyncGroup).not.toHaveBeenCalled();
    }
  );

  it('prints for a viewer target who already participates in the group', async () => {
    const state = baseState();
    (state.docs[`plcs/${PLC_ID}`].members as Record<string, unknown>)[
      TARGET_UID
    ] = member('viewer', 'Away Teacher');
    state.docs[`synced_quizzes/${GROUP_ID}`].participants = {
      [TARGET_UID]: { joinedAt: 1 },
    };
    const { run, writes } = create(state, deps());
    await run();
    expect(batchWrite(writes)).toBeDefined();
  });

  it('refuses a target who is not in the PLC', async () => {
    const state = baseState();
    state.docs[`plcs/${PLC_ID}`].members = {
      [CALLER_UID]: member('member', 'Helper Teacher'),
    };
    state.docs[`plcs/${PLC_ID}`].memberUids = [CALLER_UID];
    const { run } = create(state, deps());
    await expect(run()).rejects.toMatchObject({ code: 'not-found' });
  });

  it('rejects a spare count outside the printable range', async () => {
    const { run } = create(baseState(), deps(), {
      ...INPUT,
      spareCount: 500,
    });
    await expect(run()).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

describe('createTeammatePaperBatchV1 — the batch it writes', () => {
  it('seats the picked students and stamps who printed it', async () => {
    const { run, writes } = create(baseState(), deps());
    const result = await run();

    const written = batchWrite(writes);
    expect(written?.path).toBe(
      `users/${TARGET_UID}/paper_batches/${result.batch.id}`
    );
    expect(result.batch.quizId).toBe(THEIR_QUIZ_ID);
    expect(result.batch.printedByUid).toBe(CALLER_UID);
    expect(result.batch.printedByName).toBe('Helper Teacher');
    expect(result.batch.printedAt).toBe(NOW);
    expect(Object.values(result.batch.seats)).toEqual([
      { rosterId: ROSTER_ID, studentId: 's1' },
      { rosterId: ROSTER_ID, studentId: 's2' },
    ]);
    expect(result.batch.spareSeats).toHaveLength(2);
    expect(result.printedForTeacherName).toBe('Away Teacher');
  });

  it('derives the question and choice counts from the quiz, not the caller', async () => {
    const { run } = create(baseState(), deps());
    const result = await run();
    expect(result.batch.questionCount).toBe(2);
    expect(result.batch.choiceCount).toBe(3);
    expect(result.testPaper.map((r) => r.row)).toEqual([1, 2]);
  });

  it('never seats a student id the target does not actually have', async () => {
    const { run } = create(baseState(), deps(), {
      ...INPUT,
      selections: [
        { rosterId: ROSTER_ID, studentIds: ['s1', 'someone-elses-student'] },
      ],
    });
    const result = await run();
    expect(Object.values(result.batch.seats)).toEqual([
      { rosterId: ROSTER_ID, studentId: 's1' },
    ]);
  });

  it('keeps PINs and emails out of everything it writes or returns', async () => {
    const { run, writes } = create(baseState(), deps());
    const result = await run();
    const serialized = JSON.stringify({ result, writes });
    expect(serialized).not.toContain('"pin"');
    expect(serialized).not.toContain('school.edu');
    expect(serialized).not.toContain('"19"');
  });

  it('prints from their own copy without needing the shared group doc', async () => {
    const state = baseState();
    delete state.docs[`synced_quizzes/${GROUP_ID}`];
    const { run } = create(state, deps());
    const result = await run();
    expect(result.quizTitle).toBe('Their copy');
  });

  it('refuses a class the target no longer has', async () => {
    const { run } = create(baseState(), deps(), {
      ...INPUT,
      selections: [{ rosterId: 'deleted-roster', studentIds: ['s1'] }],
    });
    await expect(run()).rejects.toMatchObject({ code: 'not-found' });
  });

  it('refuses a quiz with nothing bubbleable on it', async () => {
    const state = baseState();
    state.collections[`users/${TARGET_UID}/quizzes`] = [];
    state.docs[`synced_quizzes/${GROUP_ID}`] = {
      title: 'Essay only',
      questions: [{ id: 'q1', type: 'FIB', correctAnswer: 'x' }],
    };
    const { run } = create(state, deps());
    await expect(run()).rejects.toMatchObject({ code: 'failed-precondition' });
  });

  it('refuses a run that would print nothing at all', async () => {
    const { run } = create(baseState(), deps(), {
      ...INPUT,
      selections: [{ rosterId: ROSTER_ID, studentIds: [] }],
      spareCount: 0,
    });
    await expect(run()).rejects.toMatchObject({ code: 'failed-precondition' });
  });

  it('logs who printed for whom in the PLC feed', async () => {
    const { run, writes } = create(baseState(), deps());
    await run();
    const activity = writes.sets.find((w) =>
      w.path.startsWith(`plcs/${PLC_ID}/activity/`)
    );
    expect(activity?.data).toMatchObject({
      type: 'paper_printed',
      actorUid: CALLER_UID,
      actorName: 'Helper Teacher',
    });
    expect(String(activity?.data.targetTitle)).toContain('Away Teacher');
  });
});

describe('createTeammatePaperBatchV1 — no personal copy yet (D9)', () => {
  it('creates their copy, joins the sync group and binds the batch to it', async () => {
    const state = baseState();
    state.collections[`users/${TARGET_UID}/quizzes`] = [];
    const d = deps();
    const { run, writes } = create(state, d);
    const result = await run();

    expect(d.writeDriveJson).toHaveBeenCalledTimes(1);
    expect(joinSyncGroup).toHaveBeenCalledWith(
      expect.anything(),
      TARGET_UID,
      PLC_ID,
      PLC_QUIZ_ID
    );
    const quizWrite = writes.sets.find((w) =>
      w.path.startsWith(`users/${TARGET_UID}/quizzes/`)
    );
    expect(quizWrite?.data).toMatchObject({
      driveFileId: 'new-drive-file',
      title: 'Unit 3 Common Assessment',
    });
    expect(writes.updates[0]?.data).toEqual({
      sync: { groupId: GROUP_ID, lastSyncedVersion: 4 },
    });
    expect(result.createdCopy).toBe(true);
    expect(result.batch.quizId).toBe(quizWrite?.path.split('/').pop());
  });

  it.each([
    [
      'the quiz has nothing bubbleable on it',
      (state: State) => {
        state.docs[`synced_quizzes/${GROUP_ID}`] = {
          title: 'Essay only',
          questions: [{ id: 'q1', type: 'FIB', correctAnswer: 'x' }],
        };
        return INPUT;
      },
    ],
    [
      'a selected class no longer exists',
      () => ({
        ...INPUT,
        selections: [{ rosterId: 'deleted-roster', studentIds: ['s1'] }],
      }),
    ],
    [
      'nothing at all was selected',
      () => ({ ...INPUT, selections: [], spareCount: 0 }),
    ],
  ])('writes nothing when %s', async (_label, prepare) => {
    const state = baseState();
    state.collections[`users/${TARGET_UID}/quizzes`] = [];
    const d = deps();
    const { run, writes } = create(state, d, prepare(state));

    await expect(run()).rejects.toThrow();
    expect(writes.sets).toHaveLength(0);
    expect(writes.updates).toHaveLength(0);
    expect(d.writeDriveJson).not.toHaveBeenCalled();
    expect(joinSyncGroup).not.toHaveBeenCalled();
  });

  it('binds to a copy another teammate created while this run was in flight', async () => {
    const state = baseState();
    state.collections[`users/${TARGET_UID}/quizzes`] = [];
    const d = deps({
      writeDriveJson: vi.fn(() => {
        state.collections[`users/${TARGET_UID}/quizzes`] = [
          {
            id: 'their-quiz-from-the-other-run',
            data: { driveFileId: 'x', sync: { groupId: GROUP_ID } },
          },
        ];
        return Promise.resolve('new-drive-file');
      }),
    });
    const { run, writes } = create(state, d);
    const result = await run();

    expect(
      writes.sets.filter((w) => w.path.includes('/quizzes/'))
    ).toHaveLength(0);
    expect(d.trashDriveFile).toHaveBeenCalledWith('token', 'new-drive-file');
    expect(joinSyncGroup).not.toHaveBeenCalled();
    expect(result.createdCopy).toBe(false);
    expect(result.batch.quizId).toBe('their-quiz-from-the-other-run');
  });

  it('claims the copy with its sync linkage already set', async () => {
    const state = baseState();
    state.collections[`users/${TARGET_UID}/quizzes`] = [];
    const { run, writes } = create(state, deps());
    await run();
    const quizWrite = writes.sets.find((w) =>
      w.path.startsWith(`users/${TARGET_UID}/quizzes/`)
    );
    expect(quizWrite?.data.sync).toEqual({
      groupId: GROUP_ID,
      lastSyncedVersion: 2,
    });
  });

  it('keeps the joined copy when only the version refinement fails', async () => {
    const state = baseState();
    state.collections[`users/${TARGET_UID}/quizzes`] = [];
    state.failUpdateAt = (path) => path.includes('/quizzes/');
    const d = deps();
    const { run, writes } = create(state, d);
    const result = await run();

    expect(result.createdCopy).toBe(true);
    expect(writes.deletes).toHaveLength(0);
    expect(d.trashDriveFile).not.toHaveBeenCalled();
    expect(batchWrite(writes)).toBeDefined();
  });

  it('rolls the copy back when the sync join fails', async () => {
    const state = baseState();
    state.collections[`users/${TARGET_UID}/quizzes`] = [];
    joinSyncGroup.mockRejectedValue(new Error('removed mid-flow'));
    const d = deps();
    const { run, writes } = create(state, d);

    await expect(run()).rejects.toThrow('removed mid-flow');
    expect(writes.deletes.some((p) => p.includes('/quizzes/'))).toBe(true);
    expect(d.trashDriveFile).toHaveBeenCalledWith('token', 'new-drive-file');
    expect(batchWrite(writes)).toBeUndefined();
  });

  it('defers the copy to their own sign-in when Drive is unreachable (D20)', async () => {
    const state = baseState();
    state.collections[`users/${TARGET_UID}/quizzes`] = [];
    const { run, writes } = create(state, deps(NO_GRANT));
    const result = await run();
    expect(result.pendingCopy).toBe(true);
    expect(result.createdCopy).toBe(false);
    expect(writes.sets.filter((w) => w.path.includes('/quizzes/'))).toEqual([]);
    expect(joinSyncGroup).not.toHaveBeenCalled();
    const batch = batchWrite(writes);
    expect(batch?.data).toMatchObject({
      quizId: result.batch.quizId,
      pendingQuizCopy: {
        groupId: GROUP_ID,
        plcId: PLC_ID,
        plcQuizId: PLC_QUIZ_ID,
      },
    });
    expect(typeof result.batch.quizId).toBe('string');
    expect(result.batch.quizId).not.toHaveLength(0);
  });

  it('leaves no pending marker when their copy already exists', async () => {
    const { run, writes } = create(baseState(), deps(NO_GRANT));
    const result = await run();
    expect(result.pendingCopy).toBe(false);
    expect(batchWrite(writes)?.data).not.toHaveProperty('pendingQuizCopy');
  });
});

describe('createTeammatePaperBatchV1 — no Drive grant (D19)', () => {
  it('prints an unnamed stack sized to the class instead of failing', async () => {
    const { run } = create(baseState(), deps(NO_GRANT));
    const result = await run();
    expect(result.batch.seats).toEqual({});
    expect(result.batch.spareSeats).toHaveLength(5);
    expect(result.batch.rosterIds).toEqual([ROSTER_ID]);
    expect(result.sheets.every((s) => s.student === null)).toBe(true);
  });
});

describe('createTeammatePaperBatchV1 — handwritten boxes (layoutVersion 2)', () => {
  const WRITTEN_QUESTIONS = [
    QUESTIONS[0],
    {
      id: 'q-essay',
      type: 'free-response',
      text: 'Explain why',
      correctAnswer: '',
      paperBoxSize: 'S',
    },
    QUESTIONS[1],
  ];
  const writtenState = (quiz: Record<string, unknown> = {}) =>
    baseState({
      docs: {
        [`synced_quizzes/${GROUP_ID}`]: {
          title: 'Unit 3 Common Assessment',
          questions: WRITTEN_QUESTIONS,
          version: 2,
          ...quiz,
        },
      },
    });
  const granted = vi.fn(() => Promise.resolve(true));
  const writtenDeps = (over: Partial<TeammatePrintWriteDeps> = {}) =>
    deps({
      readDriveJson: (_t: string, fileId: string) =>
        Promise.resolve(fileId === ROSTER_FILE_ID ? ROSTER_FILE : null),
      isFeatureGranted: granted,
      ...over,
    });
  const WRITTEN_INPUT = { ...INPUT, written: true };

  it('stamps page maps when the caller has the feature and asked for it', async () => {
    const { run, writes } = create(
      writtenState(),
      writtenDeps(),
      WRITTEN_INPUT
    );
    const result = await run();
    expect(granted).toHaveBeenCalledWith(
      'paper-handwritten-responses',
      null,
      CALLER_UID
    );
    expect(result.batch.layoutVersion).toBe(2);
    expect(result.batch.pageMaps).toHaveLength(1);
    expect(result.batch.pagesPerSheet).toBe(1);
    expect(result.batch.questionCount).toBe(2);
    const items = result.batch.pageMaps?.[0].items ?? [];
    expect(items.map((i) => [i.kind, i.label])).toEqual([
      ['mc', '1'],
      ['written', '2'],
      ['mc', '3'],
    ]);
    expect(batchWrite(writes)?.data.pageMaps).toEqual(result.batch.pageMaps);
    expect(result.testPaper).toEqual([
      expect.objectContaining({ row: 1 }),
      {
        row: 2,
        questionId: 'q-essay',
        text: 'Explain why',
        choices: [],
        written: true,
      },
      expect.objectContaining({ row: 3 }),
    ]);
  });

  describe('custom image boxes', () => {
    const imgQuiz = {
      questions: [
        QUESTIONS[0],
        {
          id: 'q-label',
          type: 'free-response',
          text: 'Label it',
          correctAnswer: '',
          paperBoxStyle: 'image',
          paperBoxImage: {
            id: 'img-1',
            label: 'Cell',
            source: 'image',
            driveFileId: 'drive-1',
          },
        },
      ],
    };
    const styleFor = async (extra: Record<string, unknown>) => {
      const { run } = create(writtenState(imgQuiz), writtenDeps(), {
        ...WRITTEN_INPUT,
        ...extra,
      });
      const result = await run();
      const items = result.batch.pageMaps?.[0].items ?? [];
      const item = items.find((it) => it.questionId === 'q-label');
      return item?.kind === 'written' ? item.style : undefined;
    };

    it('plans an image box where the client loaded the picture', async () => {
      expect(await styleFor({ boxImageQuestionIds: ['q-label'] })).toBe(
        'image'
      );
    });

    it('plans lines for an image the client could not load', async () => {
      expect(await styleFor({ boxImageQuestionIds: ['q-other'] })).not.toBe(
        'image'
      );
    });

    it('plans lines when an older client sends no list', async () => {
      expect(await styleFor({})).not.toBe('image');
    });
  });

  it('prints fill in the blank as lettered write-in lines', async () => {
    const fibQuiz = {
      questions: [
        QUESTIONS[0],
        {
          id: 'q-fib',
          type: 'FIB',
          text: 'The ___ makes ___.',
          correctAnswer: 'cell\u001Fenergy',
        },
      ],
    };
    const { run } = create(writtenState(fibQuiz), writtenDeps(), WRITTEN_INPUT);
    const result = await run();
    const items = result.batch.pageMaps?.[0].items ?? [];
    expect(items.find((i) => i.questionId === 'q-fib')).toMatchObject({
      kind: 'written',
      blanks: 2,
    });
    expect(result.testPaper[1]).toMatchObject({
      text: 'The ___ (a) makes ___ (b).',
      written: true,
    });
    expect(result.blankAnswers).toEqual({ 'q-fib': ['cell', 'energy'] });
  });

  it('prints exactly as before without the opt-in', async () => {
    const { run } = create(writtenState(), writtenDeps(), INPUT);
    const result = await run();
    expect(granted).not.toHaveBeenCalled();
    expect('layoutVersion' in result.batch).toBe(false);
    expect('pageMaps' in result.batch).toBe(false);
    expect(result.testPaper.map((r) => r.row)).toEqual([1, 2]);
  });

  it('prints exactly as before when the caller does not have the feature', async () => {
    const { run } = create(
      writtenState(),
      writtenDeps({ isFeatureGranted: () => Promise.resolve(false) }),
      WRITTEN_INPUT
    );
    const result = await run();
    expect('layoutVersion' in result.batch).toBe(false);
  });

  it('keeps an MC-only quiz on the classic layout even with the feature', async () => {
    const { run } = create(
      writtenState({ questions: [QUESTIONS[0], QUESTIONS[1]] }),
      writtenDeps(),
      WRITTEN_INPUT
    );
    const result = await run();
    expect('layoutVersion' in result.batch).toBe(false);
  });

  it('prints a written-only quiz', async () => {
    const { run } = create(
      writtenState({ questions: [WRITTEN_QUESTIONS[1]] }),
      writtenDeps(),
      WRITTEN_INPUT
    );
    const result = await run();
    expect(result.batch.questionCount).toBe(0);
    expect(result.batch.layoutVersion).toBe(2);
  });

  it('prints matching, ordering and choose all when the client asks', async () => {
    const groupedQuiz = {
      questions: [
        QUESTIONS[0],
        {
          id: 'q-match',
          type: 'Matching',
          text: 'Match them',
          correctAnswer: 'Dog:Bark|Cat:Meow',
          matchingDistractors: ['Moo'],
        },
        {
          id: 'q-order',
          type: 'Ordering',
          text: 'Order them',
          correctAnswer: 'One|Two|Three',
        },
      ],
    };
    const { run } = create(writtenState(groupedQuiz), writtenDeps(), {
      ...INPUT,
      groups: true,
    });
    const result = await run();
    expect(result.batch.layoutVersion).toBe(2);
    expect(result.batch.questionCount).toBe(3);
    const items = result.batch.pageMaps?.[0].items ?? [];
    expect(
      items.map((i) =>
        i.kind === 'mc' ? [i.questionId, i.group ?? null, i.part ?? null] : []
      )
    ).toEqual([
      [QUESTIONS[0].id, null, null],
      ['q-match', 'match', 0],
      ['q-match', 'match', 1],
      ['q-order', 'order', 0],
      ['q-order', 'order', 1],
      ['q-order', 'order', 2],
    ]);
    expect(result.batch.choiceOrder?.['q-order']).not.toEqual([
      'One',
      'Two',
      'Three',
    ]);
    expect(result.testPaper[1]).toMatchObject({
      group: 'match',
      terms: ['Dog', 'Cat'],
    });
    const plain = await create(
      writtenState(groupedQuiz),
      writtenDeps(),
      INPUT
    ).run();
    expect(plain.batch.questionCount).toBe(1);
  });

  describe('bubble rows for drop-down and word bank blanks', () => {
    const blankQuiz = {
      questions: [
        QUESTIONS[0],
        {
          id: 'q-drop',
          type: 'FIB',
          text: 'Ice ___ when ___.',
          correctAnswer: 'melts\u001Fheated',
          blankType: 'dropdown',
          blankChoices: [
            { choices: ['melts', 'freezes'] },
            { choices: ['heated', 'cooled', 'shaken'] },
          ],
        },
        {
          id: 'q-bank',
          type: 'FIB',
          text: 'Steam ___.',
          correctAnswer: 'rises',
          blankType: 'drag',
          wordBank: ['sinks', 'rises', 7],
        },
      ],
    };
    const ASK = { ...WRITTEN_INPUT, groups: true, blanks: true };

    it('prints one row per blank when the caller has the feature', async () => {
      const { run, writes } = create(
        writtenState(blankQuiz),
        writtenDeps(),
        ASK
      );
      const result = await run();
      expect(granted).toHaveBeenCalledWith(
        'paper-teammate-copy-bubbles',
        null,
        CALLER_UID
      );
      const items = result.batch.pageMaps?.[0].items ?? [];
      expect(
        items.flatMap((i) =>
          i.kind === 'mc' && i.group ? [[i.questionId, i.part, i.choices]] : []
        )
      ).toEqual([
        ['q-drop', 0, 2],
        ['q-drop', 1, 3],
        ['q-bank', 0, 2],
      ]);
      expect(result.batch.questionCount).toBe(3);
      expect(batchWrite(writes)?.data).toMatchObject({
        blankChoices: true,
        choiceOrder: {
          'q-drop': ['melts', 'freezes', 'heated', 'cooled', 'shaken'],
        },
      });
      expect(result.testPaper[1]).toEqual({
        row: 2,
        questionId: 'q-drop',
        text: 'Ice ___ (a) when ___ (b).',
        choices: ['melts', 'freezes', 'heated', 'cooled', 'shaken'],
        group: 'blank',
        terms: ['a', 'b'],
        partChoices: [2, 3],
      });
      expect(result.testPaper[2]).toMatchObject({
        group: 'blank',
        terms: [''],
      });
      expect(result.testPaper[2]).not.toHaveProperty('partChoices');
      expect(result.blankAnswers).toBeUndefined();
    });

    it.each([
      ['an older client does not ask', { ...ASK, blanks: undefined }, true],
      ['the caller does not have the feature', ASK, false],
      [
        'only the response sheet prints, with nothing to say what a letter means',
        { ...ASK, answersOnly: true },
        true,
      ],
    ])('prints write-in lines when %s', async (_name, input, has) => {
      const { run } = create(
        writtenState(blankQuiz),
        writtenDeps({
          isFeatureGranted: (id) =>
            Promise.resolve(has || id !== 'paper-teammate-copy-bubbles'),
        }),
        input
      );
      const result = await run();
      expect(
        (result.batch.pageMaps?.[0].items ?? []).map((i) => i.kind)
      ).toEqual(['mc', 'written', 'written']);
      expect(result.batch.blankChoices).toBeUndefined();
      expect(result.blankAnswers).toEqual({
        'q-drop': ['melts', 'heated'],
        'q-bank': ['rises'],
      });
    });
  });

  it('prints a written question inside an "answer any" section', async () => {
    const { run } = create(
      writtenState({
        sections: [{ id: 'sec', title: 'Pick one', chooseCount: 1 }],
        order: [
          { kind: 'question', id: 'q1' },
          { kind: 'section', id: 'sec' },
          { kind: 'question', id: 'q-essay' },
          { kind: 'question', id: 'q2' },
        ],
      }),
      writtenDeps(),
      WRITTEN_INPUT
    );
    const result = await run();
    expect(
      result.batch.pageMaps
        ?.flatMap((m) => m.items)
        .some((i) => i.kind === 'written' && i.questionId === 'q-essay')
    ).toBe(true);
  });

  it('uses the one-column grid when the quiz prints sheet stimuli', async () => {
    const { run } = create(
      writtenState({ paperSheetStimuli: [{ id: 'st1' }] }),
      writtenDeps(),
      WRITTEN_INPUT
    );
    const result = await run();
    expect(result.batch.columnsPerPage).toBe(1);
    expect(result.batch.pageMaps?.[0].grid).toBe(1);
  });

  it('records a response-sheet-only stack so reprints match', async () => {
    const plain = await create(
      writtenState(),
      writtenDeps(),
      WRITTEN_INPUT
    ).run();
    expect(plain.batch.answersOnly).toBeUndefined();
    const { run } = create(writtenState(), writtenDeps(), {
      ...WRITTEN_INPUT,
      answersOnly: true,
    });
    const result = await run();
    expect(result.batch.answersOnly).toBe(true);
    expect(result.batch.editorLetters).toBe(true);
    expect(plain.batch.editorLetters).toBeUndefined();
  });

  describe('score bubbles', () => {
    const scoreRow = (result: { batch: { pageMaps?: unknown[] } }) => {
      const items = (
        (result.batch.pageMaps ?? []) as {
          items: { questionId: string; score?: unknown }[];
        }[]
      ).flatMap((m) => m.items);
      return items.find((i) => i.questionId === 'q-essay')?.score;
    };
    const essay4 = {
      questions: [
        QUESTIONS[0],
        { ...WRITTEN_QUESTIONS[1], paperBoxSize: 'M', points: 4 },
      ],
    };

    it('prints a row sized to the points when the caller has the feature', async () => {
      const result = await create(
        writtenState(essay4),
        writtenDeps(),
        WRITTEN_INPUT
      ).run();
      expect(granted).toHaveBeenCalledWith(
        'paper-score-bubbles',
        null,
        CALLER_UID
      );
      expect(scoreRow(result)).toMatchObject({ tens: 0, ones: 5, points: 4 });
      expect(result.batch.scoreBubbles).toBe(true);
    });

    it('prints no row when the caller does not have the feature', async () => {
      const result = await create(
        writtenState(essay4),
        writtenDeps({
          isFeatureGranted: (id: string) =>
            Promise.resolve(id !== 'paper-score-bubbles'),
        }),
        WRITTEN_INPUT
      ).run();
      expect(scoreRow(result)).toBeUndefined();
    });
  });
});

describe('withdrawTeammatePaperBatchV1 (D22)', () => {
  const BATCH_ID = 'batch-1';
  const WITHDRAW = {
    plcId: PLC_ID,
    targetUid: TARGET_UID,
    plcQuizId: PLC_QUIZ_ID,
    batchId: BATCH_ID,
  };

  const withdrawState = (batch: Doc | undefined): State => {
    const state = baseState();
    if (batch)
      state.docs[`users/${TARGET_UID}/paper_batches/${BATCH_ID}`] = batch;
    return state;
  };

  const run = (state: State, who: DelegatedPrintCaller | null = caller) => {
    const { db, writes } = makeDb(state);
    return {
      writes,
      go: () => handleWithdrawTeammatePaperBatch(db, who, WITHDRAW),
    };
  };

  it('deletes a stack the caller printed and nobody has scanned', async () => {
    const state = withdrawState({
      quizId: THEIR_QUIZ_ID,
      printedByUid: CALLER_UID,
    });
    const { go, writes } = run(state);
    await expect(go()).resolves.toEqual({ deleted: true });
    expect(writes.deletes).toEqual([
      `users/${TARGET_UID}/paper_batches/${BATCH_ID}`,
    ]);
  });

  it('withdraws a stack even when the target fails the joined check', async () => {
    const state = withdrawState({
      quizId: THEIR_QUIZ_ID,
      printedByUid: CALLER_UID,
    });
    state.docs[`plcCreators/${PLC_ID}`] = {
      creatorUid: CALLER_UID,
      rootCreateMs: 100,
    };
    const { go } = run(state);
    await expect(go()).resolves.toEqual({ deleted: true });
  });

  it('refuses a deactivated caller on a claim-free token', async () => {
    const state = withdrawState({
      quizId: THEIR_QUIZ_ID,
      printedByUid: CALLER_UID,
    });
    state.docs['organizations/orono/members/helper@x.org'] = {
      status: 'inactive',
    };
    const { go, writes } = run(state, {
      ...caller,
      claims: { email: 'helper@x.org' },
    });
    await expect(go()).rejects.toMatchObject({ code: 'permission-denied' });
    expect(writes.deletes).toHaveLength(0);
  });

  it('refuses a stack someone else printed', async () => {
    const state = withdrawState({
      quizId: THEIR_QUIZ_ID,
      printedByUid: 'a-different-helper',
    });
    const { go, writes } = run(state);
    await expect(go()).rejects.toMatchObject({ code: 'permission-denied' });
    expect(writes.deletes).toHaveLength(0);
  });

  it('refuses a self-printed stack, which carries no printedByUid', async () => {
    const { go } = run(withdrawState({ quizId: THEIR_QUIZ_ID }));
    await expect(go()).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('refuses once a sheet from the run has been scanned', async () => {
    const state = withdrawState({
      quizId: THEIR_QUIZ_ID,
      printedByUid: CALLER_UID,
    });
    state.collections[`users/${TARGET_UID}/quiz_assignments`] = [
      { id: 'assignment-1', data: { quizId: THEIR_QUIZ_ID } },
    ];
    state.collections['quiz_sessions/assignment-1/responses'] = [
      { id: 'r1', data: { paperBatchId: BATCH_ID } },
    ];
    const { go, writes } = run(state);
    await expect(go()).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(writes.deletes).toHaveLength(0);
  });

  it('refuses a batch with no quiz on it, which cannot be checked for scans', async () => {
    const { go, writes } = run(withdrawState({ printedByUid: CALLER_UID }));
    await expect(go()).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(writes.deletes).toHaveLength(0);
  });

  it('reports a batch that is already gone', async () => {
    const { go } = run(withdrawState(undefined));
    await expect(go()).rejects.toMatchObject({ code: 'not-found' });
  });
});

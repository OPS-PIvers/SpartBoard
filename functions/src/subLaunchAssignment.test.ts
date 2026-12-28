import { describe, it, expect, vi } from 'vitest';
import * as admin from './firebaseAdmin';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
  auth: vi.fn(),
}));

const { isGlobalFeatureGranted } = vi.hoisted(() => ({
  isGlobalFeatureGranted: vi.fn(() => Promise.resolve(true)),
}));
vi.mock('./featureGrant', async (importActual) => ({
  isGlobalFeatureGranted,
  loadTeacherBuildings: (await importActual<typeof import('./featureGrant')>())
    .loadTeacherBuildings,
}));

const { prepareReadAloudAfterTargets } = vi.hoisted(() => ({
  prepareReadAloudAfterTargets: vi.fn(() => Promise.resolve()),
}));
vi.mock('./quizReadAloud', () => ({ prepareReadAloudAfterTargets }));
vi.mock('./secrets', async (importActual) => ({
  ...(await importActual<typeof import('./secrets')>()),
  STUDENT_PSEUDONYM_HMAC_SECRET: { value: () => 'hmac' },
}));

vi.mock('firebase-functions/v2/https', () => ({
  onCall: (_opts: unknown, handler: unknown) => handler,
  HttpsError: class HttpsError extends Error {
    constructor(
      public code: string,
      message: string
    ) {
      super(message);
    }
  },
}));

import {
  findAnswerField,
  vaClipFrom,
  vaNotesFrom,
  glSessionPresentation,
  handleLaunchSubAssignment,
  liveSubLaunchDeps,
  SUB_LAUNCH_READ_ALOUD_DEADLINE_MS,
  publicQuestionFromKey,
  publicQuestionsFromKey,
  sessionSectionsFromKey,
  allocateJoinCode,
  resolveTargeting,
  type SubLaunchCaller,
  type SubLaunchDeps,
} from './subLaunchAssignment';
import type { CarryQuizSupportsArgs } from './subLaunchSupports';

const NOW = 1_700_000_000_000;
const HOST = 'teacher-uid-1';
const SHARE = 'share-1';
const BOARD = 'board-1';
const WIDGET = 'widget-1';
const QUIZ = 'quiz-1';
const DRIVE_FILE = 'drive-file-1';
const ROSTER = 'roster-1';
const ACTIVITY = 'activity-1';
const VA_DRIVE_FILE = 'drive-file-2';

const VA_KEY_QUESTIONS = [
  {
    id: 'v1',
    type: 'MC',
    text: 'What does a leaf absorb?',
    timestamp: 12,
    correctAnswer: 'Light',
    incorrectAnswers: ['Sound'],
  },
  {
    id: 'v1',
    type: 'MC',
    text: 'A duplicate id, which must not inflate the count',
    timestamp: 20,
    correctAnswer: 'Light',
  },
  {
    id: 'v2',
    type: 'FR',
    text: 'Name the pigment',
    timestamp: 40,
    correctAnswer: 'Chlorophyll',
  },
];

const vaSession = (over: Record<string, unknown> = {}) => ({
  status: 'active',
  mode: 'submissions',
  settings: { allowSkipping: false, requireCorrectAnswer: true },
  assignmentName: 'Period 3',
  ...over,
});

const vaAssignment = (over: Record<string, unknown> = {}) => ({
  status: 'active',
  mode: 'submissions',
  className: 'Period 3',
  sessionSettings: { allowSkipping: false, requireCorrectAnswer: true },
  ...over,
});

const vaInput = (over: Record<string, unknown> = {}) => ({
  shareId: SHARE,
  boardId: BOARD,
  widgetId: WIDGET,
  kind: 'videoActivity',
  itemId: ACTIVITY,
  rosterIds: [ROSTER],
  session: vaSession(),
  assignment: vaAssignment(),
  ...over,
});

const GL_SET = 'gl-set-1';

const GL_KEY_STEPS = [
  {
    id: 'g1',
    xPct: 10,
    yPct: 20,
    imageIndex: 0,
    interactionType: 'question',
    tour: { anchorId: 'board-canvas' },
    question: {
      type: 'multiple-choice',
      text: 'Which organ pumps blood?',
      choices: ['Heart', 'Lung'],
      correctAnswer: 'Heart',
    },
  },
  {
    id: 'g1',
    xPct: 30,
    yPct: 30,
    imageIndex: 0,
    interactionType: 'tooltip',
    text: 'A duplicate id, which must not inflate the step count',
  },
  {
    id: 'g2',
    xPct: 50,
    yPct: 60,
    imageIndex: 1,
    interactionType: 'text-popover',
    text: 'Now look at the valves.',
  },
];

const GL_SET_DOC = {
  id: GL_SET,
  title: 'The heart',
  mode: 'guided',
  imageUrls: ['https://example.test/a.png', 'https://example.test/b.png'],
  schemaVersion: 3,
  steps: GL_KEY_STEPS,
};

const glInput = (over: Record<string, unknown> = {}) => ({
  shareId: SHARE,
  boardId: BOARD,
  widgetId: WIDGET,
  kind: 'guidedLearning',
  itemId: GL_SET,
  rosterIds: [ROSTER],
  session: { assignmentMode: 'submissions' },
  assignment: { status: 'active', assignmentMode: 'submissions' },
  ...over,
});

const FC_SET = 'fc-set-1';

const FC_CARDS = [
  { id: 'c1', term: 'Mitochondria', definition: 'Makes ATP' },
  { id: 'c1', term: 'A duplicate id, which must not inflate the deck' },
  { id: 'c2', term: 'Ribosome', definition: 'Builds proteins', starred: true },
];

const FC_SET_DOC = {
  id: FC_SET,
  title: 'Cell biology',
  termLanguage: 'en',
  definitionLanguage: 'es',
  cards: FC_CARDS,
  publicShareId: 'public-link-1',
};

const fcInput = (over: Record<string, unknown> = {}) => ({
  shareId: SHARE,
  boardId: BOARD,
  widgetId: WIDGET,
  kind: 'flashcards',
  itemId: FC_SET,
  rosterIds: [ROSTER],
  session: { status: 'active' },
  assignment: { status: 'active' },
  ...over,
});

const SUB: SubLaunchCaller = {
  uid: 'sub-uid-1',
  email: 'Sub@orono.k12.mn.us',
  emailVerified: true,
  anonymous: false,
  studentRole: false,
};

const KEY_QUESTIONS = [
  {
    id: 'q1',
    type: 'MC',
    text: 'Which phase?',
    timeLimit: 30,
    correctAnswer: 'Anaphase',
    incorrectAnswers: ['Telophase', 'Prophase'],
  },
  {
    id: 'q2',
    type: 'free-response',
    text: 'Name the organelle',
    timeLimit: 60,
    points: 4,
    placeholder: 'Your answer',
  },
];

const session = (over: Record<string, unknown> = {}) => ({
  status: 'waiting',
  sessionMode: 'live',
  currentQuestionIndex: -1,
  ...over,
});

const assignment = (over: Record<string, unknown> = {}) => ({
  status: 'active',
  sessionMode: 'live',
  sessionOptions: { readAloudAll: false },
  ...over,
});

const input = (over: Record<string, unknown> = {}) => ({
  shareId: SHARE,
  boardId: BOARD,
  widgetId: WIDGET,
  kind: 'quiz',
  itemId: QUIZ,
  rosterIds: [ROSTER],
  session: session(),
  assignment: assignment(),
  ...over,
});

interface StubState {
  switchOn?: boolean;
  share?: Record<string, unknown> | null;
  board?: Record<string, unknown> | null;
  key?: Record<string, unknown> | null;
  quiz?: Record<string, unknown> | null;
  roster?: Record<string, unknown> | null;
  vaKey?: Record<string, unknown> | null;
  va?: Record<string, unknown> | null;
  glKey?: Record<string, unknown> | null;
  gl?: Record<string, unknown> | null;
  fcContent?: Record<string, unknown> | null;
  fc?: Record<string, unknown> | null;
}

interface Written {
  path: string;
  data: Record<string, unknown>;
}

function stubDb(state: StubState = {}) {
  const {
    switchOn = true,
    share = {
      hostUid: HOST,
      intendedMode: 'substitute',
      expiresAt: NOW + 86_400_000,
      subEmails: ['sub@orono.k12.mn.us'],
      sharedRosters: [{ id: ROSTER, name: 'Period 3', driveFileId: 'd1' }],
    },
    board = {
      boardId: BOARD,
      dashboard: { widgets: [{ id: WIDGET, type: 'quiz' }] },
    },
    key = {
      payload: {
        quiz: { id: QUIZ, title: 'Cells', questions: KEY_QUESTIONS },
      },
    },
    quiz = { driveFileId: DRIVE_FILE },
    roster = { name: 'Period 3', classlinkClassId: 'class-A' },
    vaKey = {
      payload: {
        activity: {
          id: ACTIVITY,
          title: 'Photosynthesis',
          youtubeUrl: 'https://youtu.be/abc',
          questions: VA_KEY_QUESTIONS,
        },
      },
    },
    va = { driveFileId: VA_DRIVE_FILE },
    glKey = { payload: { set: GL_SET_DOC } },
    gl = { title: 'The heart', driveFileId: 'drive-file-3' },
    fcContent = { payload: { set: FC_SET_DOC } },
    fc = { title: 'Cell biology' },
  } = state;

  const written: Written[] = [];
  const updated: Written[] = [];
  const docs: Record<string, Record<string, unknown> | null> = {
    'admin_settings/sub_launch_as_teacher': { enabled: switchOn },
    [`shared_collections/${SHARE}`]: share,
    [`shared_collections/${SHARE}/boards/${BOARD}`]: board,
    [`shared_collections/${SHARE}/keys/quiz_${QUIZ}`]: key,
    [`users/${HOST}/quizzes/${QUIZ}`]: quiz,
    [`users/${HOST}/rosters/${ROSTER}`]: roster,
    [`shared_collections/${SHARE}/keys/videoActivity_${ACTIVITY}`]: vaKey,
    [`users/${HOST}/video_activities/${ACTIVITY}`]: va,
    [`shared_collections/${SHARE}/keys/guidedLearning_${GL_SET}`]: glKey,
    [`users/${HOST}/guided_learning/${GL_SET}`]: gl,
    [`shared_collections/${SHARE}/content/flashcards_${FC_SET}`]: fcContent,
    [`users/${HOST}/flashcard_sets/${FC_SET}`]: fc,
  };

  const db = {
    doc: (path: string) => ({
      path,
      get: () =>
        Promise.resolve({
          exists: docs[path] != null,
          data: () => docs[path] ?? undefined,
        }),
      collection: () => ({
        limit: () => ({
          get: () => Promise.resolve({ empty: true, docs: [] }),
        }),
      }),
    }),
    collection: () => ({
      doc: () => ({
        get: () => Promise.resolve({ exists: false, data: () => undefined }),
        collection: () => ({
          limit: () => ({
            get: () => Promise.resolve({ empty: true, docs: [] }),
          }),
        }),
      }),
    }),
    batch: () => ({
      set: (ref: { path: string }, data: Record<string, unknown>) => {
        written.push({ path: ref.path, data });
      },
      create: (ref: { path: string }, data: Record<string, unknown>) => {
        written.push({ path: ref.path, data });
      },
      update: (ref: { path: string }, data: Record<string, unknown>) => {
        updated.push({ path: ref.path, data });
      },
      commit: () => Promise.resolve(),
    }),
  };
  return { db: db as never, written, updated };
}

const deps = {
  now: () => NOW,
  newId: () => 'new-session-id',
  newCode: () => 'AB12CD',
  hostHasFeature: () => Promise.resolve(false),
  hostAllowsAnonymousJoin: () => Promise.resolve(true),
};

const launch = (
  state: StubState = {},
  caller: SubLaunchCaller | null = SUB,
  data: unknown = input(),
  runDeps: SubLaunchDeps = deps
) => {
  const { db, written } = stubDb(state);
  return {
    written,
    run: () => handleLaunchSubAssignment(db, caller, data, runDeps),
  };
};

describe('handleLaunchSubAssignment', () => {
  it('writes the session and the teacher’s assignment as the host', async () => {
    const { run, written } = launch();

    const result = await run();

    expect(result).toEqual({ sessionId: 'new-session-id', code: 'AB12CD' });
    expect(written.map((w) => w.path)).toEqual([
      'quiz_sessions/new-session-id',
      `users/${HOST}/quiz_assignments/new-session-id`,
      'quiz_join_codes/AB12CD',
      'quiz_join_codes/AB12CD/sessions/new-session-id',
    ]);
    expect(written[2].data).toEqual({ teacherUid: HOST, createdAt: NOW });
    for (const w of written.slice(0, 2)) {
      expect(w.data.teacherUid).toBe(HOST);
    }
  });

  it('stamps the host’s district outside Orono and leaves Orono unstamped', async () => {
    for (const [claim, want] of [
      ['lakeview', 'lakeview'],
      ['orono', undefined],
      ['', undefined],
    ] as const) {
      const withOrg = { ...deps, hostOrgId: () => Promise.resolve(claim) };
      const { run, written } = launch({}, SUB, input(), withOrg);
      await run();
      expect(written[0].data.orgId).toBe(want);
    }
  });

  it('writes raw class ids for Orono and qualified ones outside it', async () => {
    for (const [orgId, id] of [
      ['', 'class-A'],
      ['orono', 'class-A'],
      ['lakev', 'lakev:class-A'],
    ] as const) {
      const withOrg = { ...deps, hostOrgId: () => Promise.resolve(orgId) };
      const { run, written } = launch({}, SUB, input(), withOrg);
      await run();
      expect(written[0].data).toMatchObject({
        classIds: [id],
        classId: id,
        classPeriodByClassId: { [id]: 'Period 3' },
      });
    }
  });

  it('stamps who launched it and how long they may watch', async () => {
    const { run, written } = launch();

    await run();

    expect(written[0].data.launchedBy).toEqual({
      uid: SUB.uid,
      email: 'sub@orono.k12.mn.us',
      shareId: SHARE,
    });
    expect(written[0].data.subMonitorUids).toEqual([SUB.uid]);
    expect(written[0].data.subMonitorUntil).toBe(NOW + 86_400_000);
  });

  it('resolves the picked roster to its class and period name', async () => {
    const { run, written } = launch();

    await run();

    expect(written[0].data.classIds).toEqual(['class-A']);
    expect(written[0].data.classId).toBe('class-A');
    expect(written[0].data.classPeriodByClassId).toEqual({
      'class-A': 'Period 3',
    });
    expect(written[1].data.targetMode).toBe('class');
    expect(written[1].data.rosterIds).toEqual([ROSTER]);
    expect(written[0].data.rosterIds).toEqual([ROSTER]);
  });

  it('refuses a roster the share does not list', async () => {
    await expect(
      launch({}, SUB, input({ rosterIds: ['roster-9'] })).run()
    ).rejects.toThrow('not one the share covers');
    await expect(
      launch({}, SUB, input({ rosterIds: [ROSTER, 'roster-9'] })).run()
    ).rejects.toThrow('not one the share covers');
  });

  it('refuses a missing roster doc or one with no class', async () => {
    await expect(launch({ roster: null }).run()).rejects.toThrow(
      'no class a student can sign in to'
    );
    await expect(
      launch({ roster: { name: 'Local only' } }).run()
    ).rejects.toThrow('no class a student can sign in to');
  });

  it('refuses a caller who is not signed in', async () => {
    await expect(launch({}, null).run()).rejects.toThrow('Sign in first.');
  });

  it('refuses a student and an anonymous caller', async () => {
    await expect(
      launch({}, { ...SUB, studentRole: true }).run()
    ).rejects.toThrow('staff accounts');
    await expect(launch({}, { ...SUB, anonymous: true }).run()).rejects.toThrow(
      'staff accounts'
    );
  });

  it('refuses an unverified or outside email', async () => {
    await expect(
      launch({}, { ...SUB, emailVerified: false }).run()
    ).rejects.toThrow('verified district account');
    await expect(
      launch({}, { ...SUB, email: 'sub@gmail.com' }).run()
    ).rejects.toThrow('verified district account');
  });

  it('refuses when the kill switch is off or its doc is missing', async () => {
    await expect(launch({ switchOn: false }).run()).rejects.toThrow(
      'turned off'
    );
  });

  it('refuses a share that is missing, not a substitute share, or expired', async () => {
    await expect(launch({ share: null }).run()).rejects.toThrow(
      'no longer exists'
    );
    await expect(
      launch({
        share: {
          hostUid: HOST,
          intendedMode: 'copy',
          expiresAt: NOW + 1000,
          subEmails: ['sub@orono.k12.mn.us'],
        },
      }).run()
    ).rejects.toThrow('not a substitute share');
    await expect(
      launch({
        share: {
          hostUid: HOST,
          intendedMode: 'substitute',
          expiresAt: NOW - 1,
          subEmails: ['sub@orono.k12.mn.us'],
        },
      }).run()
    ).rejects.toThrow('expired');
  });

  it('refuses a district reader the share does not name', async () => {
    await expect(
      launch({
        share: {
          hostUid: HOST,
          intendedMode: 'substitute',
          expiresAt: NOW + 1000,
          subEmails: ['someone.else@orono.k12.mn.us'],
        },
      }).run()
    ).rejects.toThrow('does not name you');
  });

  it('refuses a board or widget that is not in the share', async () => {
    await expect(launch({ board: null }).run()).rejects.toThrow(
      'not in the share'
    );
    await expect(
      launch({
        board: { boardId: BOARD, dashboard: { widgets: [{ id: 'other' }] } },
      }).run()
    ).rejects.toThrow('not on the shared board');
    await expect(
      launch({ board: { widgets: [{ id: WIDGET }] } }).run()
    ).rejects.toThrow('not on the shared board');
  });

  it('refuses an item the share left no key for', async () => {
    await expect(launch({ key: null }).run()).rejects.toThrow(
      'did not leave this activity'
    );
  });

  it('refuses a kind that is not launchable in v1', async () => {
    await expect(
      launch({}, SUB, input({ kind: 'poll' })).run()
    ).rejects.toThrow('cannot be started from a share yet');
  });

  it('refuses a quiz that has left the teacher’s library', async () => {
    await expect(launch({ quiz: null }).run()).rejects.toThrow(
      'no longer in the teacher'
    );
    await expect(launch({ quiz: {} }).run()).rejects.toThrow(
      'no longer in the teacher'
    );
  });

  it('mints the join code itself rather than taking the caller’s', async () => {
    await expect(
      launch({}, SUB, input({ session: session({ code: 'ZZ99ZZ' }) })).run()
    ).rejects.toThrow('code is not yours to set on the session');
    await expect(
      launch(
        {},
        SUB,
        input({ assignment: assignment({ code: 'ZZ99ZZ' }) })
      ).run()
    ).rejects.toThrow('code is not yours to set on the assignment');

    const { run, written } = launch();
    const result = await run();
    expect(result.code).toBe('AB12CD');
    expect(written[0].data.code).toBe('AB12CD');
    expect(written[1].data.code).toBe('AB12CD');
  });

  it('refuses no class, too many classes, and a path as an id', async () => {
    await expect(
      launch({}, SUB, input({ rosterIds: [] })).run()
    ).rejects.toThrow('at least one class');
    await expect(
      launch({}, SUB, input({ rosterIds: Array(21).fill(ROSTER) })).run()
    ).rejects.toThrow('Too many classes');
    await expect(
      launch({}, SUB, input({ boardId: '../other' })).run()
    ).rejects.toThrow('must not be a path');
  });

  it('refuses a payload over the size cap', async () => {
    await expect(
      launch(
        {},
        SUB,
        input({ session: session({ pauseMessage: 'x'.repeat(800_000) }) })
      ).run()
    ).rejects.toThrow('too large to start');
  });
});

describe('the payload allowlist', () => {
  const REFUSED_SESSION_FIELDS = [
    'teacherUid',
    'id',
    'assignmentId',
    'launchedBy',
    'subMonitorUids',
    'subMonitorUntil',
    'plcId',
    'syncGroupId',
    'plcLinkedAt',
    'individualTargeting',
    'rosterIds',
    'classIds',
    'classId',
    'quizId',
    'quizTitle',
    'publicQuestions',
    'totalQuestions',
    'stimuli',
    'bankSlots',
    'revealedAnswers',
    'readAloud',
    'readAloudTextByStimulusId',
    'ltiNrps',
    'ltiAttachment',
    'classroomAttachment',
    'scoreVisibility',
    'scorePublishedAt',
    'protection',
    'mediaResponseEnabled',
    'showLearningTargets',
    'allowStimulusQuotes',
    'allowCrossOut',
    'allowStimulusHighlights',
    'allowLineReader',
    'orderingList',
    'inputSignals',
    'liveLeaderboard',
    'classPeriodByClassId',
  ];

  for (const field of REFUSED_SESSION_FIELDS) {
    it(`refuses ${field} on the session`, async () => {
      await expect(
        launch({}, SUB, input({ session: session({ [field]: 'x' }) })).run()
      ).rejects.toThrow(`${field} is not yours to set on the session`);
    });
  }

  const REFUSED_ASSIGNMENT_FIELDS = [
    'teacherUid',
    'id',
    'createdAt',
    'quizId',
    'quizTitle',
    'quizDriveFileId',
    'localizedFibAnswers',
    'questionSnapshot',
    'plc',
    'sync',
    'rosterIds',
    'classIds',
    'targetMode',
    'targetStudents',
    'overridesByStudentUid',
    'scoreVisibility',
    'protection',
    'classroomAttachment',
    'exportedResponseIds',
    'classPeriodByClassId',
  ];

  for (const field of REFUSED_ASSIGNMENT_FIELDS) {
    it(`refuses ${field} on the assignment`, async () => {
      await expect(
        launch(
          {},
          SUB,
          input({ assignment: assignment({ [field]: 'x' }) })
        ).run()
      ).rejects.toThrow(`${field} is not yours to set on the assignment`);
    });
  }

  it('keeps the run settings it does allow', async () => {
    const { run, written } = launch(
      {},
      SUB,
      input({
        session: session({ blockCopyPaste: true, attemptLimit: 2 }),
        assignment: assignment({ className: 'Period 3' }),
      })
    );

    await run();

    expect(written[0].data.blockCopyPaste).toBe(true);
    expect(written[0].data.attemptLimit).toBe(2);
    expect(written[1].data.className).toBe('Period 3');
  });
});

describe('the run settings the app actually sends', () => {
  const clientSession = {
    status: 'active',
    sessionMode: 'student',
    currentQuestionIndex: 0,
    startedAt: NOW,
    endedAt: null,
    questionPhase: 'answering',
    completenessModel: 1,
    attemptLimit: 1,
    tabWarningsEnabled: true,
    blockCopyPaste: false,
    showResultToStudent: false,
    showCorrectAnswerToStudent: false,
    showCorrectOnBoard: false,
    shuffleQuestions: false,
    shuffleAnswerOptions: true,
    speedBonusEnabled: false,
    streakBonusEnabled: false,
    showPodiumBetweenQuestions: false,
    soundEffectsEnabled: false,
  };
  const clientAssignment = {
    status: 'active',
    mode: 'submissions',
    className: 'Period 3',
    sessionMode: 'student',
    sessionOptions: { tabWarningsEnabled: true, shuffleAnswerOptions: true },
    attemptLimit: 1,
  };

  it('accepts every field, and keeps them on the run', async () => {
    const { run, written } = launch(
      {},
      SUB,
      input({ session: clientSession, assignment: clientAssignment })
    );

    await run();

    expect(written[0].data.status).toBe('active');
    expect(written[0].data.sessionMode).toBe('student');
    expect(written[0].data.currentQuestionIndex).toBe(0);
    expect(written[0].data.questionPhase).toBe('answering');
    expect(written[1].data.className).toBe('Period 3');
    expect(written[1].data.status).toBe('active');
  });
});

describe('launching a video activity', () => {
  const launchVa = (
    state: StubState = {},
    over: Record<string, unknown> = {}
  ) => launch(state, SUB, vaInput(over));

  it('writes the session, its key and the teacher\u2019s assignment', async () => {
    const { run, written } = launchVa();

    const result = await run();

    expect(result).toEqual({ sessionId: 'new-session-id' });
    expect(written.map((w) => w.path)).toEqual([
      'video_activity_sessions/new-session-id',
      'video_activity_sessions/new-session-id/key/answers',
      `users/${HOST}/video_activity_assignments/new-session-id`,
    ]);
    for (const w of written.slice(0, 1).concat(written.slice(2))) {
      expect(w.data.teacherUid).toBe(HOST);
    }
    expect(written[0].data.rosterIds).toEqual([ROSTER]);
  });

  it('keeps the answer key off the session doc', async () => {
    const { run, written } = launchVa();

    await run();

    expect(written[0].data.questions).toEqual([]);
    expect(findAnswerField(written[0].data)).toBeNull();
    expect(findAnswerField(written[2].data)).toBeNull();
  });

  it('puts the key where the grading callable looks for it', async () => {
    const { run, written } = launchVa();

    await run();

    const key = written[1].data as { questions: { id: string }[] };
    expect(key.questions.map((q) => q.id)).toEqual(['v1', 'v2']);
    expect(key.questions[0]).toMatchObject({ correctAnswer: 'Light' });
  });

  it('dedupes the questions by id', async () => {
    const { run, written } = launchVa();

    await run();

    const publicQuestions = written[0].data.publicQuestions as { id: string }[];
    expect(publicQuestions.map((q) => q.id)).toEqual(['v1', 'v2']);
  });

  it('takes the Drive file from the teacher\u2019s own record', async () => {
    const { run, written } = launchVa();

    await run();

    expect(written[2].data.activityDriveFileId).toBe(VA_DRIVE_FILE);
  });

  it('refuses an activity the teacher has since deleted', async () => {
    await expect(launchVa({ va: null }).run()).rejects.toThrow(
      'no longer in the teacher'
    );
  });

  it('refuses a key the share never bundled', async () => {
    await expect(launchVa({ vaKey: null }).run()).rejects.toThrow(
      'did not leave this activity'
    );
  });

  it('refuses a key whose activity is not the one asked for', async () => {
    await expect(
      launchVa({
        vaKey: { payload: { activity: { id: 'other', questions: [] } } },
      }).run()
    ).rejects.toThrow('does not match the share');
  });

  it('refuses an activity with no video', async () => {
    await expect(
      launchVa({
        vaKey: {
          payload: {
            activity: { id: ACTIVITY, questions: VA_KEY_QUESTIONS },
          },
        },
      }).run()
    ).rejects.toThrow('has no video');
  });

  it('refuses an activity with no questions', async () => {
    await expect(
      launchVa({
        vaKey: {
          payload: {
            activity: {
              id: ACTIVITY,
              youtubeUrl: 'https://youtu.be/abc',
              questions: [],
            },
          },
        },
      }).run()
    ).rejects.toThrow('has no questions');
  });

  it('resolves the class the same way a quiz does', async () => {
    const { run, written } = launchVa();

    await run();

    expect(written[0].data.classIds).toEqual(['class-A']);
    expect(written[0].data.classId).toBe('class-A');
    expect(written[2].data.rosterIds).toEqual([ROSTER]);
  });

  it('stamps the sub as its monitor until the share expires', async () => {
    const { run, written } = launchVa();

    await run();

    expect(written[0].data.subMonitorUids).toEqual([SUB.uid]);
    expect(written[0].data.subMonitorUntil).toBe(NOW + 86_400_000);
  });

  it('refuses a session field that is not a run setting', async () => {
    for (const field of [
      'publicQuestions',
      'questions',
      'teacherUid',
      'activityId',
      'subMonitorUids',
      'allowedPins',
    ]) {
      await expect(
        launchVa({}, { session: vaSession({ [field]: 'x' }) }).run()
      ).rejects.toThrow(`${field} is not yours to set on the session.`);
    }
  });

  it('refuses an assignment field that is not a run setting', async () => {
    for (const field of ['activityDriveFileId', 'teacherUid', 'plc', 'id']) {
      await expect(
        launchVa({}, { assignment: vaAssignment({ [field]: 'x' }) }).run()
      ).rejects.toThrow(`${field} is not yours to set on the assignment.`);
    }
  });

  it('keeps the run settings it was sent', async () => {
    const { run, written } = launchVa();

    await run();

    expect(written[0].data.status).toBe('active');
    expect(written[0].data.mode).toBe('submissions');
    expect(written[0].data.settings).toEqual({
      allowSkipping: false,
      requireCorrectAnswer: true,
    });
    expect(written[2].data.className).toBe('Period 3');
  });

  describe('live', () => {
    const liveOver = {
      session: vaSession({ sessionMode: 'teacher' }),
      assignment: vaAssignment({ sessionMode: 'teacher' }),
    };
    const liveDeps = (granted: string[]) => ({
      ...deps,
      hostHasFeature: vi.fn((_db: unknown, _uid: string, featureId: string) =>
        Promise.resolve(granted.includes(featureId))
      ),
    });

    it('starts a waiting live run when the host has both flags', async () => {
      const runDeps = liveDeps([
        'video-activity-live',
        'video-activity-live-launch',
      ]);
      const { run, written } = launch({}, SUB, vaInput(liveOver), runDeps);

      await run();

      expect(runDeps.hostHasFeature).toHaveBeenCalledWith(
        expect.anything(),
        HOST,
        'video-activity-live-launch'
      );
      const session = written[0].data;
      expect(session.sessionMode).toBe('teacher');
      expect(session.status).toBe('waiting');
      expect(session.settings).toEqual({
        autoPlay: false,
        requireCorrectAnswer: false,
        allowSkipping: true,
      });
      expect(session.live).toEqual({
        currentQuestionId: null,
        questionPhase: 'closed',
        resultsShown: false,
        answerRevealed: false,
        askedQuestionIds: [],
        skippedQuestionIds: [],
        playheadSeconds: 0,
        updatedAt: NOW,
      });
      expect(session.sessionOptions).toMatchObject({ attemptLimit: 1 });
      expect(written[2].data.sessionMode).toBe('teacher');
      expect(written[2].data.sessionSettings).toEqual(session.settings);
      expect(written[2].data.sessionOptions).toEqual(session.sessionOptions);
    });

    it('refuses a live run without the launch flag', async () => {
      const { run, written } = launch(
        {},
        SUB,
        vaInput(liveOver),
        liveDeps(['video-activity-live'])
      );

      await expect(run()).rejects.toMatchObject({ code: 'permission-denied' });
      expect(written).toEqual([]);
    });

    it('refuses a live run without the live flag', async () => {
      const { run } = launch(
        {},
        SUB,
        vaInput(liveOver),
        liveDeps(['video-activity-live-launch'])
      );

      await expect(run()).rejects.toMatchObject({ code: 'permission-denied' });
    });

    it('refuses a pacing it does not know or that does not match', async () => {
      await expect(
        launchVa({}, { session: vaSession({ sessionMode: 'class' }) }).run()
      ).rejects.toMatchObject({ code: 'invalid-argument' });
      await expect(
        launchVa(
          {},
          {
            session: vaSession({ sessionMode: 'student' }),
            assignment: vaAssignment({ sessionMode: 'teacher' }),
          }
        ).run()
      ).rejects.toMatchObject({ code: 'invalid-argument' });
    });

    it('keeps a self-paced run self-paced without asking for the flags', async () => {
      const runDeps = liveDeps([]);
      const { run, written } = launch({}, SUB, vaInput(), runDeps);

      await run();

      expect(written[0].data.sessionMode).toBeUndefined();
      expect(written[0].data.live).toBeUndefined();
      expect(written[0].data.status).toBe('active');
      expect(runDeps.hostHasFeature).not.toHaveBeenCalledWith(
        expect.anything(),
        HOST,
        'video-activity-live-launch'
      );
    });
  });
});

describe('the content the session carries', () => {
  it('derives the questions, title and counts from the key', async () => {
    const { run, written } = launch();

    await run();

    const data = written[0].data as {
      quizId: string;
      quizTitle: string;
      totalQuestions: number;
      publicQuestions: Record<string, unknown>[];
    };
    expect(data.quizId).toBe(QUIZ);
    expect(data.quizTitle).toBe('Cells');
    expect(data.totalQuestions).toBe(2);
    expect(data.publicQuestions.map((q) => q.id)).toEqual(['q1', 'q2']);
    expect(written[1].data.quizDriveFileId).toBe(DRIVE_FILE);
  });

  it('carries no answer-bearing field at any depth', async () => {
    const { run, written } = launch();

    await run();

    expect(findAnswerField(written[0].data)).toBeNull();
    expect(findAnswerField(written[1].data)).toBeNull();
  });

  it('leaves media responses and learning targets off', async () => {
    const { run, written } = launch();

    await run();

    expect(written[0].data.mediaResponseEnabled).toBe(false);
    expect(written[0].data.showLearningTargets).toBe(false);
  });

  it('lets students quote from passages when the host has the flag', async () => {
    const hostHasFeature = vi.fn(() => Promise.resolve(true));
    const { run, written } = launch({}, SUB, input(), {
      ...deps,
      hostHasFeature,
    });

    await run();

    expect(hostHasFeature).toHaveBeenCalledWith(
      expect.anything(),
      HOST,
      'quiz-stimulus-quotes'
    );
    expect(written[0].data.allowStimulusQuotes).toBe(true);
  });

  it('leaves passage quotes unstamped without the host’s flag', async () => {
    const { run, written } = launch();

    await run();

    expect(written[0].data).not.toHaveProperty('allowStimulusQuotes');
  });

  it('lets students cross out choices', async () => {
    const { run, written } = launch();

    await run();

    expect(written[0].data.allowCrossOut).toBe(true);
  });

  it('turns on highlights and the guide bar when the host has the flag', async () => {
    const hostHasFeature = vi.fn((...args: unknown[]) =>
      Promise.resolve(args[2] === 'quiz-passage-tools')
    );
    const { run, written } = launch({}, SUB, input(), {
      ...deps,
      hostHasFeature,
    });

    await run();

    expect(written[0].data.allowStimulusHighlights).toBe(true);
    expect(written[0].data.allowLineReader).toBe(true);
  });

  it('leaves highlights and the guide bar off without the host’s flag', async () => {
    const { run, written } = launch();

    await run();

    expect(written[0].data).not.toHaveProperty('allowStimulusHighlights');
    expect(written[0].data).not.toHaveProperty('allowLineReader');
  });

  it('always stamps the one-list Ordering layout', async () => {
    const { run, written } = launch();

    await run();

    expect(written[0].data.orderingList).toBe(true);
  });

  it('stamps input signals only when the host has the flag', async () => {
    const off = launch();
    await off.run();
    expect(off.written[0].data).not.toHaveProperty('inputSignals');

    const hostHasFeature = vi.fn(() => Promise.resolve(true));
    const on = launch({}, SUB, input(), { ...deps, hostHasFeature });
    await on.run();
    expect(hostHasFeature).toHaveBeenCalledWith(
      expect.anything(),
      HOST,
      'input-signals'
    );
    expect(on.written[0].data.inputSignals).toBe(true);
  });

  it('carries the key’s sections into the session', async () => {
    const sessionSections = [
      {
        id: 's1',
        title: 'Part A',
        directions: 'Pick one.',
        chooseCount: 1,
        questionIds: ['q1', 'q2'],
      },
    ];
    const { run, written } = launch({
      key: {
        payload: {
          quiz: {
            id: QUIZ,
            title: 'Cells',
            questions: KEY_QUESTIONS,
            sessionSections,
          },
        },
      },
    });

    await run();

    expect(written[0].data.sections).toEqual(sessionSections);
  });

  it('leaves sections off a key that has none', async () => {
    const { run, written } = launch();

    await run();

    expect(written[0].data).not.toHaveProperty('sections');
  });

  describe('with a question bank pull', () => {
    const poolQuestion = (id: string) => ({
      id,
      type: 'MC',
      text: id,
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
    });
    const bankSlot = {
      id: 'slot-1',
      count: 2,
      points: 1,
      poolQuestionIds: ['b1', 'b2', 'b3'],
      position: 2,
    };
    const launchBankQuiz = (over: Record<string, unknown> = {}) =>
      launch({
        key: {
          payload: {
            quiz: {
              id: QUIZ,
              title: 'Cells',
              questions: [
                ...KEY_QUESTIONS,
                ...['b1', 'b2', 'b3'].map(poolQuestion),
              ],
              sessionBankSlots: [bankSlot],
              resolvedDriveFileId: 'resolved-file-1',
              ...over,
            },
          },
        },
      });

    it('launches the fixed questions and the pool, counting only the draw', async () => {
      const { run, written } = launchBankQuiz();

      await run();

      const session = written[0].data as {
        publicQuestions: { id: string }[];
        totalQuestions: number;
        bankSlots: unknown;
      };
      expect(session.publicQuestions.map((q) => q.id)).toEqual([
        'q1',
        'q2',
        'b1',
        'b2',
        'b3',
      ]);
      expect(session.bankSlots).toEqual([bankSlot]);
      expect(session.totalQuestions).toBe(4);
      expect(findAnswerField(session)).toBeNull();
    });

    it('points the teacher’s assignment at the copy with the bank questions', async () => {
      const { run, written } = launchBankQuiz();

      await run();

      expect(written[1].data.quizDriveFileId).toBe('resolved-file-1');
      expect(written[1].data.resolvedDriveFileId).toBe('resolved-file-1');
    });

    it('never draws more than the questions that reached the session', async () => {
      const { run, written } = launchBankQuiz({
        sessionBankSlots: [
          { ...bankSlot, count: 3, poolQuestionIds: ['b1', 'gone', 'b2'] },
        ],
      });

      await run();

      expect(written[0].data.bankSlots).toEqual([
        { ...bankSlot, count: 2, poolQuestionIds: ['b1', 'b2'] },
      ]);
    });
  });

  it('leaves bank pulls off a key that has none', async () => {
    const { run, written } = launch();

    await run();

    expect(written[0].data).not.toHaveProperty('bankSlots');
    expect(written[1].data).not.toHaveProperty('resolvedDriveFileId');
  });

  it('refuses a key whose quiz has no questions', async () => {
    await expect(
      launch({
        key: { payload: { quiz: { id: QUIZ, title: 'Cells', questions: [] } } },
      }).run()
    ).rejects.toThrow('no questions');
  });
});

describe('findAnswerField', () => {
  it('finds an answer key nested anywhere', () => {
    expect(findAnswerField({ a: [{ b: { correctAnswer: 'x' } }] })).toBe(
      'correctAnswer'
    );
    expect(findAnswerField({ questions: [{ acceptableVariants: [] }] })).toBe(
      'acceptableVariants'
    );
    expect(findAnswerField({ a: { revealedAnswers: {} } })).toBe(
      'revealedAnswers'
    );
    expect(findAnswerField({ a: [{ b: { text: 'x' } }] })).toBeNull();
  });
});

describe('publicQuestionFromKey', () => {
  it('serves linked parts and the selection limit without the key', () => {
    const q = {
      id: 'b',
      type: 'MA',
      text: 'Which details?',
      correctAnswer: 'x|y',
      incorrectAnswers: ['z'],
      partGroup: 'g',
      needsPartA: true,
      selectCount: 2,
    };
    expect(publicQuestionFromKey(q)).toMatchObject({
      partGroup: 'g',
      needsPartA: true,
      selectCount: 2,
    });
    expect(publicQuestionFromKey(q)).not.toHaveProperty('correctAnswer');
    expect(publicQuestionFromKey({ ...q, selectCount: 9 })).not.toHaveProperty(
      'selectCount'
    );
  });

  it('carries a recorded prompt and drops a malformed one', () => {
    const audio = {
      driveFileId: 'f1',
      durationSec: 3.5,
      mimeType: 'audio/mp4',
    };
    expect(
      publicQuestionFromKey({
        id: 'a1',
        type: 'MC',
        text: '',
        correctAnswer: 'x',
        promptAudio: audio,
      }).promptAudio
    ).toEqual(audio);
    expect(
      publicQuestionFromKey({
        id: 'a2',
        type: 'MC',
        text: 'x',
        correctAnswer: 'x',
        promptAudio: { durationSec: 3 },
      }).promptAudio
    ).toBeUndefined();
  });

  it('carries a known answer keyboard on typed questions only', () => {
    expect(
      publicQuestionFromKey({
        id: 'f1',
        type: 'FIB',
        text: 'Simplify 6/8.',
        correctAnswer: '3/4',
        answerKeyboard: 'math',
      }).answerKeyboard
    ).toBe('math');
    expect(
      publicQuestionFromKey({
        id: 'f2',
        type: 'FIB',
        text: 'x',
        correctAnswer: 'y',
        answerKeyboard: 'xx',
      }).answerKeyboard
    ).toBeUndefined();
    expect(
      publicQuestionFromKey({
        id: 'm1',
        type: 'MC',
        text: 'x',
        correctAnswer: 'a',
        incorrectAnswers: ['b'],
        answerKeyboard: 'math',
      }).answerKeyboard
    ).toBeUndefined();
  });

  it('shuffles the MC choices and keeps no correct answer', () => {
    const q = publicQuestionFromKey(KEY_QUESTIONS[0]);

    expect(q.id).toBe('q1');
    expect(q.correctAnswer).toBeUndefined();
    expect((q.choices as string[]).slice().sort()).toEqual([
      'Anaphase',
      'Prophase',
      'Telophase',
    ]);
  });

  it('shuffles every choose-all option together and keeps no key', () => {
    const q = publicQuestionFromKey({
      id: 'q9',
      type: 'MA',
      text: 'Which are mammals?',
      correctAnswer: 'Whale|Bat',
      incorrectAnswers: ['Shark', ''],
    });

    expect(q.correctAnswer).toBeUndefined();
    expect(q.incorrectAnswers).toBeUndefined();
    expect((q.choices as string[]).slice().sort()).toEqual([
      'Bat',
      'Shark',
      'Whale',
    ]);
  });

  it('mixes matching distractors into the right column without listing them', () => {
    const q = publicQuestionFromKey({
      id: 'q3',
      type: 'Matching',
      text: 'Pair them',
      correctAnswer: 'Mitochondria:Energy|Nucleus:DNA',
      matchingDistractors: ['Waste'],
    });

    expect(q.matchingLeft).toEqual(['Mitochondria', 'Nucleus']);
    expect((q.matchingRight as string[]).slice().sort()).toEqual([
      'DNA',
      'Energy',
      'Waste',
    ]);
    expect(q.matchingDistractors).toBeUndefined();
  });

  it('keeps a definition that contains a colon intact', () => {
    const q = publicQuestionFromKey({
      id: 'q4',
      type: 'Matching',
      text: 'When?',
      correctAnswer: 'First period:9:00 AM',
    });

    expect(q.matchingRight).toEqual(['9:00 AM']);
  });

  it('shuffles ordering items and keeps free-response bounds', () => {
    const ordering = publicQuestionFromKey({
      id: 'q5',
      type: 'Ordering',
      text: 'Sequence',
      correctAnswer: 'One|Two|Three',
    });
    expect((ordering.orderingItems as string[]).slice().sort()).toEqual([
      'One',
      'Three',
      'Two',
    ]);

    const pictured = publicQuestionFromKey({
      id: 'q5b',
      type: 'Ordering',
      text: 'Sequence',
      correctAnswer: 'One|Two|Three',
      orderingImages: ['https://img/1', 'http://img/2', ''],
    });
    const want: Record<string, string> = {
      One: 'https://img/1',
      Two: '',
      Three: '',
    };
    (pictured.orderingItems as string[]).forEach((item, i) =>
      expect((pictured.orderingImages as string[])[i]).toBe(want[item])
    );
    expect('orderingImages' in ordering).toBe(false);

    const choice = publicQuestionFromKey({
      id: 'q7',
      type: 'MC',
      text: 'Pick',
      correctAnswer: 'A',
      incorrectAnswers: ['B'],
      answerImages: [
        { text: 'B', url: 'https://img/b' },
        { text: 'A', url: 'http://img/a' },
      ],
    });
    (choice.choices as string[]).forEach((label, i) =>
      expect((choice.choiceImages as string[])[i]).toBe(
        label === 'B' ? 'https://img/b' : ''
      )
    );
    expect('answerImages' in choice).toBe(false);

    const matched = publicQuestionFromKey({
      id: 'q8',
      type: 'Matching',
      text: 'Match',
      correctAnswer: 'Dog:Mammal|Frog:Amphibian',
      matchingDistractors: ['Reptile'],
      matchingTermImages: [{ text: 'Frog', url: 'https://img/frog' }],
      answerImages: [{ text: 'Reptile', url: 'https://img/reptile' }],
    });
    expect(matched.matchingLeftImages).toEqual(['', 'https://img/frog']);
    (matched.matchingRight as string[]).forEach((label, i) =>
      expect((matched.matchingRightImages as string[])[i]).toBe(
        label === 'Reptile' ? 'https://img/reptile' : ''
      )
    );

    const fr = publicQuestionFromKey({
      id: 'q6',
      type: 'free-response',
      text: 'Explain',
      minWords: 20,
      enforceWordLimit: true,
    });
    expect(fr.minWords).toBe(20);
    expect(fr.enforceWordLimit).toBe(true);
  });
});

describe('publicQuestionsFromKey', () => {
  it('drops malformed and duplicate questions, and refuses an empty key', () => {
    const out = publicQuestionsFromKey([
      { id: 'q1', type: 'MC', text: 'A', correctAnswer: 'x' },
      { id: 'q1', type: 'MC', text: 'A again', correctAnswer: 'x' },
      { id: 'q2', type: 'MC' },
      'not an object',
    ]);

    expect(out.map((q) => q.id)).toEqual(['q1']);
    expect(() => publicQuestionsFromKey([])).toThrow('no questions');
    expect(() => publicQuestionsFromKey([{ nope: true }])).toThrow(
      'no usable questions'
    );
  });

  it('refuses a dropdown or drag blank whose answer cannot be picked', () => {
    const SEP = '\u001F';
    const dropdown = (answer: string) => ({
      id: 'q1',
      type: 'FIB',
      text: 'Ice ___',
      correctAnswer: answer,
      blankType: 'dropdown',
      blankChoices: [{ choices: ['freezes', 'melts'] }],
    });
    expect(publicQuestionsFromKey([dropdown('Melts')])).toHaveLength(1);
    expect(() => publicQuestionsFromKey([dropdown('boils')])).toThrow(
      'Question 1 has a blank that cannot be answered.'
    );
    const drag = (wordBank: string[], reuse = false) => ({
      id: 'q2',
      type: 'FIB',
      text: '___ and ___',
      correctAnswer: `heat${SEP}heat`,
      blankType: 'drag',
      wordBank,
      wordBankReuse: reuse,
    });
    expect(
      publicQuestionsFromKey([drag(['heat', 'heat', 'light'])])
    ).toHaveLength(1);
    expect(() => publicQuestionsFromKey([drag(['heat', 'light'])])).toThrow(
      'cannot be answered'
    );
    expect(
      publicQuestionsFromKey([drag(['heat', 'light'], true)])
    ).toHaveLength(1);
  });
});

describe('sessionSectionsFromKey', () => {
  const questions = [{ id: 'q1' }, { id: 'q2' }];

  it('keeps clean sections and drops unknown question ids', () => {
    expect(
      sessionSectionsFromKey(
        [
          {
            id: 's1',
            title: 'A',
            chooseCount: 1,
            questionIds: ['q1', 'gone', 7],
          },
        ],
        questions
      )
    ).toEqual([
      {
        id: 's1',
        title: 'A',
        chooseCount: 1,
        questionIds: ['q1'],
      },
    ]);
  });

  it('keeps which questions are parts of one question', () => {
    const [section] = sessionSectionsFromKey(
      [
        {
          id: 's1',
          title: 'A',
          questionIds: ['q1', 'q2'],
          partGroups: { q1: 'g', q2: 'g', gone: 'g' },
        },
      ],
      questions
    );
    expect(section.partGroups).toEqual({ q1: 'g', q2: 'g' });
  });

  it('carries not-scored and a valid award, and drops a bad one', () => {
    const run = (extra: Record<string, unknown>) =>
      sessionSectionsFromKey(
        [{ id: 's1', title: 'A', questionIds: ['q1'], ...extra }],
        questions
      )[0];
    expect(run({ notScored: true, awardPoints: 2 })).toMatchObject({
      notScored: true,
      awardPoints: 2,
    });
    for (const bad of [
      { notScored: true, awardPoints: '2' },
      { notScored: true, awardPoints: 2.5 },
      { awardPoints: 2 },
    ])
      expect(run(bad)).not.toHaveProperty('awardPoints');
  });

  it('drops stopAfter because a sub cannot open the next part', () => {
    expect(
      sessionSectionsFromKey(
        [{ id: 's1', title: 'A', stopAfter: true, questionIds: ['q1'] }],
        questions
      )
    ).toEqual([{ id: 's1', title: 'A', questionIds: ['q1'] }]);
  });

  it('claims each question once across sections', () => {
    expect(
      sessionSectionsFromKey(
        [
          { id: 's1', title: 'A', questionIds: ['q1', 'q1'] },
          { id: 's2', title: 'B', questionIds: ['q1', 'q2'] },
        ],
        questions
      )
    ).toEqual([
      { id: 's1', title: 'A', questionIds: ['q1'] },
      { id: 's2', title: 'B', questionIds: ['q2'] },
    ]);
  });

  it('drops malformed and empty sections', () => {
    expect(
      sessionSectionsFromKey(
        [
          null,
          { id: 's1' },
          { id: 's2', title: 'B', questionIds: ['gone'] },
          { id: 's3', title: 'C', chooseCount: 0, questionIds: ['q2'] },
        ],
        questions
      )
    ).toEqual([{ id: 's3', title: 'C', questionIds: ['q2'] }]);
    expect(sessionSectionsFromKey(undefined, questions)).toEqual([]);
  });
});

describe('resolveTargeting', () => {
  const stub = (docs: Record<string, Record<string, unknown> | null>) =>
    ({
      doc: (path: string) => ({
        get: () =>
          Promise.resolve({
            exists: docs[path] != null,
            data: () => docs[path] ?? undefined,
          }),
      }),
    }) as never;

  const DOCS = {
    'users/h/rosters/r1': { name: 'Period 1', classlinkClassId: 'cl-1' },
    'users/h/rosters/r2': { name: 'Period 2', testClassId: 'test-2' },
    'users/h/rosters/r3': { name: 'Local only' },
  };
  const SHARED = [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }];

  it('resolves each picked roster to its class and period name', async () => {
    const out = await resolveTargeting(stub(DOCS), 'h', SHARED, ['r1', 'r2']);

    expect(out.classIds).toEqual(['cl-1', 'test-2']);
    expect(out.classPeriodByClassId).toEqual({
      'cl-1': 'Period 1',
      'test-2': 'Period 2',
    });
  });

  it('refuses a roster the share does not list', async () => {
    await expect(
      resolveTargeting(stub(DOCS), 'h', SHARED, ['r1', 'r9'])
    ).rejects.toThrow('not one the share covers');
    await expect(
      resolveTargeting(stub(DOCS), 'h', undefined, ['r1'])
    ).rejects.toThrow('not one the share covers');
  });

  it('never treats a path or a non-string as a listed roster', async () => {
    await expect(
      resolveTargeting(
        stub(DOCS),
        'h',
        [{ id: '../../other' }],
        ['../../other']
      )
    ).rejects.toThrow('not one the share covers');
    await expect(
      resolveTargeting(stub(DOCS), 'h', [{ id: 7 }, 'r1'], ['r1'])
    ).rejects.toThrow('not one the share covers');
  });

  it('refuses when no picked roster carries a class', async () => {
    await expect(
      resolveTargeting(stub(DOCS), 'h', SHARED, ['r3'])
    ).rejects.toThrow('no class a student can sign in to');
  });

  it("keeps only classes on the host's verified list", async () => {
    const docs = {
      ...DOCS,
      'verified_classes/h': { ids: ['test-2'], classlinkAt: 1 },
    };
    const out = await resolveTargeting(stub(docs), 'h', SHARED, ['r1', 'r2']);
    expect(out.classIds).toEqual(['test-2']);
    expect(out.classPeriodByClassId).toEqual({ 'test-2': 'Period 2' });
    await expect(
      resolveTargeting(stub(docs), 'h', SHARED, ['r1'])
    ).rejects.toThrow('no class a student can sign in to');
  });

  it('keeps one unlisted LMS class in first place before enforce, as the rule does', async () => {
    const docs = {
      ...DOCS,
      'users/h/rosters/r4': { name: 'LTI', classlinkClassId: 'schoology:7' },
      'verified_classes/h': { ids: ['test-2'], classlinkAt: 1 },
    };
    const shared = [...SHARED, { id: 'r4' }];
    const first = await resolveTargeting(stub(docs), 'h', shared, ['r4', 'r2']);
    expect(first.classIds).toEqual(['schoology:7', 'test-2']);
    const later = await resolveTargeting(stub(docs), 'h', shared, ['r2', 'r4']);
    expect(later.classIds).toEqual(['test-2']);
    const enforced = {
      ...docs,
      'admin_settings/verified_classes_fill': { enforce: true },
    };
    const off = await resolveTargeting(stub(enforced), 'h', shared, [
      'r4',
      'r2',
    ]);
    expect(off.classIds).toEqual(['test-2']);
  });
});

describe('allocateJoinCode', () => {
  const stub = (
    pointersByCode: Record<string, string[]>,
    statusById: Record<string, string>,
    ownerByCode: Record<string, string> = {}
  ) =>
    ({
      collection: () => ({
        doc: (code: string) => ({
          get: () =>
            Promise.resolve({
              exists: code in ownerByCode,
              data: () => ({ teacherUid: ownerByCode[code] }),
            }),
          collection: () => ({
            limit: () => ({
              get: () => {
                const ids = pointersByCode[code] ?? [];
                return Promise.resolve({
                  empty: ids.length === 0,
                  docs: ids.map((id) => ({ id })),
                });
              },
            }),
          }),
        }),
      }),
      doc: (path: string) => ({
        get: () =>
          Promise.resolve({
            data: () => {
              const id = path.split('/')[1];
              return statusById[id] ? { status: statusById[id] } : undefined;
            },
          }),
      }),
    }) as never;

  it('takes an unused code straight away', async () => {
    const out = await allocateJoinCode(stub({}, {}), () => 'FREE01');

    expect(out).toBe('FREE01');
  });

  it('reuses a code whose sessions have all ended', async () => {
    const out = await allocateJoinCode(
      stub({ OLD001: ['s1', 's2'] }, { s1: 'ended', s2: 'ended' }),
      () => 'OLD001'
    );

    expect(out).toBe('OLD001');
  });

  it('skips a code another live session still holds', async () => {
    const codes = ['TAKEN1', 'TAKEN1', 'SPARE1'];
    let i = 0;

    const out = await allocateJoinCode(
      stub({ TAKEN1: ['live'] }, { live: 'active' }),
      () => codes[i++]
    );

    expect(out).toBe('SPARE1');
  });

  it('skips a code another account has claimed', async () => {
    const codes = ['OWNED1', 'SPARE2'];
    let i = 0;

    const out = await allocateJoinCode(
      stub({}, {}, { OWNED1: 'someone-else' }),
      () => codes[i++]
    );

    expect(out).toBe('SPARE2');
  });

  it('gives up after five tries rather than refusing the launch', async () => {
    let tries = 0;

    const out = await allocateJoinCode(
      stub({ BUSY01: ['live'] }, { live: 'waiting' }),
      () => {
        tries += 1;
        return 'BUSY01';
      }
    );

    expect(out).toBe('BUSY01');
    expect(tries).toBe(6);
  });
});

describe('launching a guided activity', () => {
  const launchGl = (
    state: StubState = {},
    over: Record<string, unknown> = {}
  ) => launch(state, SUB, glInput(over));

  it('writes the session and the teacher’s assignment', async () => {
    const { run, written } = launchGl();

    const result = await run();

    expect(result).toEqual({ sessionId: 'new-session-id' });
    expect(written.map((w) => w.path)).toEqual([
      'guided_learning_sessions/new-session-id',
      `users/${HOST}/guided_learning_assignments/new-session-id`,
    ]);
    for (const w of written) expect(w.data.teacherUid).toBe(HOST);
  });

  it('writes no answer key anywhere', async () => {
    const { run, written } = launchGl();

    await run();

    expect(written.some((w) => w.path.includes('/key'))).toBe(false);
    for (const w of written) expect(findAnswerField(w.data)).toBeNull();
    expect(JSON.stringify(written)).not.toContain('correctAnswer');
  });

  it('ships the steps a student plays, and nothing teacher-only', async () => {
    const { run, written } = launchGl();

    await run();

    const steps = written[0].data.publicSteps as Record<string, unknown>[];
    const question = steps[0].question as { choices: string[] };
    expect([...question.choices].sort()).toEqual(['Heart', 'Lung']);
    expect(steps[0].tour).toBeUndefined();
  });

  it('counts a repeated step id once', async () => {
    const { run, written } = launchGl();

    await run();

    const steps = written[0].data.publicSteps as { id: string }[];
    expect(steps.map((s) => s.id)).toEqual(['g1', 'g2']);
  });

  it('mirrors what the player needs to draw the activity', async () => {
    const { run, written } = launchGl();

    await run();

    expect(written[0].data.title).toBe('The heart');
    expect(written[0].data.mode).toBe('guided');
    expect(written[0].data.imageUrls).toEqual([
      'https://example.test/a.png',
      'https://example.test/b.png',
    ]);
    expect(written[0].data.schemaVersion).toBe(3);
    expect(written[0].data.createdAt).toBe(NOW);
  });

  it('falls back to guided when the set names no usable play mode', async () => {
    const { run, written } = launchGl({
      glKey: { payload: { set: { ...GL_SET_DOC, mode: 'nonsense' } } },
    });

    await run();

    expect(written[0].data.mode).toBe('guided');
  });

  it('targets the classes the picked rosters resolve to', async () => {
    const { run, written } = launchGl();

    await run();

    expect(written[0].data.classIds).toEqual(['class-A']);
    expect(written[0].data.classId).toBe('class-A');
    expect(written[0].data.periodNames).toEqual(['Period 3']);
    expect(written[0].data.rosterIds).toEqual([ROSTER]);
  });

  it('leaves the teacher a row they can find and grade', async () => {
    const { run, written } = launchGl();

    await run();

    expect(written[1].data).toMatchObject({
      id: 'new-session-id',
      sessionId: 'new-session-id',
      setId: GL_SET,
      setTitle: 'The heart',
      status: 'active',
      source: 'personal',
      targetMode: 'class',
      rosterIds: [ROSTER],
      archivedAt: null,
    });
  });

  it('lets the sub watch the run until the share expires', async () => {
    const { run, written } = launchGl();

    await run();

    expect(written[0].data.subMonitorUids).toEqual([SUB.uid]);
    expect(written[0].data.subMonitorUntil).toBe(NOW + 86_400_000);
    expect(written[0].data.launchedBy).toEqual({
      uid: SUB.uid,
      email: 'sub@orono.k12.mn.us',
      shareId: SHARE,
    });
  });

  it('refuses a key the teacher never left', async () => {
    await expect(launchGl({ glKey: null }).run()).rejects.toThrow(
      'did not leave this activity'
    );
  });

  it('refuses a key for a different set', async () => {
    await expect(
      launchGl({
        glKey: { payload: { set: { ...GL_SET_DOC, id: 'other-set' } } },
      }).run()
    ).rejects.toThrow('does not match the share');
  });

  it('refuses a set with no steps to play', async () => {
    await expect(
      launchGl({
        glKey: { payload: { set: { ...GL_SET_DOC, steps: [] } } },
      }).run()
    ).rejects.toThrow('has no steps');
    await expect(
      launchGl({
        glKey: { payload: { set: { ...GL_SET_DOC, steps: [{ xPct: 1 }] } } },
      }).run()
    ).rejects.toThrow('no usable steps');
  });

  it('refuses a set that has left the teacher’s library', async () => {
    await expect(launchGl({ gl: null }).run()).rejects.toThrow(
      'no longer in the teacher'
    );
  });

  it('refuses to publish scores on the sub’s behalf', async () => {
    await expect(
      launchGl(
        {},
        { session: { scoreVisibility: 'score-responses-and-answers' } }
      ).run()
    ).rejects.toThrow('scoreVisibility is not yours to set on the session');
    await expect(
      launchGl({}, { assignment: { scoreVisibility: 'score-only' } }).run()
    ).rejects.toThrow('scoreVisibility is not yours to set on the assignment');
  });

  it('refuses a field from another kind’s allowlist', async () => {
    await expect(
      launchGl({}, { assignment: { className: 'Not my class' } }).run()
    ).rejects.toThrow('className is not yours to set on the assignment');
    await expect(
      launchGl({}, { session: { publicSteps: [] } }).run()
    ).rejects.toThrow('publicSteps is not yours to set on the session');
  });
});

describe('launching a flashcard set', () => {
  const launchFc = (
    state: StubState = {},
    over: Record<string, unknown> = {}
  ) => launch(state, SUB, fcInput(over));

  it('writes the session and the teacher’s assignment', async () => {
    const { run, written } = launchFc();

    const result = await run();

    expect(result).toEqual({ sessionId: 'new-session-id' });
    expect(written.map((w) => w.path)).toEqual([
      'flashcard_sessions/new-session-id',
      `users/${HOST}/flashcard_assignments/new-session-id`,
    ]);
    for (const w of written) expect(w.data.teacherUid).toBe(HOST);
  });

  it('reads the deck from the share’s content, not its keys', async () => {
    await expect(launchFc({ fcContent: null }).run()).rejects.toThrow(
      'did not leave this activity'
    );

    const { run, written } = launchFc({ key: null, vaKey: null, glKey: null });
    await run();
    expect((written[0].data.cards as { id: string }[]).length).toBe(2);
  });

  it('copies a card field by field', async () => {
    const { run, written } = launchFc();

    await run();

    expect(written[0].data.cards).toEqual([
      { id: 'c1', term: 'Mitochondria', definition: 'Makes ATP' },
      { id: 'c2', term: 'Ribosome', definition: 'Builds proteins' },
    ]);
    expect(JSON.stringify(written)).not.toContain('publicShareId');
    expect(JSON.stringify(written)).not.toContain('starred');
  });

  it('starts a study run, never a graded check', async () => {
    const { run, written } = launchFc();

    await run();

    expect(written[0].data.kind).toBe('study');
    expect(written[1].data.kind).toBe('study');
    expect(written[0].data.scoreVisibility).toBeUndefined();
    expect(written[0].data.lockedSettings).toBeUndefined();
    expect(written[0].data.masteryThreshold).toBeUndefined();
  });

  it('refuses a kind or a grading setting from the caller', async () => {
    await expect(
      launchFc({}, { session: { kind: 'check' } }).run()
    ).rejects.toThrow('kind is not yours to set on the session');
    await expect(
      launchFc(
        {},
        { assignment: { scoreVisibility: 'score-and-answers' } }
      ).run()
    ).rejects.toThrow('scoreVisibility is not yours to set on the assignment');
    await expect(
      launchFc({}, { session: { cards: [] } }).run()
    ).rejects.toThrow('cards is not yours to set on the session');
  });

  it('keeps the set’s own languages, which the player reads', async () => {
    const { run, written } = launchFc();

    await run();

    expect(written[0].data.termLanguage).toBe('en');
    expect(written[0].data.definitionLanguage).toBe('es');
    expect(written[0].data.title).toBe('Cell biology');
    expect(written[0].data.createdAt).toBe(NOW);
  });

  it('targets the classes the picked rosters resolve to', async () => {
    const { run, written } = launchFc();

    await run();

    expect(written[0].data.classIds).toEqual(['class-A']);
    expect(written[0].data.classId).toBe('class-A');
    expect(written[0].data.periodNames).toEqual(['Period 3']);
    expect(written[1].data.rosterIds).toEqual([ROSTER]);
  });

  it('lets the sub watch the run until the share expires', async () => {
    const { run, written } = launchFc();

    await run();

    expect(written[0].data.subMonitorUids).toEqual([SUB.uid]);
    expect(written[0].data.subMonitorUntil).toBe(NOW + 86_400_000);
  });

  it('refuses a bundle for a different set', async () => {
    await expect(
      launchFc({
        fcContent: { payload: { set: { ...FC_SET_DOC, id: 'other-set' } } },
      }).run()
    ).rejects.toThrow('does not match the share');
  });

  it('refuses a set with no cards to study', async () => {
    await expect(
      launchFc({
        fcContent: { payload: { set: { ...FC_SET_DOC, cards: [] } } },
      }).run()
    ).rejects.toThrow('has no cards');
    await expect(
      launchFc({
        fcContent: {
          payload: { set: { ...FC_SET_DOC, cards: [{ term: 'x' }] } },
        },
      }).run()
    ).rejects.toThrow('no usable cards');
  });

  it('refuses a set that has left the teacher’s library', async () => {
    await expect(launchFc({ fc: null }).run()).rejects.toThrow(
      'no longer in the teacher'
    );
  });
});

describe('glSessionPresentation welcome', () => {
  const IMG = 'https://example.com/hello.webp';

  it('mirrors the welcome image and alt text, with or without a message', () => {
    expect(
      glSessionPresentation({
        welcomeEnabled: true,
        welcomeImageUrl: IMG,
        welcomeImageAlt: 'A cell',
      })
    ).toMatchObject({
      welcomeEnabled: true,
      welcomeImageUrl: IMG,
      welcomeImageAlt: 'A cell',
    });
    expect(
      glSessionPresentation({
        welcomeEnabled: true,
        welcomeMessage: 'Hi',
        welcomeImageUrl: IMG,
      })
    ).not.toHaveProperty('welcomeImageAlt');
  });

  it('carries nothing while the welcome is off', () => {
    const out = glSessionPresentation({
      welcomeMessage: 'Hi',
      welcomeImageUrl: IMG,
    });
    expect(out).not.toHaveProperty('welcomeEnabled');
    expect(out).not.toHaveProperty('welcomeImageUrl');
  });
});

describe('the anonymous-join stamp on a sub launch', () => {
  const withJoin = (allowed: boolean) => ({
    ...deps,
    hostAllowsAnonymousJoin: vi.fn(() => Promise.resolve(allowed)),
  });

  it.each([true, false])(
    'stamps allowAnonymousJoin=%s on a quiz session and assignment from the host',
    async (allowed) => {
      const { run, written } = launch({}, SUB, input(), withJoin(allowed));
      await run();
      expect(written[0].data.allowAnonymousJoin).toBe(allowed);
      expect(written[1].data.allowAnonymousJoin).toBe(allowed);
    }
  );

  it.each([true, false])(
    'stamps allowAnonymousJoin=%s on a video activity session and assignment',
    async (allowed) => {
      const { run, written } = launch({}, SUB, vaInput(), withJoin(allowed));
      await run();
      expect(written[0].data.allowAnonymousJoin).toBe(allowed);
      expect(written[2].data.allowAnonymousJoin).toBe(allowed);
    }
  );

  it('SECURITY: refuses an allowAnonymousJoin the caller sends', async () => {
    const data = input();
    (data as { session: Record<string, unknown> }).session.allowAnonymousJoin =
      true;
    const { run } = launch({}, SUB, data, withJoin(false));
    await expect(run()).rejects.toThrow();
  });
});

describe('liveSubLaunchDeps.hostAllowsAnonymousJoin', () => {
  const dbWith = (snap: () => Promise<{ exists: boolean }>) =>
    ({
      collection: () => ({ doc: () => ({ get: snap }) }),
    }) as never;
  const mockUser = () =>
    vi.mocked(admin.auth).mockReturnValue({
      getUser: vi
        .fn()
        .mockResolvedValue({ email: 't@orono.k12.mn.us', emailVerified: true }),
    } as never);

  it('allows when no permission doc exists', async () => {
    isGlobalFeatureGranted.mockClear();
    await expect(
      liveSubLaunchDeps.hostAllowsAnonymousJoin(
        dbWith(() => Promise.resolve({ exists: false })),
        HOST,
        []
      )
    ).resolves.toBe(true);
    expect(isGlobalFeatureGranted).not.toHaveBeenCalled();
  });

  it('follows the host’s access when a permission doc exists', async () => {
    mockUser();
    isGlobalFeatureGranted.mockClear();
    isGlobalFeatureGranted.mockResolvedValueOnce(false);
    await expect(
      liveSubLaunchDeps.hostAllowsAnonymousJoin(
        dbWith(() => Promise.resolve({ exists: true })),
        HOST,
        []
      )
    ).resolves.toBe(false);
    expect(isGlobalFeatureGranted).toHaveBeenCalledWith(
      expect.anything(),
      'anonymous-join',
      't@orono.k12.mn.us',
      HOST
    );
  });

  it('lets each picked class’s own building decide', async () => {
    mockUser();
    const docs: Record<string, Record<string, unknown>> = {
      [`users/${HOST}/rosters/r-hs`]: { bellPeriod: { buildingId: 'high' } },
      [`users/${HOST}/rosters/r-ms`]: {
        bellPeriod: { buildingId: 'orono-middle-school' },
      },
      [`users/${HOST}/userProfile/profile`]: { selectedBuildings: ['high'] },
    };
    const db = {
      collection: () => ({
        doc: () => ({
          get: () =>
            Promise.resolve({
              exists: true,
              data: () => ({ enabled: true, buildings: ['middle'] }),
            }),
        }),
      }),
      doc: (path: string) => ({
        get: () =>
          Promise.resolve({
            exists: path in docs,
            data: () => docs[path],
          }),
      }),
    } as never;
    isGlobalFeatureGranted.mockResolvedValue(true);
    await expect(
      liveSubLaunchDeps.hostAllowsAnonymousJoin(db, HOST, ['r-hs'])
    ).resolves.toBe(false);
    await expect(
      liveSubLaunchDeps.hostAllowsAnonymousJoin(db, HOST, ['r-hs', 'r-ms'])
    ).resolves.toBe(true);
    await expect(
      liveSubLaunchDeps.hostAllowsAnonymousJoin(db, HOST, ['r-none'])
    ).resolves.toBe(false);
    isGlobalFeatureGranted.mockReset();
  });

  it('asks the sub to retry rather than closing joins when a read fails', async () => {
    await expect(
      liveSubLaunchDeps.hostAllowsAnonymousJoin(
        dbWith(() => Promise.reject(new Error('unavailable'))),
        HOST,
        []
      )
    ).rejects.toMatchObject({ code: 'unavailable' });
    vi.mocked(admin.auth).mockReturnValue({
      getUser: vi.fn().mockRejectedValue(new Error('auth down')),
    } as never);
    await expect(
      liveSubLaunchDeps.hostAllowsAnonymousJoin(
        dbWith(() => Promise.resolve({ exists: true })),
        HOST,
        []
      )
    ).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('liveSubLaunchDeps.hostOrgId', () => {
  const orgOf = (getUser: unknown, members: Record<string, string> = {}) => {
    vi.mocked(admin.auth).mockReturnValue({ getUser } as never);
    const db = {
      collection: () => ({
        where: () => ({
          get: () =>
            Promise.resolve({
              docs: Object.entries(members).map(([id, status]) => ({
                id,
                get: () => status,
              })),
            }),
        }),
      }),
    } as never;
    return liveSubLaunchDeps.hostOrgId?.(HOST, db);
  };
  const user = (data: Record<string, unknown>) =>
    vi.fn().mockResolvedValue(data);
  const down = () => vi.fn().mockRejectedValue(new Error('auth down'));

  it('reads the district claim', async () => {
    await expect(
      orgOf(user({ customClaims: { orgId: 'lakev' } }))
    ).resolves.toBe('lakev');
  });

  it('carries on for an Orono host with no claim', async () => {
    await expect(orgOf(user({ email: 't@orono.k12.mn.us' }))).resolves.toBe('');
  });

  it('refuses a host whose district is unknown', async () => {
    await expect(
      orgOf(user({ email: 't@elsewhere.org' }))
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('carries on for an active Orono member when the account lookup fails', async () => {
    await expect(
      orgOf(down(), { 't@orono.k12.mn.us': 'active' })
    ).resolves.toBe('');
  });

  it('asks for a retry when the lookup fails and no active Orono member matches', async () => {
    const cases: Record<string, string>[] = [
      {},
      { 't@orono.k12.mn.us': 'inactive' },
      { 't@elsewhere.org': 'active' },
    ];
    for (const members of cases)
      await expect(orgOf(down(), members)).rejects.toMatchObject({
        code: 'unavailable',
      });
  });
});

describe('liveSubLaunchDeps.hostHasFeature', () => {
  const mockUser = (user: Record<string, unknown>) => {
    isGlobalFeatureGranted.mockClear();
    vi.mocked(admin.auth).mockReturnValue({
      getUser: vi.fn().mockResolvedValue(user),
    } as never);
  };

  it('SECURITY: never passes an unverified host email to isGlobalFeatureGranted', async () => {
    mockUser({ email: 'admin@orono.k12.mn.us', emailVerified: false });

    await liveSubLaunchDeps.hostHasFeature(
      {} as never,
      HOST,
      'quiz-stimulus-quotes'
    );

    expect(isGlobalFeatureGranted).toHaveBeenCalledWith(
      {},
      'quiz-stimulus-quotes',
      null,
      HOST
    );
  });

  it('passes a verified host email through', async () => {
    mockUser({ email: 'teacher@orono.k12.mn.us', emailVerified: true });

    await expect(
      liveSubLaunchDeps.hostHasFeature(
        {} as never,
        HOST,
        'quiz-stimulus-quotes'
      )
    ).resolves.toBe(true);
    expect(isGlobalFeatureGranted).toHaveBeenCalledWith(
      {},
      'quiz-stimulus-quotes',
      'teacher@orono.k12.mn.us',
      HOST
    );
  });

  it('treats a failed permission read as no flag', async () => {
    mockUser({ email: 'teacher@orono.k12.mn.us', emailVerified: true });
    isGlobalFeatureGranted.mockRejectedValueOnce(new Error('unavailable'));

    await expect(
      liveSubLaunchDeps.hostHasFeature(
        {} as never,
        HOST,
        'quiz-stimulus-quotes'
      )
    ).resolves.toBe(false);
  });
});

describe('vaClipFrom', () => {
  it('keeps only finite, ordered, non-negative seconds', () => {
    expect(vaClipFrom(undefined)).toBeNull();
    expect(vaClipFrom('10')).toBeNull();
    expect(vaClipFrom({ start: 0 })).toBeNull();
    expect(vaClipFrom({ start: 10, end: 90 })).toEqual({ start: 10, end: 90 });
    expect(vaClipFrom({ start: 30, end: 20 })).toEqual({ start: 30 });
    expect(vaClipFrom({ start: -5, end: Infinity })).toBeNull();
  });
});

describe('vaNotesFrom', () => {
  it('keeps well-formed notes and strips extra fields', () => {
    expect(vaNotesFrom(undefined)).toEqual([]);
    expect(
      vaNotesFrom([
        { id: 'n1', timestamp: 12, text: 'Watch this', extra: true },
        { id: 'n2', timestamp: -1, text: 'bad' },
        { id: 'n4', timestamp: 4, text: '  ' },
        { id: 3, timestamp: 4, text: 'bad' },
        null,
      ])
    ).toEqual([{ id: 'n1', timestamp: 12, text: 'Watch this' }]);
  });
});

describe('publicQuestionFromKey picture-only answers', () => {
  it('sends only the picture-only labels it shows with a picture', () => {
    const out = publicQuestionFromKey({
      id: 'q1',
      type: 'MC',
      text: 'Pick',
      correctAnswer: 'Picture ACD',
      incorrectAnswers: ['Picture CDE'],
      answerImages: [{ text: 'Picture ACD', url: 'https://example.com/a.png' }],
      imageOnlyAnswers: [
        { text: 'Picture ACD', alt: ' A triangle ' },
        { text: 'Picture CDE' },
      ],
    });
    expect(out.imageOnlyAnswers).toEqual([
      { text: 'Picture ACD', alt: 'A triangle' },
    ]);
  });

  it('lists the labels by name, not in the order of the key', () => {
    const out = publicQuestionFromKey({
      id: 'q1',
      type: 'Ordering',
      text: 'Order',
      correctAnswer: 'Picture XYZ|Picture CDE',
      incorrectAnswers: [],
      orderingImages: [
        'https://example.com/x.png',
        'https://example.com/c.png',
      ],
      imageOnlyAnswers: [{ text: 'Picture XYZ' }, { text: 'Picture CDE' }],
    });
    expect(
      (out.imageOnlyAnswers as { text: string }[]).map((e) => e.text)
    ).toEqual(['Picture CDE', 'Picture XYZ']);
  });
});

describe('publicQuestionFromKey blank types', () => {
  const SEP = '\u001F';
  it('sends dropdown choices in authored order and never the key', () => {
    const out = publicQuestionFromKey({
      id: 'q1',
      type: 'FIB',
      text: 'Ice ___ when ___.',
      correctAnswer: `melts${SEP}heated`,
      blankAlternates: [{ answers: ['thaws'] }, { answers: [] }],
      blankType: 'dropdown',
      blankChoices: [
        { choices: ['freezes', 'melts', 'melts', ' '] },
        { choices: ['heated', 'cooled'] },
      ],
    } as unknown as Parameters<typeof publicQuestionFromKey>[0]);
    expect(out.blankType).toBe('dropdown');
    expect(out.blankCount).toBe(2);
    expect(out.blankChoices).toEqual([
      { choices: ['freezes', 'melts'] },
      { choices: ['heated', 'cooled'] },
    ]);
    expect(out).not.toHaveProperty('correctAnswer');
    expect(out).not.toHaveProperty('blankAlternates');
    expect(findAnswerField(out)).toBeNull();
  });

  it('sends the word bank shuffled, keeping a repeated word that cannot be reused', () => {
    const out = publicQuestionFromKey({
      id: 'q2',
      type: 'FIB',
      text: '___ and ___',
      correctAnswer: `heat${SEP}heat`,
      blankType: 'drag',
      wordBank: ['heat', 'light', ' ', 'heat'],
    });
    expect(out.blankType).toBe('drag');
    expect([...(out.wordBank as string[])].sort()).toEqual([
      'heat',
      'heat',
      'light',
    ]);
    expect(out).not.toHaveProperty('wordBankReuse');
    expect(findAnswerField(out)).toBeNull();
  });

  it('lists a reusable answer once', () => {
    const out = publicQuestionFromKey({
      id: 'q3',
      type: 'FIB',
      text: '___ and ___',
      correctAnswer: `heat${SEP}heat`,
      blankType: 'drag',
      wordBankReuse: true,
      wordBank: ['heat', 'light', 'Heat'],
    });
    expect([...(out.wordBank as string[])].sort()).toEqual(['heat', 'light']);
    expect(out.wordBankReuse).toBe(true);
  });

  it('leaves a typed question as it was', () => {
    const out = publicQuestionFromKey({
      id: 'q4',
      type: 'FIB',
      text: 'The capital is ___',
      correctAnswer: 'Paris',
    });
    expect(out).toEqual({
      id: 'q4',
      type: 'FIB',
      text: 'The capital is ___',
      timeLimit: 30,
    });
  });
});

describe('handleLaunchSubAssignment stimulus tabs and review step', () => {
  const only = (on: string[]) =>
    vi.fn((...args: unknown[]) =>
      Promise.resolve(on.includes(String(args[2])))
    );

  it('stamps stimulus tabs and the review step on a self-paced run', async () => {
    const { run, written } = launch(
      {},
      SUB,
      input({ session: session({ sessionMode: 'student' }) }),
      {
        ...deps,
        hostHasFeature: only([]),
      }
    );
    await run();
    expect(written[0].data.stimulusTabs).toBe(true);
    expect(written[0].data.reviewStep).toBe(true);
  });

  it('never stamps the review step on a teacher-paced run', async () => {
    const { run, written } = launch({}, SUB, input(), {
      ...deps,
      hostHasFeature: only([]),
    });
    await run();
    expect(written[0].data).not.toHaveProperty('reviewStep');
  });
});

describe('read-aloud and student supports on a sub launch', () => {
  const only = (on: string[]) =>
    vi.fn((...args: unknown[]) =>
      Promise.resolve(on.includes(String(args[2])))
    );
  const savedReadAloud = {
    driveFileId: DRIVE_FILE,
    behavior: {
      sessionMode: 'student',
      sessionOptions: { readAloudAll: true },
      attemptLimit: 1,
    },
  };

  it('turns read-aloud on for the class when the teacher saved it', async () => {
    const carry = vi.fn(() => Promise.resolve());
    const { run, written } = launch({ quiz: savedReadAloud }, SUB, input(), {
      ...deps,
      hostHasFeature: only(['quiz-read-aloud']),
      carryQuizSupports: carry,
    });

    await run();

    expect(written[0].data.readAloudAll).toBe(true);
    expect(
      (written[1].data.sessionOptions as Record<string, unknown>).readAloudAll
    ).toBe(true);
    expect(carry).toHaveBeenCalledWith(expect.anything(), {
      hostUid: HOST,
      sessionId: 'new-session-id',
      shareId: SHARE,
      classIds: ['class-A'],
      rosterIds: [ROSTER],
      readAloudAll: true,
      readAloudOn: true,
      now: NOW,
    });
  });

  it('leaves read-aloud off without the host’s read-aloud flag', async () => {
    const carry = vi.fn(() => Promise.resolve());
    const { run, written } = launch({ quiz: savedReadAloud }, SUB, input(), {
      ...deps,
      hostHasFeature: only([]),
      carryQuizSupports: carry,
    });

    await run();

    expect(written[0].data).not.toHaveProperty('readAloudAll');
    expect(
      (written[1].data.sessionOptions as Record<string, unknown>).readAloudAll
    ).toBe(false);
    expect(carry).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ readAloudAll: false, readAloudOn: false })
    );
  });

  it('leaves read-aloud off when the teacher never saved it', async () => {
    const { run, written } = launch({}, SUB, input(), {
      ...deps,
      hostHasFeature: only(['quiz-read-aloud']),
    });

    await run();

    expect(written[0].data).not.toHaveProperty('readAloudAll');
  });

  it('ignores a read-aloud setting the sub sends', async () => {
    const { run, written } = launch(
      {},
      SUB,
      input({
        assignment: assignment({ sessionOptions: { readAloudAll: true } }),
      }),
      { ...deps, hostHasFeature: only(['quiz-read-aloud']) }
    );

    await run();

    expect(written[0].data).not.toHaveProperty('readAloudAll');
    expect(
      (written[1].data.sessionOptions as Record<string, unknown>).readAloudAll
    ).toBe(false);
  });

  it('carries the passage text read-aloud speaks', async () => {
    const { run, written } = launch({
      key: {
        payload: {
          quiz: {
            id: QUIZ,
            title: 'Cells',
            questions: [{ ...KEY_QUESTIONS[0], stimulusIds: ['st1', 'st2'] }],
            stimuli: [
              { id: 'st1', type: 'text', text: ' The cell divides. ' },
              { id: 'st2', type: 'image', url: 'https://x', readAloudText: '' },
              { id: 'st3', type: 'text', text: 'Never asked about' },
            ],
          },
        },
      },
    });

    await run();

    expect(written[0].data.readAloudTextByStimulusId).toEqual({
      st1: 'The cell divides.',
    });
  });

  it('carries supports only after the session is written', async () => {
    const order: string[] = [];
    const { db, written } = stubDb({});
    const carry = vi.fn(() => {
      order.push(`carry after ${written.length} writes`);
      return Promise.resolve();
    });
    await handleLaunchSubAssignment(db, SUB, input(), {
      ...deps,
      carryQuizSupports: carry,
    });
    expect(order).toEqual(['carry after 4 writes']);
  });

  it('warms English audio within a short fixed cap so the sub’s call returns in time', async () => {
    const db = {
      collection: () => ({
        where: () => ({ get: () => Promise.resolve({ docs: [] }) }),
      }),
    };
    await liveSubLaunchDeps.carryQuizSupports?.(db as never, {
      hostUid: HOST,
      sessionId: 'new-session-id',
      classIds: ['class-A'],
      rosterIds: [ROSTER],
      readAloudAll: true,
      readAloudOn: true,
      now: NOW,
    });

    expect(SUB_LAUNCH_READ_ALOUD_DEADLINE_MS).toBe(15_000);
    expect(prepareReadAloudAfterTargets).toHaveBeenCalledWith(
      'new-session-id',
      HOST,
      [],
      15_000
    );
  });

  it('never fails the launch when carrying supports throws', async () => {
    const db = {
      collection: () => ({
        where: () => ({ get: () => Promise.reject(new Error('offline')) }),
      }),
    };
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      liveSubLaunchDeps.carryQuizSupports?.(db as never, {
        hostUid: HOST,
        sessionId: 'new-session-id',
        classIds: ['class-A'],
        rosterIds: [ROSTER],
        readAloudAll: true,
        readAloudOn: true,
        now: NOW,
      })
    ).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('translated questions on a sub launch', () => {
  const FIB = {
    id: 'q3',
    type: 'FIB',
    text: 'The cell ____ divides.',
    timeLimit: 30,
    correctAnswer: 'nucleus',
  };
  const translations = {
    es: {
      title: 'Células',
      questions: {
        q1: {
          text: '¿Qué fase?',
          choices: ['Anafase', 'Telofase', 'Profase'],
        },
        q2: { text: 'Nombra el orgánulo', placeholder: 'Tu respuesta' },
        q3: { text: 'El ____ de la célula se divide.', answer: 'núcleo' },
      },
    },
    vi: {
      title: 'Tế bào',
      questions: { q1: { text: 'Giai đoạn nào?' } },
    },
  };
  const translatedKey = {
    payload: {
      quiz: {
        id: QUIZ,
        title: 'Cells',
        questions: [...KEY_QUESTIONS, FIB],
        translations,
      },
    },
  };
  const carryWith =
    (studentsByLocale: Record<string, number>) =>
    async (
      _db: unknown,
      args: {
        applyTranslations?: (
          counts: Record<string, number>,
          readAloudPlanned: boolean
        ) => Promise<void>;
      }
    ) => {
      await args.applyTranslations?.(studentsByLocale, false);
    };

  it('writes the session in English before any student’s language is known', async () => {
    const { db, written } = stubDb({ key: translatedKey });
    await handleLaunchSubAssignment(db, SUB, input(), deps);
    const questions = written[0].data.publicQuestions as Record<
      string,
      unknown
    >[];
    expect(questions.some((q) => 'localized' in q)).toBe(false);
    expect(written[0].data).not.toHaveProperty('quizTitleLocalized');
    expect(written[1].data).not.toHaveProperty('localizedFibAnswers');
  });

  it('serves only the languages of the students in the launch', async () => {
    const { db, updated } = stubDb({ key: translatedKey });
    await handleLaunchSubAssignment(db, SUB, input(), {
      ...deps,
      carryQuizSupports: carryWith({ es: 2 }),
    });
    const session = updated.find((u) => u.path.startsWith('quiz_sessions/'));
    const questions = session?.data.publicQuestions as {
      id: string;
      choices?: string[];
      localized?: Record<string, { text: string; choices?: string[] }>;
    }[];
    const mc = questions.find((q) => q.id === 'q1');
    expect(Object.keys(mc?.localized ?? {})).toEqual(['es']);
    const english = ['Anaphase', 'Telophase', 'Prophase'];
    const spanish = ['Anafase', 'Telofase', 'Profase'];
    expect(mc?.localized?.es.choices).toEqual(
      mc?.choices?.map((c) => spanish[english.indexOf(c)])
    );
    expect(questions.find((q) => q.id === 'q2')?.localized?.es).toMatchObject({
      placeholder: 'Tu respuesta',
    });
    expect(session?.data.quizTitleLocalized).toEqual({ es: 'Células' });
  });

  it('grades a translated fill-in answer for the student’s language', async () => {
    const { db, updated } = stubDb({ key: translatedKey });
    await handleLaunchSubAssignment(db, SUB, input(), {
      ...deps,
      carryQuizSupports: carryWith({ es: 1 }),
    });
    const assignmentUpdate = updated.find((u) =>
      u.path.startsWith(`users/${HOST}/quiz_assignments/`)
    );
    expect(assignmentUpdate?.data).toEqual({
      localizedFibAnswers: { q3: { es: ['núcleo'] } },
      lenientFibLocales: ['es'],
    });
  });

  it('stays in English for a language the teacher has no translation for', async () => {
    const { db, updated } = stubDb({ key: translatedKey });
    await handleLaunchSubAssignment(db, SUB, input(), {
      ...deps,
      carryQuizSupports: carryWith({ so: 3 }),
    });
    expect(updated).toEqual([]);
  });

  it('offers no translations for a quiz that draws from a question bank', async () => {
    const carry = vi.fn<
      (db: unknown, args: CarryQuizSupportsArgs) => Promise<void>
    >(() => Promise.resolve());
    const { db } = stubDb({
      key: {
        payload: {
          quiz: {
            ...translatedKey.payload.quiz,
            sessionBankSlots: [
              {
                id: 'slot-1',
                count: 1,
                points: 1,
                poolQuestionIds: ['q1', 'q2'],
                position: 0,
              },
            ],
          },
        },
      },
    });
    await handleLaunchSubAssignment(db, SUB, input(), {
      ...deps,
      carryQuizSupports: carry,
    });
    expect(carry.mock.calls[0][1]).not.toHaveProperty('applyTranslations');
  });
});

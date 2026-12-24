import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: vi.fn(() => 'SERVER_TS') },
  }),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: () => Promise<void>) => handler,
}));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: (_opts: unknown, handler: unknown) => handler,
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

import {
  handleSessionWrite,
  parseLinkedVideoSession,
} from './markPlcAssessmentDirty';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

type Db = Parameters<typeof handleSessionWrite>[0];

const unlinkedSession: StubData = {
  id: 'va-a',
  activityId: 'act-a',
  activityTitle: 'Cell video',
  assignmentName: 'Cell video',
  teacherUid: 'tA',
  status: 'active',
  createdAt: 1,
  publicQuestions: [
    {
      id: 'v1',
      type: 'MC',
      text: 'Capital?',
      options: ['Duluth', 'St. Paul'],
      timestamp: 5,
    },
  ],
};

const linkedSession: StubData = {
  ...unlinkedSession,
  plcId: 'plc-1',
  syncGroupId: 'grp-v',
  plcLinkedAt: 2,
};

function seed(session: StubData) {
  return makeStubFirestore({
    'plcs/plc-1': {
      memberUids: ['tA'],
      members: { tA: { displayName: 'Ada', status: 'active' } },
    },
    'synced_video_activities/grp-v': {
      plcId: 'plc-1',
      participants: { tA: { joinedAt: 1 } },
      questions: [
        {
          id: 'v1',
          type: 'MC',
          text: 'Capital?',
          correctAnswer: 'St. Paul',
          incorrectAnswers: ['Duluth'],
          timestamp: 5,
        },
      ],
    },
    'video_activity_sessions/va-a': session,
    'video_activity_sessions/va-a/key/answers': {
      questions: [
        {
          id: 'v1',
          type: 'MC',
          text: 'Capital?',
          correctAnswer: 'St. Paul',
          incorrectAnswers: ['Duluth'],
          timestamp: 5,
        },
      ],
    },
    'video_activity_sessions/va-a/responses/r1': {
      studentUid: 'stu-1',
      completedAt: 100,
      score: 100,
      answers: [{ questionId: 'v1', answer: 'St. Paul', answeredAt: 1 }],
    },
  });
}

function change(before: StubData | null, after: StubData | null) {
  const snap = (data: StubData | null) => ({
    exists: data !== null,
    data: () => data ?? undefined,
  });
  return { before: snap(before), after: snap(after) };
}

describe('a PLC-linked video session reaches the team aggregate', () => {
  it('reads the stamped session as a video assessment link', () => {
    expect(parseLinkedVideoSession(unlinkedSession)).toBeNull();
    expect(parseLinkedVideoSession(linkedSession)).toMatchObject({
      kind: 'video-activity',
      plcId: 'plc-1',
      syncGroupId: 'grp-v',
      quizId: 'act-a',
      quizTitle: 'Cell video',
    });
  });

  it('creates the assessment and its aggregate when a session is created linked', async () => {
    const stub = seed(linkedSession);
    await handleSessionWrite(
      stub.db as unknown as Db,
      'va-a',
      change(null, linkedSession),
      parseLinkedVideoSession
    );
    expect(stub.get('plcs/plc-1/assessments/grp-v')).toMatchObject({
      kind: 'video-activity',
      title: 'Cell video',
      syncGroupId: 'grp-v',
      dirtyAt: null,
    });
    expect(stub.get('plcs/plc-1/aggregates/grp-v')).toMatchObject({
      kind: 'video-activity',
      studentCount: 1,
      computedFromSessionIds: ['va-a'],
    });
  });

  it('builds the aggregate when an existing session is linked later', async () => {
    const stub = seed(linkedSession);
    await handleSessionWrite(
      stub.db as unknown as Db,
      'va-a',
      change(unlinkedSession, linkedSession),
      parseLinkedVideoSession
    );
    expect(stub.get('plcs/plc-1/aggregates/grp-v')).toMatchObject({
      kind: 'video-activity',
      studentCount: 1,
    });
  });

  it('drops the session from the aggregate when its PLC is cleared', async () => {
    const stub = seed(linkedSession);
    await handleSessionWrite(
      stub.db as unknown as Db,
      'va-a',
      change(null, linkedSession),
      parseLinkedVideoSession
    );
    stub.store.set('video_activity_sessions/va-a', unlinkedSession);
    await handleSessionWrite(
      stub.db as unknown as Db,
      'va-a',
      change(linkedSession, unlinkedSession),
      parseLinkedVideoSession
    );
    expect(stub.get('plcs/plc-1/aggregates/grp-v')).toMatchObject({
      kind: 'video-activity',
      studentCount: 0,
      computedFromSessionIds: [],
    });
  });
});

describe('video activity grade docs in the team aggregate', () => {
  const RESPONSE = 'video_activity_sessions/va-a/responses/r1';
  const open = {
    studentUid: 'stu-1',
    completedAt: 100,
    completedAttempts: 1,
    score: null,
    answers: [{ questionId: 'v1', answer: 'St. Paul', answeredAt: 1 }],
  };

  async function aggregateOf(docs: Record<string, StubData>) {
    const stub = seed(linkedSession);
    for (const [path, data] of Object.entries(docs)) stub.store.set(path, data);
    await handleSessionWrite(
      stub.db as unknown as Db,
      'va-a',
      change(null, linkedSession),
      parseLinkedVideoSession
    );
    const { ranAt: _ranAt, ...aggregate } = stub.get(
      'plcs/plc-1/aggregates/grp-v'
    ) as StubData;
    void _ranAt;
    return aggregate;
  }

  it('reads an old-shape and a new-shape response alike', async () => {
    const oldShape = await aggregateOf({ [RESPONSE]: { ...open, score: 100 } });
    const newShape = await aggregateOf({
      [RESPONSE]: open,
      'video_activity_sessions/va-a/grades/r1': {
        score: 100,
        attempt: 1,
        updatedAt: 200,
      },
    });
    expect(newShape).toEqual(oldShape);
  });
});

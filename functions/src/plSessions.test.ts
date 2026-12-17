import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
  auth: vi.fn(),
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
  partsNeedingSessions,
  plOwner,
  quizSessionDoc,
  readSessionEntries,
  videoSessionDocs,
} from './plSessions';

const QUESTIONS = [
  {
    id: 'q1',
    type: 'MC',
    text: 'Which law covers student records?',
    timeLimit: 0,
    correctAnswer: 'FERPA',
    incorrectAnswers: ['HIPAA'],
  },
];

describe('quizSessionDoc', () => {
  it('builds a self-paced staff session owned by the module', () => {
    const doc = quizSessionDoc({
      moduleId: 'm1',
      partId: 'p1',
      sessionId: 's1',
      code: 'ABC123',
      quiz: { id: 'quiz-1', title: 'FERPA basics', questions: QUESTIONS },
      now: 5,
    });
    expect(doc).toMatchObject({
      id: 's1',
      assignmentId: 's1',
      teacherUid: plOwner('m1'),
      audience: 'staff',
      plModuleId: 'm1',
      plPartId: 'p1',
      code: 'ABC123',
      quizTitle: 'FERPA basics',
      totalQuestions: 1,
      status: 'active',
      sessionMode: 'student',
      mediaResponseEnabled: false,
    });
    expect(JSON.stringify(doc)).not.toContain('correctAnswer');
  });
});

describe('videoSessionDocs', () => {
  const activity = {
    id: 'va-1',
    title: 'Safety walk',
    youtubeUrl: 'https://www.youtube.com/watch?v=abc',
    questions: [
      {
        id: 'v1',
        type: 'MC',
        text: 'Where is the exit?',
        timestamp: 12,
        correctAnswer: 'Left',
        incorrectAnswers: ['Right'],
      },
    ],
  };

  it('keeps the answers out of the session doc', () => {
    const { session, key } = videoSessionDocs({
      moduleId: 'm1',
      partId: 'p2',
      sessionId: 's2',
      activity,
      now: 5,
    });
    expect(session).toMatchObject({
      teacherUid: 'pl:m1',
      audience: 'staff',
      questions: [],
      status: 'active',
    });
    expect(JSON.stringify(session)).not.toContain('correctAnswer');
    expect(JSON.stringify(key)).toContain('correctAnswer');
  });

  it('refuses an activity with no video', () => {
    expect(() =>
      videoSessionDocs({
        moduleId: 'm1',
        partId: 'p2',
        sessionId: 's2',
        activity: { ...activity, youtubeUrl: '' },
        now: 5,
      })
    ).toThrow('no video');
  });
});

describe('partsNeedingSessions', () => {
  it('picks activity Parts with no session or a changed activity', () => {
    const parts = [
      { id: 'a', kind: 'link', itemId: '' },
      { id: 'b', kind: 'quiz', itemId: 'q1' },
      { id: 'c', kind: 'quiz', itemId: 'q2' },
      { id: 'd', kind: 'video-activity', itemId: 'v1' },
      { id: 'e', kind: 'quiz', itemId: '' },
    ];
    const existing = readSessionEntries({
      parts: {
        b: { kind: 'quiz', itemId: 'q1', sessionId: 's1', code: 'X', at: 1 },
        c: { kind: 'quiz', itemId: 'old', sessionId: 's2', at: 1 },
        bad: { kind: 'quiz' },
      },
    });
    expect(Object.keys(existing)).toEqual(['b', 'c']);
    expect(partsNeedingSessions(parts, existing).map((p) => p.id)).toEqual([
      'c',
      'd',
    ]);
  });
});

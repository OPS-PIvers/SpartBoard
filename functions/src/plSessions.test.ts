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
  flashcardSessionDoc,
  glSessionDoc,
  miniAppSessionDoc,
  partsNeedingSessions,
  plOwner,
  quizSessionDoc,
  readSessionEntries,
  sessionLinkedToPart,
  videoSessionDocs,
} from './plSessions';

const req = (kind: string) => ({ kind, minPercent: 0 });
const at = { moduleId: 'm1', partId: 'p', sessionId: 's', now: 5 };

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
      tabWarningsEnabled: false,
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
      sessionOptions: { tabWarningsEnabled: false },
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

describe('guided learning, mini app and flashcards sessions', () => {
  it('builds a staff guided activity that records a finish', () => {
    const doc = glSessionDoc({
      ...at,
      set: {
        id: 'gl-1',
        title: 'Tour',
        mode: 'nope',
        imageUrls: ['https://x/a.png'],
        steps: [{ id: 'g1', xPct: 1, yPct: 2, imageIndex: 0, text: 'Hi' }],
      },
    });
    expect(doc).toMatchObject({
      teacherUid: 'pl:m1',
      audience: 'staff',
      assignmentMode: 'submissions',
      mode: 'guided',
      title: 'Tour',
      playerV2: true,
    });
    expect(doc.publicSteps).toHaveLength(1);
  });

  it('builds a Mini App session and refuses one with no content', () => {
    expect(
      miniAppSessionDoc({
        ...at,
        app: { id: 'a1', title: 'Sort', html: '<p>' },
      })
    ).toMatchObject({
      teacherUid: 'pl:m1',
      audience: 'staff',
      appHtml: '<p>',
      submissionsEnabled: true,
      status: 'active',
      resultsVersion: 2,
    });
    expect(() =>
      miniAppSessionDoc({ ...at, app: { id: 'a1', title: 'Sort' } })
    ).toThrow('no content');
  });

  it('makes a Flashcards Check or Study session', () => {
    const set = {
      id: 'f1',
      title: 'Terms',
      cards: [{ id: 'c1', term: 'IEP', definition: 'Plan' }],
    };
    expect(flashcardSessionDoc({ ...at, set, check: true })).toMatchObject({
      kind: 'check',
      checkMode: 'flashcards',
      receipts: true,
      audience: 'staff',
      classIds: [],
      classId: '',
    });
    const study = flashcardSessionDoc({ ...at, set, check: false });
    expect(study).toMatchObject({ kind: 'study', missedCards: true });
    expect(study).not.toHaveProperty('receipts');
  });
});

describe('partsNeedingSessions', () => {
  it('picks activity Parts with no session, a changed activity or a changed variant', () => {
    const parts = [
      { id: 'a', kind: 'link', itemId: '', requirement: req('view') },
      { id: 'b', kind: 'quiz', itemId: 'q1', requirement: req('score') },
      { id: 'c', kind: 'quiz', itemId: 'q2', requirement: req('submit') },
      {
        id: 'd',
        kind: 'video-activity',
        itemId: 'v1',
        requirement: req('view'),
      },
      { id: 'e', kind: 'quiz', itemId: '', requirement: req('none') },
      { id: 'f', kind: 'flashcards', itemId: 'f1', requirement: req('submit') },
      { id: 'g', kind: 'mini-app', itemId: 'a1', requirement: req('view') },
    ];
    const existing = readSessionEntries({
      parts: {
        b: { kind: 'quiz', itemId: 'q1', sessionId: 's1', code: 'X', at: 1 },
        c: { kind: 'quiz', itemId: 'old', sessionId: 's2', at: 1 },
        f: {
          kind: 'flashcards',
          itemId: 'f1',
          sessionId: 's3',
          variant: 'study',
        },
        g: { kind: 'mini-app', itemId: 'a1', sessionId: 's4', variant: '' },
        bad: { kind: 'quiz' },
      },
    });
    expect(Object.keys(existing)).toEqual(['b', 'c', 'f', 'g']);
    expect(partsNeedingSessions(parts, existing).map((p) => p.id)).toEqual([
      'c',
      'd',
      'f',
    ]);
  });
});

describe('sessionLinkedToPart', () => {
  const data = {
    parts: { a: { kind: 'quiz', itemId: 'q', sessionId: 'now' } },
    history: { a: ['quiz/old'], b: ['quiz/elsewhere'] },
  };

  it('accepts the current session and sessions the server replaced', () => {
    expect(sessionLinkedToPart(data, 'a', 'quiz', 'now')).toBe(true);
    expect(sessionLinkedToPart(data, 'a', 'quiz', 'old')).toBe(true);
  });

  it('refuses other sessions, kinds and parts', () => {
    expect(sessionLinkedToPart(data, 'a', 'quiz', 'mine')).toBe(false);
    expect(sessionLinkedToPart(data, 'a', 'video-activity', 'now')).toBe(false);
    expect(sessionLinkedToPart(data, 'a', 'quiz', 'elsewhere')).toBe(false);
    expect(sessionLinkedToPart(undefined, 'a', 'quiz', 'now')).toBe(false);
  });
});

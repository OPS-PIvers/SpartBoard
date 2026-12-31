import { describe, it, expect, vi } from 'vitest';

vi.mock('firebase-functions/v2/https', () => ({
  HttpsError: class HttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
  onCall: (_o: unknown, h: unknown) => h,
}));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentCreated: () => undefined,
  onDocumentDeleted: () => undefined,
}));
vi.mock('../functionsInit', () => ({}));
vi.mock('../firebaseAdmin', () => ({ firestore: () => ({}) }));

import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore, type StubData } from '../testing/stubFirestore';
import {
  buildCaseloadNow,
  isOpenNow,
  fairCap,
  parseNowInput,
  type NowDeps,
} from './now';
import { schoolYearOf, supportStaffGrantId } from '../shared/supportStaff';

const NOW = Date.UTC(2026, 10, 30, 18);
const DAY = 86_400_000;
const YEAR = schoolYearOf(NOW);
const STAFF = 'para@orono.k12.mn.us';
const T = 'teacher-1';
const R = 'roster-1';
const C = 'class-1';
const uid = (sid: string) => `uid-${sid}`;

const grant = (sid: string, staff = STAFF): [string, StubData] => [
  `support_staff_grants/${supportStaffGrantId(staff, T, R, sid)}`,
  {
    staffEmail: staff,
    teacherUid: T,
    rosterId: R,
    classlinkClassId: C,
    studentSourcedId: sid,
    route: 'teacher',
    approval: 'approved',
    caseloadId: null,
    addedByEmail: 'teacher@orono.k12.mn.us',
    addedAt: NOW - 10 * DAY,
    schoolYear: YEAR,
  },
];

const quiz = (
  id: string,
  over: { createdAt?: number } & StubData = {}
): [string, StubData][] => [
  [
    `users/${T}/quiz_assignments/a-${id}`,
    { sessionId: id, createdAt: over.createdAt ?? NOW - DAY },
  ],
  [
    `quiz_sessions/${id}`,
    {
      teacherUid: T,
      quizTitle: `Quiz ${id}`,
      classIds: [C],
      rosterIds: [R],
      createdAt: NOW - DAY,
      status: 'active',
      timeLimitMinutes: 30,
      totalQuestions: 4,
      ...over,
    },
  ],
];

const deps: NowDeps = {
  now: NOW,
  classLive: () => Promise.resolve(true),
  studentUid: uid,
  timeMultiplier: () => Promise.resolve(undefined),
};

describe('Caseload overview', () => {
  it('lists open work for attached students only, working students first', async () => {
    const stub = makeStubFirestore(
      Object.fromEntries([
        grant('s1'),
        grant('s2'),
        grant('s3', 'other@orono.k12.mn.us'),
        [`users/${T}/rosters/${R}`, { name: 'Period 3 Math' }],
        ...quiz('q1'),
        ...quiz('q-ended', { status: 'ended' }),
        ...quiz('q-closed', { closeAt: NOW - 1000 }),
        [
          `quiz_sessions/q1/responses/${uid('s1')}`,
          {
            studentUid: uid('s1'),
            status: 'in-progress',
            startedAt: NOW - 600_000,
            answers: [{ questionId: 'a', answer: '1' }],
            handRaisedAt: NOW,
            supportRun: { pausedAt: NOW - 1000 },
          },
        ],
        [
          `quiz_sessions/q-ended/responses/${uid('s1')}`,
          { studentUid: uid('s1'), status: 'in-progress', answers: [] },
        ],
      ])
    );
    const { rows } = await buildCaseloadNow(
      stub.db as unknown as Firestore,
      STAFF,
      deps
    );
    expect(
      rows.map((r) => [r.studentSourcedId, r.sessionId, r.status])
    ).toEqual([
      ['s1', 'q1', 'inProgress'],
      ['s2', 'q1', 'notStarted'],
    ]);
    expect(rows[0]).toMatchObject({
      className: 'Period 3 Math',
      title: 'Quiz q1',
      answered: 1,
      progress: { unit: 'answered', done: 1, total: 4 },
      paused: true,
      handRaised: true,
      timed: true,
    });
    expect(stub.writes).toEqual([]);

    const light = await buildCaseloadNow(
      stub.db as unknown as Firestore,
      STAFF,
      deps,
      parseNowInput({
        sessions: [
          { teacherUid: T, kind: 'quiz', sessionId: 'q1' },
          { teacherUid: 'someone-else', kind: 'quiz', sessionId: 'q1' },
        ],
      })
    );
    expect(light.rows.map((r) => r.studentSourcedId)).toEqual(['s1', 's2']);
    expect(light.sessions).toEqual([
      { teacherUid: T, kind: 'quiz', sessionId: 'q1', createdAt: null },
    ]);
  });

  it('finds a quiz assigned since the list was made, without listing the year again', async () => {
    const stub = makeStubFirestore(
      Object.fromEntries([
        grant('s1'),
        [`users/${T}/rosters/${R}`, { name: 'Period 3 Math' }],
        ...quiz('q1'),
        ...quiz('q-older', { createdAt: NOW - 2 * DAY }),
        ...quiz('q-new', { createdAt: NOW - 60_000 }),
      ])
    );
    const known = [
      {
        teacherUid: T,
        kind: 'quiz' as const,
        sessionId: 'q1',
        createdAt: null,
      },
    ];
    const ask = async (justAssigned: boolean) =>
      (
        await buildCaseloadNow(
          stub.db as unknown as Firestore,
          STAFF,
          deps,
          known,
          justAssigned
        )
      ).sessions.map((x) => x.sessionId);
    expect(await ask(false)).toEqual(['q1']);
    expect(await ask(true)).toEqual(['q-new', 'q1']);
  });

  it('rejects a malformed session list', () => {
    expect(parseNowInput({})).toBeNull();
    expect(() => parseNowInput({ sessions: [{ teacherUid: T }] })).toThrow();
    expect(() =>
      parseNowInput({
        sessions: [{ teacherUid: T, kind: 'x', sessionId: 'a' }],
      })
    ).toThrow();
    expect(() =>
      parseNowInput({
        sessions: Array.from({ length: 101 }, () => ({
          teacherUid: T,
          kind: 'quiz',
          sessionId: 'a',
        })),
      })
    ).toThrow();
  });

  it('returns nothing without a grant', async () => {
    const stub = makeStubFirestore(Object.fromEntries(quiz('q1')));
    expect(
      await buildCaseloadNow(stub.db as unknown as Firestore, STAFF, deps)
    ).toEqual({ rows: [], sessions: [] });
  });

  it('treats old, scheduled and closed work as not open', () => {
    expect(isOpenNow({ createdAt: NOW - DAY }, NOW)).toBe(true);
    expect(isOpenNow({ createdAt: NOW - 60 * DAY }, NOW)).toBe(false);
    expect(
      isOpenNow({ createdAt: NOW - 60 * DAY, dueAt: NOW + DAY }, NOW)
    ).toBe(true);
    expect(isOpenNow({ createdAt: NOW, openAt: NOW + 1000 }, NOW)).toBe(false);
    expect(isOpenNow({ createdAt: NOW, endedAt: NOW - 1 }, NOW)).toBe(false);
  });

  it('caps rows a student at a time, so no student is left out', () => {
    const rows = [
      { sid: 'a', n: 1 },
      { sid: 'a', n: 2 },
      { sid: 'a', n: 3 },
      { sid: 'b', n: 1 },
      { sid: 'c', n: 1 },
      { sid: 'c', n: 2 },
    ];
    expect(fairCap(rows, 4).map((r) => `${r.sid}${r.n}`)).toEqual([
      'a1',
      'b1',
      'c1',
      'a2',
    ]);
    expect(fairCap(rows, 10)).toHaveLength(6);
  });
});

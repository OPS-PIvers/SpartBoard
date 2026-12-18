import { describe, expect, it } from 'vitest';
import type { CaseloadStudentClass, CaseloadStudentWork } from './caseload';
import { caseloadLanding } from './caseloadLanding';
import { partitionLanding } from '@/utils/studentLanding';

const work = (over: Partial<CaseloadStudentWork>): CaseloadStudentWork => ({
  kind: 'quiz',
  sessionId: 's1',
  title: 'Quiz 1',
  createdAt: 1,
  openAt: null,
  dueAt: 100,
  closeAt: null,
  isNew: false,
  closed: false,
  status: 'notStarted',
  percent: null,
  awaitingGrade: false,
  submittedAt: null,
  ...over,
});

const cls = (work: CaseloadStudentWork[]): CaseloadStudentClass => ({
  teacherUid: 't1',
  teacherName: 'Okafor, Sam',
  rosterId: 'r1',
  classlinkClassId: 'c1',
  className: 'Biology 9',
  classPage: null,
  work,
});

describe('caseloadLanding', () => {
  it('turns Caseload work into the student landing inputs', () => {
    const out = caseloadLanding([
      cls([
        work({ status: 'done', percent: 90 }),
        work({
          kind: 'writing',
          sessionId: 's2',
          status: 'done',
          percent: 50,
          awaitingGrade: true,
          closed: true,
        }),
        work({ kind: 'video-activity', sessionId: 's3', status: 'inProgress' }),
      ]),
    ]);
    expect(out.classes.map((c) => c.classId)).toEqual(['t1/r1']);
    expect(
      out.assignments.map((a) => [a.compositeId, a.channel, a.gradingState])
    ).toEqual([
      ['quiz:s1', 'active', 'graded'],
      ['writing:s2', 'ended', 'not-graded'],
      ['video-activity:s3', 'active', 'not-graded'],
    ]);
    expect(out.assignments[0].classIds).toEqual(['t1/r1']);
    expect(out.checks['quiz:s1'].turnIn).toBe('turned-in');
    expect(out.checks['video-activity:s3'].turnIn).toBe('in-progress');
    expect(out.byId.get('writing:s2')?.classKey).toBe('t1/r1');
  });
});

describe('caseloadLanding attempts', () => {
  it('carries attempts left into the student page rows', () => {
    const out = caseloadLanding([
      cls([
        work({ status: 'done', attemptLimit: 3, attemptsUsed: 1 }),
        work({ sessionId: 's2', status: 'done' }),
      ]),
    ]);
    expect(out.assignments[0].attemptLimit).toBe(3);
    expect(out.checks['quiz:s1'].attemptsUsed).toBe(1);
    expect('attemptLimit' in out.assignments[1]).toBe(false);
  });
});

describe('caseloadLanding uses the student page rows', () => {
  const NOW = 1_000_000;
  const session = (over: Record<string, unknown>) => ({
    status: 'active',
    classIds: ['c1'],
    createdAt: 1,
    ...over,
  });
  const ids = (rows: { assignment: { compositeId: string } }[]) =>
    rows.map((r) => r.assignment.compositeId);

  it("puts every kind's resources under Resources", () => {
    const out = caseloadLanding([
      cls([
        work({
          kind: 'flashcards',
          sessionId: 'f1',
          session: session({ kind: 'study' }),
        }),
        work({
          kind: 'flashcards',
          sessionId: 'f2',
          session: session({ kind: 'check' }),
        }),
        work({
          kind: 'guided-learning',
          sessionId: 'g1',
          session: session({}),
        }),
        work({
          kind: 'mini-app',
          sessionId: 'm1',
          session: session({ workKind: 'work' }),
        }),
        work({
          kind: 'video-activity',
          sessionId: 'v1',
          session: session({ workKind: 'resource' }),
        }),
        work({ sessionId: 'q1', session: session({}) }),
        work({
          kind: 'flashcards',
          sessionId: 'f3',
          session: session({ kind: 'study', status: 'ended', endedAt: 5 }),
        }),
      ]),
    ]);
    const p = partitionLanding(out.assignments, out.checks, NOW);
    expect(ids(p.resources).sort()).toEqual([
      'flashcards:f1',
      'guided-learning:g1',
      'video-activity:v1',
    ]);
    expect(ids(p.work).sort()).toEqual([
      'flashcards:f2',
      'mini-app:m1',
      'quiz:q1',
    ]);
    expect(out.assignments.every((a) => a.classIds[0] === 't1/r1')).toBe(true);
  });

  it("applies the student's own pointer dates", () => {
    const out = caseloadLanding([
      cls([
        work({
          sessionId: 'q1',
          session: session({ dueAt: 10 }),
          pointer: { classId: 'c1', dueAt: 99 },
        }),
      ]),
    ]);
    expect(out.assignments[0].dueAt).toBe(99);
  });

  it('reads attempt caps and Focus mode from the trimmed option keys', () => {
    const out = caseloadLanding([
      cls([
        work({
          kind: 'video-activity',
          sessionId: 'v1',
          session: session({
            sessionOptions: { attemptLimit: 2, requireSchoolProfile: true },
          }),
        }),
        work({
          kind: 'flashcards',
          sessionId: 'f1',
          session: session({
            kind: 'check',
            rules: {
              attemptLimit: 4,
              sessionOptions: { requireSchoolProfile: true },
            },
          }),
        }),
      ]),
    ]);
    expect(
      out.assignments.map((a) => [a.attemptLimit, a.needsSchoolProfile])
    ).toEqual([
      [2, true],
      [4, true],
    ]);
  });

  it('keeps the old row shape for a server without session fields', () => {
    const out = caseloadLanding([cls([work({ kind: 'flashcards' })])]);
    expect(out.assignments[0].workKind).toBe('work');
  });
});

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

describe('caseloadLanding resources', () => {
  it('lists study flashcards under Resources, as the student page does', () => {
    const out = caseloadLanding([
      cls([
        work({ kind: 'flashcards', sessionId: 'f1', workKind: 'resource' }),
        work({ kind: 'flashcards', sessionId: 'f2', workKind: 'work' }),
        work({ sessionId: 'q1' }),
        work({
          kind: 'flashcards',
          sessionId: 'f3',
          workKind: 'resource',
          closed: true,
        }),
      ]),
    ]);
    const p = partitionLanding(out.assignments, out.checks, 50);
    const ids = (rows: { assignment: { compositeId: string } }[]) =>
      rows.map((r) => r.assignment.compositeId);
    expect(ids(p.resources)).toEqual(['flashcards:f1']);
    expect(ids(p.work).sort()).toEqual(['flashcards:f2', 'quiz:q1']);
  });
});

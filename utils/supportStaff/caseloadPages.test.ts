import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config/firebase', () => ({ functions: {} }));

import type { ClassRoster } from '@/types';
import {
  caseloadSection,
  foldCaseloadStudents,
  type CaseloadClass,
} from './caseload';
import type { SupportStaffListEntry } from './contract';
import {
  buildSupportedStudents,
  supportableRosters,
  teacherSetsForStudent,
} from './studentSupports';

const cls = (over: Partial<CaseloadClass>): CaseloadClass => ({
  teacherUid: 't1',
  teacherName: 'Lee',
  rosterId: 'r1',
  classlinkClassId: 'c1',
  className: 'Math',
  students: [],
  work: [],
  ...over,
});

const ana = { sourcedId: 's1', givenName: 'Ana', familyName: 'Rivera' };
const jo = { sourcedId: 's2', givenName: 'Jo', familyName: 'Ng' };

describe('foldCaseloadStudents', () => {
  it('lists each student once, A to Z, with every Class and a new mark', () => {
    const students = foldCaseloadStudents([
      cls({
        students: [ana, jo],
        work: [
          {
            kind: 'quiz',
            sessionId: 'q1',
            title: '',
            createdAt: null,
            openAt: null,
            dueAt: null,
            closeAt: null,
            studentIds: ['s1'],
            isNew: true,
          },
        ],
      }),
      cls({ rosterId: 'r2', classlinkClassId: 'c2', students: [ana] }),
    ]);
    expect(students.map((s) => s.sourcedId)).toEqual(['s2', 's1']);
    expect(students[1].classes.map((c) => c.rosterId)).toEqual(['r1', 'r2']);
    expect(students.map((s) => s.hasNew)).toEqual([false, true]);
  });
});

describe('caseloadSection', () => {
  it('sorts work into open, expired and completed', () => {
    expect(caseloadSection({ status: 'inProgress', closed: false })).toBe(
      'open'
    );
    expect(caseloadSection({ status: 'notStarted', closed: true })).toBe(
      'expired'
    );
    expect(caseloadSection({ status: 'done', closed: true })).toBe('completed');
  });
});

const student = (id: string, lastName: string) => ({
  id,
  firstName: 'A',
  lastName,
  pin: '',
  classLinkSourcedId: id,
});
const roster = (over: Partial<ClassRoster>): ClassRoster => ({
  id: 'r1',
  name: 'Math',
  driveFileId: null,
  studentCount: 2,
  createdAt: 0,
  origin: 'classlink',
  classlinkClassId: 'c1',
  students: [student('s1', 'Rivera'), student('s2', 'Ng')],
  ...over,
});
const entry = (
  staffEmail: string,
  ids: string[],
  approval: 'approved' | 'pending' | 'declined' = 'approved'
): SupportStaffListEntry => ({
  staffEmail,
  students: ids.map((studentSourcedId) => ({
    studentSourcedId,
    route: 'teacher',
    approval,
    addedByEmail: 't@x.org',
    addedAt: 0,
  })),
});

describe('buildSupportedStudents', () => {
  it('lists only students with staff, once each, and drops declined and former students', () => {
    const rosters = [
      roster({}),
      roster({ id: 'r2', name: 'Advisory', classlinkClassId: 'c2' }),
    ];
    const students = buildSupportedStudents(
      rosters,
      new Map([
        ['r1', [entry('b@x.org', ['s1', 'gone']), entry('a@x.org', ['s1'])]],
        [
          'r2',
          [entry('a@x.org', ['s1']), entry('c@x.org', ['s2'], 'declined')],
        ],
      ])
    );
    expect(students.map((s) => s.key)).toEqual(['s1']);
    expect(students[0].name).toBe('Rivera, A');
    expect(students[0].classes.map((c) => c.className)).toEqual([
      'Math',
      'Advisory',
    ]);
    expect(students[0].classes[0].staff.map((s) => s.email)).toEqual([
      'a@x.org',
      'b@x.org',
    ]);
  });

  it('skips hand-made rosters and rosters that failed to load', () => {
    expect(
      supportableRosters([
        roster({}),
        roster({ id: 'local', origin: 'local', classlinkClassId: undefined }),
        roster({ id: 'bad', loadError: 'x' }),
      ]).map((r) => r.id)
    ).toEqual(['r1']);
  });
});

describe('teacherSetsForStudent', () => {
  it("picks one student's sets out of the teacher's Classes", () => {
    const set = { override: {}, cleared: [], changes: {}, carriedIn: true };
    const out = teacherSetsForStudent(
      {
        c1: { s1: { wide: set, cls: set }, s2: { wide: null, cls: null } },
        c2: { s2: { wide: null, cls: null } },
      },
      's1',
      'me'
    );
    expect(out.wide).toBe(set);
    expect(out.classes).toEqual([
      { teacherUid: 'me', classlinkClassId: 'c1', cls: set },
    ]);
  });
});

import { describe, it, expect } from 'vitest';
import {
  assignmentAudience,
  matchAssignmentRosters,
  mergeAssignmentRoster,
} from '@/utils/assignmentRosterMerge';
import type { AssignmentPseudonymMaps } from '@/hooks/useAssignmentPseudonyms';
import type { ClassRoster, Student } from '@/types';

function student(id: string, first: string, extra: Partial<Student> = {}) {
  return { id, firstName: first, lastName: 'Doe', pin: id, ...extra };
}

function roster(
  id: string,
  students: Student[],
  extra: Partial<ClassRoster> = {}
) {
  return {
    id,
    name: `Period ${id}`,
    driveFileId: null,
    studentCount: students.length,
    createdAt: 0,
    students,
    ...extra,
  };
}

function maps(entries: [uid: string, refKey: string, given: string][]) {
  const m: Pick<
    AssignmentPseudonymMaps,
    'byStudentUid' | 'targetRefKeyByStudentUid'
  > = { byStudentUid: new Map(), targetRefKeyByStudentUid: new Map() };
  for (const [uid, refKey, given] of entries) {
    m.targetRefKeyByStudentUid.set(uid, refKey);
    m.byStudentUid.set(uid, { givenName: given, familyName: 'Doe' });
  }
  return m;
}

const ana = student('a', 'Ana', { classLinkSourcedId: 'SA' });
const ben = student('b', 'Ben', { classLinkSourcedId: 'SB' });
const pinOnly = student('c', 'Cal');
const p1 = roster('1', [ana, ben, pinOnly]);

describe('matchAssignmentRosters', () => {
  it('uses rosterIds, falling back to legacy period names', () => {
    const p2 = roster('2', []);
    expect(matchAssignmentRosters([p1, p2], { rosterIds: ['2'] })).toEqual([
      p2,
    ]);
    expect(
      matchAssignmentRosters([p1, p2], { periodNames: ['Period 1'] })
    ).toEqual([p1]);
    expect(matchAssignmentRosters([p1, p2], {})).toEqual([]);
  });
});

describe('assignmentAudience', () => {
  it('lists matchable roster students and skips PIN-only ones (D8)', () => {
    expect([...assignmentAudience({}, [p1]).keys()]).toEqual([
      'classlink:SA',
      'classlink:SB',
    ]);
  });

  it('drops skipped and removed students (D7)', () => {
    const audience = assignmentAudience(
      {
        excludedTargets: [{ kind: 'classlink', sourcedId: 'SA' }],
        removedStudentRefs: [{ kind: 'classlink', sourcedId: 'SB' }],
      },
      [p1]
    );
    expect(audience.size).toBe(0);
  });

  it('uses only targetStudents for an individually targeted assignment', () => {
    const audience = assignmentAudience(
      {
        targetMode: 'students',
        targetStudents: [{ kind: 'test', email: 'x@test.org' }],
      },
      [p1]
    );
    expect([...audience.keys()]).toEqual(['test:x@test.org']);
  });

  it('matches test-class students by email', () => {
    const t = roster('t', [student('e', 'Eve', { email: 'eve@test.org' })], {
      testClassId: 'tc1',
    });
    expect([...assignmentAudience({}, [t]).keys()]).toEqual([
      'test:eve@test.org',
    ]);
  });
});

describe('mergeAssignmentRoster', () => {
  it('adds a Missing row for a rostered student with no response (D4)', () => {
    const rows = mergeAssignmentRoster({
      targeting: {},
      matchedRosters: [p1],
      responses: [{ studentUid: 'uid-a' }],
      pseudonyms: maps([
        ['uid-a', 'classlink:SA', 'Ana'],
        ['uid-b', 'classlink:SB', 'Ben'],
      ]),
      unnamedLabel: 'Student',
    });
    expect(rows.map((r) => [r.kind, r.displayName])).toEqual([
      ['responded', 'Ana Doe'],
      ['missing', 'Ben Doe'],
    ]);
    const missing = rows[1];
    expect(missing.kind === 'missing' && missing.studentUid).toBe('uid-b');
  });

  it('leaves studentUid null when the pseudonym lookup has no entry', () => {
    const rows = mergeAssignmentRoster({
      targeting: {},
      matchedRosters: [roster('1', [ben])],
      responses: [],
      pseudonyms: maps([]),
      unnamedLabel: 'Student',
    });
    expect(rows).toEqual([
      {
        kind: 'missing',
        key: 'classlink:SB',
        refKey: 'classlink:SB',
        studentUid: null,
        displayName: 'Ben Doe',
        inAudience: true,
      },
    ]);
  });

  it('keeps responses from students outside the audience', () => {
    const rows = mergeAssignmentRoster({
      targeting: { excludedTargets: [{ kind: 'classlink', sourcedId: 'SB' }] },
      matchedRosters: [p1],
      responses: [{ studentUid: 'uid-b' }, { studentUid: 'pin-p1-07' }],
      pseudonyms: maps([
        ['uid-a', 'classlink:SA', 'Ana'],
        ['uid-b', 'classlink:SB', 'Ben'],
      ]),
      responseName: (r) => (r.studentUid.startsWith('pin-') ? 'Cal Doe' : ''),
      unnamedLabel: 'Student',
    });
    expect(
      rows.map((r) => [r.kind, r.displayName, r.inAudience, r.refKey])
    ).toEqual([
      ['missing', 'Ana Doe', true, 'classlink:SA'],
      ['responded', 'Ben Doe', false, 'classlink:SB'],
      ['responded', 'Cal Doe', false, null],
    ]);
  });

  it('marks an excused student instead of Missing (D18)', () => {
    const rows = mergeAssignmentRoster({
      targeting: {},
      matchedRosters: [p1],
      responses: [],
      pseudonyms: maps([]),
      excusedRefKeys: new Set(['classlink:SA']),
      unnamedLabel: 'Student',
    });
    expect(rows.map((r) => r.kind)).toEqual(['excused', 'missing']);
  });

  it('lists a student on two rosters once', () => {
    const rows = mergeAssignmentRoster({
      targeting: {},
      matchedRosters: [roster('1', [ana]), roster('2', [ana])],
      responses: [],
      pseudonyms: maps([]),
      unnamedLabel: 'Student',
    });
    expect(rows).toHaveLength(1);
  });

  it('uses the custom response key and lists a duplicate key once', () => {
    const rows = mergeAssignmentRoster({
      targeting: {},
      matchedRosters: [],
      responses: [
        { studentUid: 'u', id: 'doc-1' },
        { studentUid: 'u', id: 'doc-1' },
      ],
      pseudonyms: maps([]),
      responseKey: (r) => r.id,
      unnamedLabel: 'Student',
    });
    expect(rows.map((r) => [r.key, r.displayName])).toEqual([
      ['doc-1', 'Student'],
    ]);
  });
});

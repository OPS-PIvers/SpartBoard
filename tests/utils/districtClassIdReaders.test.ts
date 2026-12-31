import { describe, expect, it } from 'vitest';
import type { ClassRoster, PeriodAccess, ProjectGroup, Student } from '@/types';
import { specForRoster } from '@/utils/assignAvailability';
import { assignedClassSizes, pickedStudents } from '@/utils/assignedStudents';
import { studentMatcher } from '@/utils/assignedStudentSearch';
import { savedStudentsByClass } from '@/utils/assignTargets';
import { projectShareView } from '@/utils/bundleSubShareContent';
import { qualifyClassId } from '@/functions/src/shared/districtClassId';
import { issuedClassId } from '@/utils/districtClassMatch';
import type { GradeIndexRow } from '@/functions/src/shared/gradebookCore';
import { readLmsLink, schoologyLinkedTargets } from '@/utils/gradebook/lmsPush';
import { resultsClassFor } from '@/utils/gradebook/resultsView';
import { ltiSectionsKey } from '@/utils/ltiSectionsKey';
import { rawProjectGroups, rawProjectRun } from '@/utils/projectRunClasses';
import {
  mapLegacyClassIdsToRosterIds,
  runClassIds,
} from '@/utils/resolveAssignmentTargets';
import {
  directoryIdByIssuedId,
  withDirectoryClassIds,
} from '@/utils/studentClassLookup';
import {
  writingClassTimesBaseline,
  writingClassTimesEdit,
  type WritingStoredWindow,
} from '@/utils/writingClassTimes';

const student = (id: string, lastName: string): Student => ({
  id,
  firstName: 'Ann',
  lastName,
  pin: '01',
  classLinkSourcedId: id,
});

const rosters = [
  {
    id: 'r1',
    name: 'Period 1',
    classlinkClassId: 'c1',
    ltiContextId: '77',
    students: [student('a', 'Adams'), student('b', 'Brooks')],
  },
  {
    id: 'r2',
    name: 'Period 2',
    testClassId: 'c2',
    students: [student('d', 'Diaz')],
  },
] as unknown as ClassRoster[];

const DISTRICTS = ['orono', 'lakeview'];

const at = (day: number, hour: number) =>
  new Date(2030, 0, day, hour, 0).getTime();

describe.each(DISTRICTS)('class id readers for a teacher in %s', (orgId) => {
  const id = (raw: string) => qualifyClassId(orgId, raw);
  const narrowed = {
    targetMode: 'class' as const,
    rosterIds: ['r1', 'r2'],
    studentTargetClassIds: [id('c1')],
    targetStudents: [{ kind: 'classlink' as const, sourcedId: 'b' }],
    periodAccess: { [id('c1')]: { rosterId: 'r1' }, r2: { rosterId: 'r2' } },
  };

  it('names the picked students of a narrowed class', () => {
    expect(pickedStudents(narrowed, rosters, orgId)).toEqual({
      count: 1,
      classes: [{ rosterId: 'r1', label: 'Period 1', names: ['Brooks, Ann'] }],
      elsewhere: [],
      unnamed: 0,
      wholeClasses: [{ rosterId: 'r2', label: 'Period 2' }],
    });
    expect(assignedClassSizes(narrowed, rosters, orgId)).toEqual({
      [id('c1')]: 1,
      r2: 1,
    });
    expect(savedStudentsByClass(narrowed, rosters, orgId)).toEqual({
      r1: narrowed.targetStudents,
    });
  });

  it('searches a narrowed class by its picks only', () => {
    expect(studentMatcher(rosters, 'adams', orgId)?.(narrowed)).toBe(false);
    expect(studentMatcher(rosters, 'brooks', orgId)?.(narrowed)).toBe(true);
    expect(studentMatcher(rosters, 'diaz', orgId)?.(narrowed)).toBe(true);
  });

  it('opens gradebook results on the class', () => {
    const row = (raw: string) => ({ classId: id(raw) }) as GradeIndexRow;
    expect(resultsClassFor(rosters[0], [], null, orgId)?.key).toBe(id('c1'));
    expect(resultsClassFor(rosters[0], [], row('c1'), orgId)?.key).toBe(
      id('c1')
    );
    expect(resultsClassFor(rosters[0], [], row('c2'), orgId)).toBeNull();
  });

  it('finds the linked Schoology section of a class', () => {
    const linked = schoologyLinkedTargets(rosters, orgId);
    expect(readLmsLink({ classIds: [id('c1')] }, linked)).toMatchObject({
      lms: 'schoology',
    });
    expect(readLmsLink({ classIds: [id('c2')] }, linked)).toBeNull();
  });

  it('lists each run class once, in the form sessions store', () => {
    expect(
      runClassIds(
        { classIds: [id('c1')], rosterIds: ['r1', 'r2'] },
        rosters,
        orgId
      )
    ).toEqual([id('c1'), id('c2')]);
  });

  it('remembers classes saved by class id', () => {
    expect(mapLegacyClassIdsToRosterIds([id('c1')], rosters, orgId)).toEqual([
      'r1',
    ]);
  });

  it('reads Schoology section ids, which never carry a district', () => {
    expect(
      ltiSectionsKey({
        ltiNrps: true,
        classIds: [id('c1'), id('schoology:9')],
        classPeriodByClassId: { [id('schoology:8')]: 'P1' },
      })
    ).toBe('schoology:8,schoology:9');
  });

  it('reads and edits a Writing due date for one class', () => {
    const row = (rosterId: string, closeAt: number) =>
      ({ state: 'open', openAt: at(7, 8), closeAt, rosterId }) as PeriodAccess;
    const stored: WritingStoredWindow = {
      createdAt: at(1, 8),
      accessMode: 'assignment',
      classIds: [id('c1'), id('c2')],
      openAt: at(7, 8),
      closeAt: at(9, 14),
      dueAt: at(9, 14),
      dueAtByClassId: { [id('c1')]: at(8, 14), [id('c2')]: at(9, 14) },
      periodAccess: {
        [id('c1')]: row('r1', at(8, 14)),
        [id('c2')]: row('r2', at(9, 14)),
      },
    };
    const baseline = writingClassTimesBaseline(stored, rosters, orgId);
    const spec = specForRoster(baseline.value, 'r1');
    const out = writingClassTimesEdit({
      stored,
      baseline,
      rosters,
      orgId,
      availability: {
        ...baseline.value,
        byRoster: {
          ...baseline.value.byRoster,
          r1: { ...spec, closes: { ...spec.closes, day: '2030-01-07' } },
        },
      },
    });
    expect(out.rows).toEqual({ [id('c1')]: { closeAt: at(7, 14) } });
    expect(out.classDues).toEqual({
      [id('c1')]: at(7, 14),
      [id('c2')]: at(9, 14),
    });
  });

  it('shows project classes by their roster ids', () => {
    const run = {
      id: 'run-1',
      ...(orgId === 'orono' ? {} : { orgId }),
      classIds: [id('c1'), 'local:9'],
      classNames: { [id('c1')]: 'Period 1' },
    };
    const groups = [
      { id: 'g1', name: 'G', classId: id('c1'), order: 0, stepStates: {} },
    ] as unknown as ProjectGroup[];
    expect(rawProjectRun(run)).toMatchObject({
      classIds: ['c1', 'local:9'],
      classNames: { c1: 'Period 1' },
    });
    expect(rawProjectGroups(run, groups)[0].classId).toBe('c1');
    const shared = projectShareView(run, 'p1', groups);
    expect(shared.run.classNames).toEqual({ c1: 'Period 1' });
    expect(shared.groups[0].classId).toBe('c1');
  });

  it('puts a student’s work under the class their list names', () => {
    const issued = [...new Set([id('c1'), 'c1', id('c2')])];
    const lookup = directoryIdByIssuedId(['c1', 'c2'], issued);
    const work = [
      { classIds: [...new Set([id('c1'), 'c1'])] },
      { classIds: [id('c2')] },
      { classIds: ['schoology:9'] },
    ];
    expect(withDirectoryClassIds(work, lookup).map((w) => w.classIds)).toEqual([
      ['c1'],
      ['c2'],
      ['schoology:9'],
    ]);
  });
});

describe('Orono class ids', () => {
  it('pass through untouched', () => {
    const work = [{ classIds: ['c1'] }];
    expect(
      withDirectoryClassIds(work, directoryIdByIssuedId(['c1'], ['c1']))
    ).toBe(work);
    const run = { id: 'run-1', classIds: ['c1'] };
    expect(rawProjectRun(run)).toBe(run);
  });
});

describe('issuedClassId', () => {
  it('prefers the district form and ignores source prefixes', () => {
    expect(issuedClassId('c1', ['c1', 'lakeview:c1'])).toBe('lakeview:c1');
    expect(issuedClassId('c1', ['c1'])).toBe('c1');
    expect(issuedClassId('9', ['schoology:9'])).toBe('9');
    expect(issuedClassId('c1', ['lakeview:xc1'])).toBe('c1');
  });
});

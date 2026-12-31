import { describe, expect, it } from 'vitest';
import type { ClassRoster, Student } from '@/types';
import {
  DEFAULT_GRADEBOOK_SETTINGS,
  newColumnConfig,
  type GradeIndexRow,
} from '@/functions/src/shared/gradebookCore';
import { buildAnalysisData, shortClassName } from './buildAnalysisData';
import {
  EMPTY_ANALYSIS_FILTER,
  activeFilterCount,
  countedPct,
  filterColumns,
  filterStudents,
  studentOverall,
} from './analysisData';

const NOW = new Date(2026, 9, 20).getTime();
const day = (d: number) => new Date(2026, 9, d, 12).getTime();

const student = (id: string, first: string, last: string): Student => ({
  id,
  firstName: first,
  lastName: last,
  pin: '1',
});
const roster = (
  id: string,
  name: string,
  students: Student[],
  groups: ClassRoster['groups'] = []
): ClassRoster => ({
  id,
  name,
  driveFileId: null,
  studentCount: students.length,
  createdAt: 0,
  classlinkClassId: `c-${id}`,
  students,
  groups,
});

const row = (
  sessionId: string,
  uid: string,
  rosterId: string,
  points: number | null,
  at: number
): GradeIndexRow => ({
  kind: 'quiz',
  sessionId,
  studentUid: uid,
  ownerUid: 't',
  editorUids: [],
  rosterIds: [rosterId],
  classIds: [],
  title: sessionId.toUpperCase(),
  rawPct: points === null ? null : points * 10,
  points,
  max: 10,
  state: points === null ? 'not-attempted' : 'scored',
  submittedAt: points === null ? null : at,
  dueAt: at,
  openAt: null,
  closeAt: null,
  createdAt: at,
  attempts: [],
  targetEvidence: [],
  published: true,
  assigned: true,
  updatedAt: 1,
});

const ana = student('s1', 'Ana', 'Ruiz');
const ben = student('s2', 'Ben', 'Adams');
const cy = student('s3', 'Cy', 'Lee');
const p1 = roster(
  'r1',
  'English 8 · Period 1',
  [ana, ben],
  [{ id: 'g1', name: 'Table 1', studentIds: ['s1'] }]
);
const p2 = roster('r2', 'English 8 · Period 2', [cy]);
const classes = [
  {
    roster: p1,
    studentByUid: new Map([
      ['u1', ana],
      ['u2', ben],
    ]),
  },
  { roster: p2, studentByUid: new Map([['u3', cy]]) },
];
const rows = [
  row('q1', 'u1', 'r1', 9, day(1)),
  row('q1', 'u2', 'r1', 5, day(1)),
  row('q2', 'u1', 'r1', 7, day(10)),
  row('q2', 'u2', 'r1', null, day(10)),
  row('q3', 'u3', 'r2', 8, day(5)),
];
const build = (
  scope = classes,
  configs = [] as ReturnType<typeof newColumnConfig>[]
) =>
  buildAnalysisData({
    ownerUid: 't',
    rows,
    marks: [],
    configs,
    classes: scope,
    settings: DEFAULT_GRADEBOOK_SETTINGS,
    now: NOW,
  });

describe('buildAnalysisData', () => {
  it('combines every Class for All my classes, names Last, First', () => {
    const { data, roster, classesByUid } = build();
    expect(data.students.map((s) => s.name)).toEqual([
      'Adams, Ben',
      'Lee, Cy',
      'Ruiz, Ana',
    ]);
    expect(data.columns.map((c) => c.sessionId)).toEqual(['q1', 'q3', 'q2']);
    expect(roster.groups).toEqual([
      { id: 'g1', name: 'Period 1 · Table 1', studentIds: ['s1'] },
    ]);
    expect(classesByUid.get('u3')).toEqual(['r2']);
    expect(data.overallPct).toBeUndefined();
  });

  it('keeps only the picked Class and its rows', () => {
    const { data, roster } = build([classes[1]]);
    expect(data.students.map((s) => s.uid)).toEqual(['u3']);
    expect(data.columns.map((c) => c.sessionId)).toEqual(['q3']);
    expect(roster.groups).toEqual([]);
  });

  it('counts each score and marks past-due work missing', () => {
    const { data } = build();
    expect(countedPct(data.cell('q1', 'u1').final)).toBe(90);
    expect(data.cell('q2', 'u2').final.flags.map((f) => f.id)).toContain(
      'missing'
    );
    expect(countedPct(data.cell('q3', 'u1').final)).toBeNull();
  });

  it('counts work a student never opened as Missing, like the Gradebook', () => {
    const session: GradeIndexRow = {
      ...row('q1', '', 'r1', null, day(1)),
      assigned: false,
      assignees: {
        individual: false,
        limitedClassIds: [],
        complete: true,
        paper: false,
        classes: {
          c1: {
            rosterId: 'r1',
            dueAt: day(1),
            closeAt: null,
            students: ['u1', 'u2'],
          },
        },
        students: {},
      },
    };
    const { data } = buildAnalysisData({
      ownerUid: 't',
      rows: [rows[0], session],
      marks: [],
      configs: [],
      classes: [classes[0]],
      settings: DEFAULT_GRADEBOOK_SETTINGS,
      now: NOW,
    });
    expect(countedPct(data.cell('q1', 'u2').final)).toBe(0);
    expect(countedPct(data.cell('q1', 'u1').final)).toBe(90);
  });

  it('drops a column hidden in every Class in scope', () => {
    const hidden = {
      ...newColumnConfig({ kind: 'quiz', sessionId: 'q3', ownerUid: 't' }),
      hiddenInRosterIds: ['r2'],
    };
    expect(
      build(classes, [hidden]).data.columns.map((c) => c.sessionId)
    ).toEqual(['q1', 'q2']);
  });

  it('averages a student over the shown columns without a gradebook overall', () => {
    const { data } = build();
    expect(studentOverall(data, data.columns, 'u1')).toBe(80);
  });

  it('filters by assignments, students, teams and dates', () => {
    const { data, roster } = build();
    const f = { ...EMPTY_ANALYSIS_FILTER, sessions: ['q2'] };
    expect(filterColumns(data, f).map((c) => c.sessionId)).toEqual(['q2']);
    expect(
      filterColumns(data, {
        ...EMPTY_ANALYSIS_FILTER,
        from: '2026-10-02',
        to: '2026-10-09',
      }).map((c) => c.sessionId)
    ).toEqual(['q3']);
    expect(
      filterStudents(
        data,
        { ...EMPTY_ANALYSIS_FILTER, students: ['u3'], groups: ['g1'] },
        roster
      ).map((s) => s.uid)
    ).toEqual(['u3', 'u1']);
    expect(
      activeFilterCount({
        ...EMPTY_ANALYSIS_FILTER,
        students: ['u3'],
        groups: ['g1'],
        from: '2026-10-02',
      })
    ).toBe(2);
  });

  it('filters by grading period', () => {
    const { data } = build();
    expect(
      filterColumns(data, { ...EMPTY_ANALYSIS_FILTER, period: 'p' }, [
        { id: 'p', label: 'Q1', start: '2026-10-05', end: '2026-10-31' },
      ]).map((c) => c.sessionId)
    ).toEqual(['q3', 'q2']);
  });

  it('matches a team and accommodations in a second class by student, not by class id', () => {
    const anaAgain = { ...ana, id: 'other-id' };
    const p3 = {
      ...roster(
        'r3',
        'Advisory A',
        [anaAgain],
        [{ id: 'g3', name: 'Crew', studentIds: ['other-id'] }]
      ),
      defaultOverridesByStudentId: { 'other-id': {} },
    } as ClassRoster;
    const { data, roster: facts } = build([
      { roster: p3, studentByUid: new Map([['u1', anaAgain]]) },
      ...classes,
    ]);
    const team = filterStudents(
      data,
      { ...EMPTY_ANALYSIS_FILTER, groups: ['g1'] },
      facts
    );
    expect(team.map((s) => s.uid)).toEqual(['u1']);
    expect(
      filterStudents(
        data,
        { ...EMPTY_ANALYSIS_FILTER, accommodation: 'yes' },
        facts
      ).map((s) => s.uid)
    ).toEqual(['u1']);
  });

  it('shortens a class name to its section', () => {
    expect(shortClassName('English 8 · Period 4')).toBe('Period 4');
    expect(shortClassName('Homeroom')).toBe('Homeroom');
  });
});

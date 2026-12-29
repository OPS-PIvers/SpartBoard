import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, expect, vi } from 'vitest';

vi.mock('./functionsInit', () => ({}));

import {
  addRosterTeachers,
  OPEN_SOURCES,
  keepTaughtOwners,
  buildActiveStudentRows,
  latestOpensByStudent,
  orderSectionsForNameLookup,
  selectMonthlyActive,
  storedSectionIds,
} from './adminActiveStudents';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

describe('selectMonthlyActive', () => {
  it('keeps the last 30 days, newest first, and drops missing sign-ins', () => {
    const result = selectMonthlyActive(
      [
        { uid: 'old', sectionIds: [], lastSignInMs: NOW - 31 * DAY },
        { uid: 'a', sectionIds: [], lastSignInMs: NOW - 2 * DAY },
        { uid: 'none', sectionIds: [], lastSignInMs: 0 },
        { uid: 'b', sectionIds: [], lastSignInMs: NOW - 1000 },
      ],
      NOW
    );
    expect(result.map((s) => s.uid)).toEqual(['b', 'a']);
  });
});

describe('storedSectionIds', () => {
  it('asks for both stored forms outside Orono and the raw ids in Orono', () => {
    expect(storedSectionIds('lakeview', ['s1', 'schoology:2'])).toEqual([
      's1',
      'lakeview:s1',
      'schoology:2',
    ]);
    expect(storedSectionIds('orono', ['s1', 's2'])).toEqual(['s1', 's2']);
  });
});

describe('orderSectionsForNameLookup', () => {
  it('orders rostered sections by how many students they cover', () => {
    const order = orderSectionsForNameLookup(
      [
        { uid: 'a', sectionIds: ['s1', 's2', 'lunch'], lastSignInMs: NOW },
        { uid: 'b', sectionIds: ['s2'], lastSignInMs: NOW },
        { uid: 'c', sectionIds: ['s2', 's3'], lastSignInMs: NOW },
      ],
      new Set(['s1', 's2', 's3'])
    );
    expect(order).toEqual(['s2', 's1', 's3']);
  });
});

describe('latestOpensByStudent', () => {
  it('keeps the latest open per student and teacher', () => {
    const map = latestOpensByStudent([
      { studentUid: 'a', teacherUid: 't1', openedMs: 5 },
      { studentUid: 'a', teacherUid: 't1', openedMs: 9 },
      { studentUid: 'a', teacherUid: 't2', openedMs: 3 },
    ]);
    expect([...(map.get('a') ?? [])]).toEqual([
      ['t1', 9],
      ['t2', 3],
    ]);
  });
});

describe('buildActiveStudentRows', () => {
  it('names each teacher once with their latest open, sorted by name', () => {
    const rows = buildActiveStudentRows({
      students: [
        { uid: 'a', sectionIds: [], lastSignInMs: 50 },
        { uid: 'b', sectionIds: [], lastSignInMs: 40 },
      ],
      opensByStudent: new Map([
        [
          'a',
          new Map([
            ['t1', 30],
            ['t2', 20],
            ['t3', 10],
          ]),
        ],
      ]),
      teacherNames: new Map([
        ['t1', 'Ms. Zed'],
        ['t2', 'Mr. Adams'],
        ['t3', 'Ms. Zed'],
      ]),
      namesByUid: new Map([['a', 'Ana Lee']]),
    });
    expect(rows).toEqual([
      {
        name: 'Ana Lee',
        teachers: [
          { name: 'Mr. Adams', lastOpenedMs: 20 },
          { name: 'Ms. Zed', lastOpenedMs: 30 },
        ],
        lastSignInMs: 50,
      },
      { name: '', teachers: [], lastSignInMs: 40 },
    ]);
  });
});

describe('orderSectionsForNameLookup cover', () => {
  it('puts a greedy cover first so redundant sections come last', () => {
    const order = orderSectionsForNameLookup(
      [
        { uid: 'a', sectionIds: ['big', 'x'], lastSignInMs: NOW },
        { uid: 'b', sectionIds: ['big', 'x'], lastSignInMs: NOW },
        { uid: 'c', sectionIds: ['big', 'y'], lastSignInMs: NOW },
        { uid: 'd', sectionIds: ['z'], lastSignInMs: NOW },
      ],
      new Set(['big', 'x', 'y', 'z'])
    );
    expect(order.slice(0, 2)).toEqual(['big', 'z']);
    expect(order.slice(2).sort()).toEqual(['x', 'y']);
  });

  it('skips students who already have a name', () => {
    const order = orderSectionsForNameLookup(
      [
        { uid: 'a', sectionIds: ['s1'], lastSignInMs: NOW },
        { uid: 'b', sectionIds: ['s2'], lastSignInMs: NOW },
      ],
      new Set(['s1', 's2']),
      new Set(['a'])
    );
    expect(order).toEqual(['s2']);
  });
});

describe('addRosterTeachers', () => {
  it('adds the teachers who imported a student class, dated by the later of open and sign-in', () => {
    const opens = new Map([['a', new Map([['t1', 30]])]]);
    const result = addRosterTeachers(
      opens,
      [
        { uid: 'a', sectionIds: ['s1'], lastSignInMs: 50 },
        { uid: 'b', sectionIds: ['s1', 's2'], lastSignInMs: 40 },
        { uid: 'c', sectionIds: ['lunch'], lastSignInMs: 20 },
      ],
      new Map([
        ['s1', new Set(['t1', 't2'])],
        ['s2', new Set(['t3'])],
      ])
    );
    expect([...(result.get('a') ?? [])]).toEqual([
      ['t1', 50],
      ['t2', 50],
    ]);
    expect([...(result.get('b') ?? [])]).toEqual([
      ['t1', 40],
      ['t2', 40],
      ['t3', 40],
    ]);
    expect(result.has('c')).toBe(false);
  });
});

describe('keepTaughtOwners', () => {
  it('drops a roster owner ClassLink does not list as teaching the class', () => {
    const owners = keepTaughtOwners(
      new Map([
        ['s1', new Set(['real', 'claimed'])],
        ['s2', new Set(['claimed'])],
      ]),
      new Map([
        ['real', new Set(['s1'])],
        ['claimed', new Set(['other'])],
      ])
    );
    expect([...owners]).toEqual([['s1', new Set(['real'])]]);
  });
});

describe('OPEN_SOURCES', () => {
  it('counts opening a writing assignment', () => {
    expect(OPEN_SOURCES).toContainEqual({
      group: 'responses',
      sessions: 'writing_assignment_sessions',
      studentField: 'studentUid',
      timeField: 'startedAt',
    });
  });

  it('has a collection group index for every source', () => {
    const { indexes } = JSON.parse(
      readFileSync(resolve(__dirname, '../../firestore.indexes.json'), 'utf8')
    ) as {
      indexes: {
        collectionGroup: string;
        queryScope: string;
        fields: { fieldPath: string }[];
      }[];
    };
    for (const src of OPEN_SOURCES) {
      expect(
        indexes.some(
          (i) =>
            i.collectionGroup === src.group &&
            i.queryScope === 'COLLECTION_GROUP' &&
            i.fields[0]?.fieldPath === src.studentField &&
            i.fields[1]?.fieldPath === src.timeField
        ),
        src.sessions
      ).toBe(true);
    }
  });
});

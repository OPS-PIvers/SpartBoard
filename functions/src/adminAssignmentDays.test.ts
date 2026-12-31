import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALL_BUILDINGS,
  WORK_SOURCES,
  chicagoDayStartMs,
  foldAssignmentDays,
  measureAssignmentDays,
  median,
  summarizeAssignmentDays,
  type AssignmentDayDoc,
  type AssignmentEvent,
} from './adminAssignmentDays';
import type * as admin from './firebaseAdmin';

const buildingsByUid = new Map([
  ['t1', ['high', 'middle']],
  ['t2', []],
]);
const at = Date.parse('2026-12-15T16:00:00Z');
const event = (over: Partial<AssignmentEvent>): AssignmentEvent => ({
  kind: 'created',
  type: 'quiz',
  at,
  teacherUid: 't1',
  ...over,
});

describe('chicagoDayStartMs', () => {
  it('finds midnight in winter and summer time', () => {
    expect(new Date(chicagoDayStartMs('2026-12-15')).toISOString()).toBe(
      '2026-12-15T06:00:00.000Z'
    );
    expect(new Date(chicagoDayStartMs('2026-07-15')).toISOString()).toBe(
      '2026-07-15T05:00:00.000Z'
    );
  });

  it('finds midnight on the days the clocks change', () => {
    expect(new Date(chicagoDayStartMs('2026-03-08')).toISOString()).toBe(
      '2026-03-08T06:00:00.000Z'
    );
    expect(new Date(chicagoDayStartMs('2026-11-01')).toISOString()).toBe(
      '2026-11-01T05:00:00.000Z'
    );
  });
});

describe('foldAssignmentDays', () => {
  it('counts a teacher in each building once and in the total once', () => {
    const [day] = foldAssignmentDays({
      dates: ['2026-12-15'],
      events: [
        event({}),
        event({ kind: 'started' }),
        event({ kind: 'started' }),
        event({ kind: 'submitted' }),
        event({ teacherUid: 't2' }),
      ],
      lags: [{ type: 'quiz', at, teacherUid: 't1', hours: 5 }],
      buildingsByUid,
    });
    expect(day.buildings[ALL_BUILDINGS].quiz).toEqual({
      created: 2,
      started: 2,
      submitted: 1,
    });
    expect(day.buildings.high.quiz.created).toBe(1);
    expect(day.buildings.middle.quiz.created).toBe(1);
    expect(day.buildings.none.quiz.created).toBe(1);
    expect(day.teacherUids).toEqual(['t1', 't2']);
    expect(day.lagHours).toEqual({ quiz: [5] });
  });

  it('leaves out teachers from another district and other days', () => {
    const [day] = foldAssignmentDays({
      dates: ['2026-12-15'],
      events: [
        event({ teacherUid: 'other' }),
        event({ at: at + 48 * 3_600_000 }),
      ],
      lags: [],
      buildingsByUid,
    });
    expect(day.buildings).toEqual({});
  });
});

describe('measureAssignmentDays', () => {
  it('leaves a teacher post on an Activity Wall out of submissions', async () => {
    const session = {
      path: 'activity_wall_sessions/s1',
      parent: { id: 'activity_wall_sessions' },
    };
    const posts = [
      { submittedAt: at },
      { submittedAt: at, authorRole: 'teacher' },
    ].map((data: Record<string, unknown>) => ({
      ref: { parent: { parent: session } },
      get: (field: string) => data[field],
    }));
    const query = (docs: unknown[]) => {
      const self = {
        where: () => self,
        select: () => self,
        get: () => Promise.resolve({ docs }),
      };
      return self;
    };
    const db = {
      collection: () => query([]),
      collectionGroup: (name: string) =>
        query(name === 'submissions' ? posts : []),
      getAll: () =>
        Promise.resolve([{ ref: { path: session.path }, get: () => 't1' }]),
    } as unknown as admin.firestore.Firestore;

    const [day] = await measureAssignmentDays(
      db,
      '2026-12-15',
      '2026-12-15',
      buildingsByUid
    );
    expect(day.buildings[ALL_BUILDINGS]['activity-wall'].submitted).toBe(1);
  });
});

describe('summarizeAssignmentDays', () => {
  const doc = (date: string, created: number): AssignmentDayDoc => ({
    date,
    buildings: {
      [ALL_BUILDINGS]: { quiz: { created, started: 0, submitted: 0 } },
    },
    teacherUids: ['t1'],
    lagHours: { quiz: [created] },
  });

  it('splits recent from the 30 days before and groups by week', () => {
    const out = summarizeAssignmentDays(
      [doc('2026-10-20', 9), doc('2026-11-20', 4), doc('2026-12-30', 2)],
      '2026-12-30',
      buildingsByUid
    );
    expect(out?.recent[ALL_BUILDINGS].quiz.created).toBe(2);
    expect(out?.previous?.[ALL_BUILDINGS].quiz.created).toBe(4);
    expect(out?.weeks.map((w) => w.week)).toEqual([
      '2026-10-18',
      '2026-11-15',
      '2026-12-27',
    ]);
    expect(out?.assigningTeachers).toEqual({
      [ALL_BUILDINGS]: 1,
      high: 1,
      middle: 1,
    });
    expect(out?.scoreLag.quiz).toEqual({ medianHours: 2, assignments: 1 });
  });

  it('gives no comparison until the earlier 30 days are covered', () => {
    const out = summarizeAssignmentDays(
      [doc('2026-12-29', 2)],
      '2026-12-30',
      buildingsByUid
    );
    expect(out?.previous).toBeNull();
    expect(
      summarizeAssignmentDays([], '2026-12-30', buildingsByUid)
    ).toBeUndefined();
  });

  it('takes the middle of an even list', () => {
    expect(median([1, 9, 3, 5])).toBe(4);
  });
});

describe('firestore.indexes.json', () => {
  it('has a collection group index for every nightly query', () => {
    const { fieldOverrides } = JSON.parse(
      readFileSync(resolve(__dirname, '../../firestore.indexes.json'), 'utf8')
    ) as {
      fieldOverrides: {
        collectionGroup: string;
        fieldPath: string;
        indexes: { queryScope: string; order?: string }[];
      }[];
    };
    const needed = [
      ...WORK_SOURCES.map((s) => [s.group, s.field]),
      ['responses', 'returnedAt'],
      ...[
        'quiz_assignments',
        'video_activity_assignments',
        'guided_learning_assignments',
        'miniapp_assignments',
      ].flatMap((c) => [
        [c, 'createdAt'],
        [c, 'scorePublishedAt'],
      ]),
      ['flashcard_assignments', 'createdAt'],
      ['activity_wall_assignments', 'createdAt'],
    ];
    for (const [group, field] of needed) {
      const row = fieldOverrides.find(
        (f) => f.collectionGroup === group && f.fieldPath === field
      );
      expect(
        row?.indexes.filter((i) => i.order === 'ASCENDING').length,
        `${group}.${field}`
      ).toBe(2);
    }
  });
});

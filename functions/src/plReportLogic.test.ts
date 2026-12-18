import { describe, expect, it } from 'vitest';
import type { PlProgress } from './plProgressLogic';
import type { PlPath } from './plPathLogic';
import { assignedPeople, moduleCounts, pathCounts } from './plReportLogic';

const member = (email: string, positionId: string, buildingIds: string[]) => ({
  email,
  positionId,
  buildingIds,
});

describe('module report counts', () => {
  it('reaches named people who have not left, and anyone whose position and building match', () => {
    const people = assignedPeople(
      [
        {
          moduleId: 'm',
          positionIds: ['teacher'],
          buildingIds: ['oms'],
          emails: [],
        },
        {
          moduleId: 'm',
          positionIds: [],
          buildingIds: [],
          emails: ['new@x.org', 'gone@x.org'],
        },
      ],
      {
        members: [
          member('a@x.org', 'teacher', ['oms']),
          member('b@x.org', 'teacher', ['ohs']),
          member('c@x.org', 'para', ['oms']),
        ],
        left: new Set(['gone@x.org']),
      }
    );
    expect([...people].sort()).toEqual(['a@x.org', 'new@x.org']);
  });

  it('splits assigned people by state and counts everyone else apart', () => {
    const counts = moduleCounts(
      new Set(['a', 'b', 'c', 'd']),
      new Map([
        ['a', 'completed'],
        ['b', 'in-progress'],
        ['e', 'completed'],
        ['f', 'in-progress'],
        ['g', 'in-progress'],
      ] as const)
    );
    expect(counts).toEqual({
      assigned: { people: 4, finished: 1, inProgress: 1, notStarted: 2 },
      others: { finished: 1, inProgress: 2 },
    });
  });
});

const done = (moduleId: string, scores: Record<string, number> = {}) =>
  ({
    moduleId,
    moduleVersion: 1,
    assignmentId: null,
    state: 'completed',
    parts: Object.fromEntries(
      Object.entries(scores).map(([id, score]) => [id, { at: 1, score }])
    ),
    startedAt: 1,
    updatedAt: 1,
    completedAt: 1,
  }) satisfies PlProgress;
const started = (moduleId: string): PlProgress => ({
  ...done(moduleId),
  state: 'in-progress',
  completedAt: null,
});

describe('path report counts', () => {
  // Intro routes by score: 80% or more skips Basics and goes to Deep dive.
  const path: PlPath = {
    status: 'published',
    catalog: true,
    version: 1,
    nodes: [
      {
        id: 'n1',
        moduleId: 'intro',
        next: {
          kind: 'score',
          partId: 'q',
          minPercent: 80,
          pass: 'n3',
          otherwise: 'n2',
        },
      },
      { id: 'n2', moduleId: 'basics', next: { kind: 'go', to: 'n3' } },
      { id: 'n3', moduleId: 'deep', next: { kind: 'go', to: '' } },
    ],
  };

  it('counts who reached each module, where they stopped and the routes they took', () => {
    const progress = new Map([
      [
        'intro',
        new Map([
          ['high@x.org', done('intro', { q: 90 })],
          ['low@x.org', done('intro', { q: 50 })],
          ['new@x.org', started('intro')],
        ]),
      ],
      ['basics', new Map([['low@x.org', done('basics')]])],
      ['deep', new Map([['high@x.org', done('deep')]])],
    ]);
    const report = pathCounts(
      path,
      new Set(['high@x.org', 'low@x.org', 'idle@x.org']),
      progress,
      () => undefined
    );
    expect(report.assigned).toEqual({
      people: 3,
      finished: 1,
      inProgress: 1,
      notStarted: 1,
    });
    expect(report.others).toEqual({ finished: 0, inProgress: 1 });
    expect(report.nodes).toEqual({
      n1: { reached: 3, finished: 2 },
      n2: { reached: 1, finished: 1 },
      n3: { reached: 2, finished: 1 },
    });
    expect(report.lines).toEqual({
      '|to': 3,
      'n1|pass': 1,
      'n1|otherwise': 1,
      'n2|to': 1,
      'n3|to': 1,
    });
  });

  it('routes by position from the member record', () => {
    const byPosition: PlPath = {
      ...path,
      nodes: [
        {
          id: 'n1',
          moduleId: 'intro',
          next: {
            kind: 'position',
            branches: [{ ids: ['para'], to: 'n2' }],
            otherwise: '',
          },
        },
        { id: 'n2', moduleId: 'basics', next: { kind: 'go', to: '' } },
      ],
    };
    const report = pathCounts(
      byPosition,
      new Set(),
      new Map([
        [
          'intro',
          new Map([
            ['p@x.org', done('intro')],
            ['t@x.org', done('intro')],
          ]),
        ],
      ]),
      (email) =>
        email === 'p@x.org'
          ? { positionId: 'para', buildingLevels: [] }
          : undefined
    );
    expect(report.lines).toEqual({ '|to': 2, 'n1|0': 1, 'n1|otherwise': 1 });
    expect(report.others).toEqual({ finished: 1, inProgress: 1 });
  });
});

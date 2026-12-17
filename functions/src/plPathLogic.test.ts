import { describe, expect, it } from 'vitest';
import {
  FINISH,
  isPathData,
  moduleFacts,
  pathProgress,
  readPath,
  walkPath,
  type PathNode,
} from './plPathLogic';
import type { PlProgress } from './plProgressLogic';

const nodes: PathNode[] = [
  {
    id: 'n1',
    moduleId: 'pre',
    next: {
      kind: 'score',
      partId: 'q',
      minPercent: 80,
      pass: 'n3',
      otherwise: 'n2',
    },
  },
  { id: 'n2', moduleId: 'full', next: { kind: 'go', to: 'n4' } },
  { id: 'n3', moduleId: 'short', next: { kind: 'go', to: 'n4' } },
  {
    id: 'n4',
    moduleId: 'lvl',
    next: {
      kind: 'level',
      branches: [{ ids: ['elementary'], to: 'n5' }],
      otherwise: FINISH,
    },
  },
  { id: 'n5', moduleId: 'elem', next: { kind: 'go', to: FINISH } },
];

const progress = (
  moduleId: string,
  extra: Partial<PlProgress> = {}
): PlProgress => ({
  moduleId,
  moduleVersion: 1,
  assignmentId: null,
  state: 'completed',
  parts: {},
  startedAt: 100,
  updatedAt: 200,
  completedAt: 200,
  ...extra,
});

describe('readPath', () => {
  it('reads a stored path and nothing else', () => {
    const data = {
      type: 'path',
      status: 'published',
      catalog: true,
      version: 3,
      nodes: [
        ...nodes,
        { id: 'n1', moduleId: 'dupe' },
        { moduleId: 'no-id' },
        'junk',
      ],
    };
    expect(isPathData(data)).toBe(true);
    const path = readPath(data);
    expect(path).toMatchObject({
      status: 'published',
      catalog: true,
      version: 3,
    });
    expect(path?.nodes).toEqual(nodes);
    expect(readPath({ status: 'published', parts: [] })).toBeNull();
    expect(readPath(undefined)).toBeNull();
    expect(
      readPath({ type: 'path', nodes: [{ id: 'a', next: { kind: 'score' } }] })
        ?.nodes[0].next
    ).toEqual({
      kind: 'score',
      partId: '',
      minPercent: 80,
      pass: '',
      otherwise: '',
    });
  });
});

describe('walkPath', () => {
  const me = { positionId: 'teacher', buildingLevels: ['high'] };
  const facts = (done: Record<string, PlProgress>) => (id: string) =>
    done[id] ? moduleFacts(done[id]) : undefined;

  it('routes by the scored Part and finishes at the end of the route', () => {
    const done = {
      pre: progress('pre', { parts: { q: { at: 1, score: 90 } } }),
      short: progress('short'),
      lvl: progress('lvl'),
    };
    expect(walkPath(nodes, facts(done), me)).toEqual({
      route: [
        { nodeId: 'n1', moduleId: 'pre', done: true },
        { nodeId: 'n3', moduleId: 'short', done: true },
        { nodeId: 'n4', moduleId: 'lvl', done: true },
      ],
      finished: true,
    });
    const elementary = { ...me, buildingLevels: ['elementary'] };
    expect(walkPath(nodes, facts(done), elementary).finished).toBe(false);
  });

  it('sends a missing score to Otherwise and stops at an open module', () => {
    const walk = walkPath(nodes, facts({ pre: progress('pre') }), me);
    expect(walk.route.map((r) => [r.moduleId, r.done])).toEqual([
      ['pre', true],
      ['full', false],
    ]);
    expect(walk.finished).toBe(false);
  });

  it('never finishes a looping or broken path', () => {
    const loop: PathNode[] = [
      { id: 'a', moduleId: 'x', next: { kind: 'go', to: 'b' } },
      { id: 'b', moduleId: 'y', next: { kind: 'go', to: 'a' } },
    ];
    const all = () => moduleFacts(progress('x'));
    expect(walkPath(loop, all, me).finished).toBe(false);
    const broken: PathNode[] = [
      { id: 'a', moduleId: 'x', next: { kind: 'go', to: 'gone' } },
    ];
    expect(walkPath(broken, all, me).finished).toBe(false);
    expect(walkPath([], all, me).finished).toBe(false);
  });
});

describe('pathProgress', () => {
  it('keeps the route as parts and starts at the earliest module', () => {
    const done = new Map<string, PlProgress | null>([
      ['pre', progress('pre', { startedAt: 50, completedAt: 60 })],
      ['short', progress('short', { startedAt: 70, completedAt: 80 })],
    ]);
    const walk = {
      route: [
        { nodeId: 'n1', moduleId: 'pre', done: true },
        { nodeId: 'n3', moduleId: 'short', done: true },
      ],
      finished: true,
    };
    const path = {
      status: 'published' as const,
      catalog: false,
      version: 2,
      nodes,
    };
    expect(pathProgress('p1', path, walk, done, 'as1', 999)).toEqual({
      moduleId: 'p1',
      moduleVersion: 2,
      assignmentId: 'as1',
      state: 'completed',
      parts: { pre: { at: 60 }, short: { at: 80 } },
      startedAt: 50,
      updatedAt: 999,
      completedAt: 999,
    });
  });
});

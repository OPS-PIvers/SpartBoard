import { describe, expect, it } from 'vitest';
import {
  newModule,
  type LearningModule,
} from '@/config/professionalLearningModules';
import {
  FINISH,
  isPathDoc,
  newPath,
  nextTarget,
  parsePath,
  pathDoc,
  pathProblems,
  retarget,
  mapRows,
  moduleFacts,
  pathNodeStates,
  pathState,
  routeHours,
  routeLines,
  walkPath,
  type LearningPath,
  type PathNode,
  type WalkModuleFacts,
} from '@/config/professionalLearningPaths';

const mod = (
  id: string,
  title: string,
  extra: Partial<LearningModule> = {}
): LearningModule => ({
  ...newModule(id, 'a@orono.k12.mn.us', 'A', 1),
  title,
  status: 'published',
  ...extra,
});

const pretest = mod('pre', 'Pretest', {
  parts: [
    {
      id: 'q',
      kind: 'quiz',
      title: 'Pretest quiz',
      itemId: 'q1',
      requirement: { kind: 'submit' },
    },
    {
      id: 'l',
      kind: 'link',
      title: 'Read',
      url: 'https://x.org',
      requirement: { kind: 'view' },
    },
  ],
});
const full = mod('full', 'Full course');
const short = mod('short', 'Short course');
const modules = new Map([pretest, full, short].map((m) => [m.id, m]));

/** Pretest, then a score route: 80% or more to the short course, otherwise the full one. */
const scoreNodes: PathNode[] = [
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
  { id: 'n2', moduleId: 'full', next: { kind: 'go', to: FINISH } },
  { id: 'n3', moduleId: 'short', next: { kind: 'go', to: FINISH } },
];

const path = (extra: Partial<LearningPath> = {}): LearningPath => ({
  ...newPath('p1', 'a@orono.k12.mn.us', 'A', 1),
  title: 'New teacher onboarding',
  nodes: scoreNodes,
  ...extra,
});

const me = { positionId: 'teacher', buildingLevels: ['elementary' as const] };

describe('parsePath', () => {
  it('round-trips through its stored doc', () => {
    const p = path({ hours: 2, catalog: true, status: 'published' });
    const doc = pathDoc(p);
    expect(doc.moduleIds).toEqual(['pre', 'full', 'short']);
    expect(doc).not.toHaveProperty('id');
    expect(isPathDoc(doc)).toBe(true);
    expect(parsePath('p1', doc)).toEqual(p);
  });

  it('drops duplicate nodes and resets unknown routes and levels', () => {
    const p = parsePath('p1', {
      type: 'path',
      title: 'T',
      nodes: [
        { id: 'a', moduleId: 'm1', next: { kind: 'teleport' } },
        { id: 'a', moduleId: 'm2' },
        {
          id: 'b',
          moduleId: 'm2',
          next: {
            kind: 'level',
            branches: [{ ids: ['elementary', 'secondary'], to: 'c' }],
            otherwise: '',
          },
        },
        {
          id: 'c',
          moduleId: 'm3',
          next: { kind: 'score', partId: 'q', minPercent: 400, pass: 'x' },
        },
      ],
      parts: [{ id: 'z', kind: 'quiz' }],
    });
    expect(p.nodes.map((n) => n.id)).toEqual(['a', 'b', 'c']);
    expect(p.nodes[0].next).toEqual({ kind: 'go', to: '' });
    expect(p.nodes[1].next).toEqual({
      kind: 'level',
      branches: [{ ids: ['elementary'], to: 'c' }],
      otherwise: '',
    });
    expect(p.nodes[2].next).toMatchObject({ minPercent: 100, otherwise: '' });
    expect(p).not.toHaveProperty('parts');
    expect(isPathDoc({ title: 'A module' })).toBe(false);
  });
});

describe('walkPath', () => {
  const facts =
    (done: Record<string, WalkModuleFacts>) =>
    (id: string): WalkModuleFacts | undefined =>
      done[id];

  it('opens the first module for someone who has started nothing', () => {
    expect(walkPath(scoreNodes, facts({}), me)).toEqual({
      route: [{ nodeId: 'n1', moduleId: 'pre', done: false }],
      finished: false,
    });
  });

  it('routes a high pretest score to the short course and finishes there', () => {
    const walk = walkPath(
      scoreNodes,
      facts({
        pre: { completed: true, scores: { q: 85 } },
        short: { completed: true, scores: {} },
      }),
      me
    );
    expect(walk.finished).toBe(true);
    expect(walk.route.map((r) => r.moduleId)).toEqual(['pre', 'short']);
  });

  it('sends a low or missing score to Otherwise, so finishing the short course alone does not count', () => {
    const low = walkPath(
      scoreNodes,
      facts({
        pre: { completed: true, scores: { q: 60 } },
        short: { completed: true, scores: {} },
      }),
      me
    );
    expect(low.finished).toBe(false);
    expect(low.route.at(-1)).toEqual({
      nodeId: 'n2',
      moduleId: 'full',
      done: false,
    });
    expect(
      nextTarget(scoreNodes[0].next, {}, me),
      'a score still being graded takes Otherwise'
    ).toBe('n2');
  });

  it('routes by position and building level', () => {
    const byPosition = {
      kind: 'position' as const,
      branches: [
        { ids: ['para'], to: 'p' },
        { ids: ['teacher'], to: 't' },
      ],
      otherwise: 'o',
    };
    expect(nextTarget(byPosition, {}, me)).toBe('t');
    expect(nextTarget(byPosition, {}, { ...me, positionId: '' })).toBe('o');
    const byLevel = {
      kind: 'level' as const,
      branches: [{ ids: ['high' as const], to: 'h' }],
      otherwise: 'o',
    };
    expect(nextTarget(byLevel, {}, me)).toBe('o');
    expect(
      nextTarget(byLevel, {}, { ...me, buildingLevels: ['middle', 'high'] })
    ).toBe('h');
  });

  it('stops on a loop or a missing node instead of running on', () => {
    const loop: PathNode[] = [
      { id: 'a', moduleId: 'm1', next: { kind: 'go', to: 'b' } },
      { id: 'b', moduleId: 'm2', next: { kind: 'go', to: 'a' } },
    ];
    const all = () => ({ completed: true, scores: {} });
    expect(walkPath(loop, all, me).finished).toBe(false);
    const broken: PathNode[] = [
      { id: 'a', moduleId: 'm1', next: { kind: 'go', to: 'gone' } },
    ];
    expect(walkPath(broken, all, me)).toEqual({
      route: [{ nodeId: 'a', moduleId: 'm1', done: true }],
      finished: false,
    });
    expect(walkPath([], all, me).finished).toBe(false);
  });
});

describe('pathProblems', () => {
  it('passes a well-formed published path', () => {
    expect(pathProblems(path({ status: 'published' }), modules)).toEqual([]);
  });

  it('names each problem by the module’s place in the path', () => {
    const p = path({
      title: '',
      status: 'published',
      nodes: [
        {
          id: 'n1',
          moduleId: 'pre',
          next: {
            kind: 'score',
            partId: 'l',
            minPercent: 80,
            pass: 'n2',
            otherwise: 'n2',
          },
        },
        {
          id: 'n2',
          moduleId: 'draft',
          next: {
            kind: 'position',
            branches: [{ ids: [], to: 'n1' }],
            otherwise: '',
          },
        },
        { id: 'n3', moduleId: 'pre', next: { kind: 'go', to: FINISH } },
        { id: 'n4', moduleId: 'gone', next: { kind: 'go', to: FINISH } },
      ],
    });
    const withDraft = new Map(modules).set(
      'draft',
      mod('draft', 'Draft one', { status: 'draft' })
    );
    expect(pathProblems(p, withDraft)).toEqual([
      'Add a title.',
      'Select a scored Part for module 1.',
      'Publish Draft one first.',
      'Module 2 must lead to a module after it.',
      'Select positions for each route from module 2.',
      'Module 3 is already in the path.',
      'No route leads to module 3.',
      'Module 4 is no longer available. Select another.',
      'No route leads to module 4.',
    ]);
    expect(pathProblems(path({ nodes: [] }), modules)).toEqual([
      'Add a module.',
    ]);
  });
});

describe('route helpers', () => {
  it('points routes at a removed module to Finish', () => {
    expect(retarget(scoreNodes[0].next, 'n3')).toEqual({
      ...scoreNodes[0].next,
      pass: FINISH,
    });
  });

  it('labels each route the way the map shows it', () => {
    expect(
      routeLines(scoreNodes[0], modules, () => '').map((l) => [
        l.label,
        l.full,
        l.to,
      ])
    ).toEqual([
      ['80% or more', '80% or more on Pretest quiz', 'n3'],
      ['Otherwise', 'Otherwise', 'n2'],
    ]);
  });

  it('puts each module one row below every module that leads to it', () => {
    const ids = (nodes: readonly PathNode[]) =>
      mapRows(nodes).map((r) => r.map((n) => n.id));
    expect(ids(scoreNodes)).toEqual([['n1'], ['n2', 'n3']]);
    const skip: PathNode[] = [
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
      { id: 'n2', moduleId: 'full', next: { kind: 'go', to: 'n3' } },
      { id: 'n3', moduleId: 'short', next: { kind: 'go', to: FINISH } },
      { id: 'n4', moduleId: 'x', next: { kind: 'go', to: FINISH } },
    ];
    expect(ids(skip)).toEqual([['n1'], ['n2'], ['n3'], ['n4']]);
    expect(ids([])).toEqual([]);
  });

  it('gives the fewest and most hours a route takes', () => {
    const hours: Record<string, number> = { pre: 0.5, full: 3, short: 1 };
    expect(routeHours(scoreNodes, (id) => hours[id] ?? 0)).toEqual({
      min: 1.5,
      max: 3.5,
    });
    expect(routeHours([], () => 1)).toEqual({ min: 0, max: 0 });
  });
});

describe('learner path helpers', () => {
  const nodes: PathNode[] = [
    { id: 'a', moduleId: 'm1', next: { kind: 'go', to: 'b' } },
    {
      id: 'b',
      moduleId: 'm2',
      next: {
        kind: 'score',
        partId: 'q',
        minPercent: 80,
        pass: 'd',
        otherwise: 'c',
      },
    },
    { id: 'c', moduleId: 'm3', next: { kind: 'go', to: 'd' } },
    { id: 'd', moduleId: 'm4', next: { kind: 'go', to: FINISH } },
  ];
  const path: LearningPath = { ...newPath('p1', 'a@x', 'A', 1), nodes };
  const done = (score?: number) => ({
    moduleId: '',
    state: 'completed' as const,
    parts: { q: score === undefined ? { at: 1 } : { at: 1, score } },
    startedAt: 1,
    completedAt: 1,
  });

  it('reads module progress for the walk', () => {
    expect(moduleFacts(done(90))).toEqual({
      completed: true,
      scores: { q: 90 },
    });
    expect(moduleFacts(undefined)).toEqual({ completed: false, scores: {} });
  });

  const me = { positionId: '', buildingLevels: [] };

  it('marks the route, what can still come and what was passed by', () => {
    const open = walkPath(
      nodes,
      (id) => moduleFacts(id === 'm1' ? done() : undefined),
      {
        positionId: '',
        buildingLevels: [],
      }
    );
    expect(Object.fromEntries(pathNodeStates(nodes, open, me))).toEqual({
      a: 'done',
      b: 'current',
      c: 'ahead',
      d: 'ahead',
    });
    const passed = walkPath(
      nodes,
      (id) => moduleFacts(id === 'm3' ? undefined : done(95)),
      { positionId: '', buildingLevels: [] }
    );
    expect(passed.finished).toBe(true);
    expect(pathNodeStates(nodes, passed, me).get('c')).toBe('off-route');
  });

  it('is completed only once the path has its own record', () => {
    const started = new Map([['m1', done()]]);
    expect(pathState(path, new Map(), null, 5)).toBe('not-started');
    expect(pathState(path, started, null, 5)).toBe('in-progress');
    expect(pathState(path, started, 4, 5)).toBe('overdue');
    expect(pathState(path, new Map([['p1', done()]]), 4, 5)).toBe('completed');
  });

  it('shows only the decided branch of a position route as ahead', () => {
    const branching: PathNode[] = [
      {
        id: 'a',
        moduleId: 'm1',
        next: {
          kind: 'position',
          branches: [{ ids: ['para'], to: 'b' }],
          otherwise: 'c',
        },
      },
      { id: 'b', moduleId: 'm2', next: { kind: 'go', to: FINISH } },
      { id: 'c', moduleId: 'm3', next: { kind: 'go', to: FINISH } },
    ];
    const walk = walkPath(branching, () => undefined, me);
    const para = { positionId: 'para', buildingLevels: [] };
    expect(Object.fromEntries(pathNodeStates(branching, walk, para))).toEqual({
      a: 'current',
      b: 'ahead',
      c: 'off-route',
    });
  });
});

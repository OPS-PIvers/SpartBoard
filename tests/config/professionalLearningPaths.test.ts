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
  changeKind,
  insertOnLine,
  lineTarget,
  orderNodes,
  droppedByRemoving,
  removeHealing,
  routeTargets,
  tidyPath,
  mapRows,
  moduleFacts,
  pathNodeStates,
  pathState,
  routeHours,
  routeLines,
  walkPath,
  moduleReachesLearner,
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
      'Select a scored part for module 1.',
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
  it('labels each route in plain words', () => {
    expect(
      routeLines(scoreNodes[0], modules, () => '').map((l) => [
        l.label,
        l.full,
        l.to,
        l.outlet,
      ])
    ).toEqual([
      [
        'Scored 80% or more',
        'Scored 80% or more on Pretest quiz',
        'n3',
        'pass',
      ],
      [
        'Scored under 80%',
        'Scored under 80% on Pretest quiz',
        'n2',
        'otherwise',
      ],
    ]);
    const level: PathNode = {
      id: 'x',
      moduleId: 'full',
      next: {
        kind: 'level',
        branches: [
          { ids: ['elementary'], to: 'a' },
          { ids: ['middle', 'high', 'other'], to: 'b' },
          { ids: [], to: 'c' },
        ],
        otherwise: FINISH,
      },
    };
    expect(routeLines(level, modules, () => '').map((l) => l.label)).toEqual([
      'Elementary staff',
      'Middle, High or Other staff',
      'Select building levels',
      'Everyone else',
    ]);
    const position: PathNode = {
      ...level,
      next: {
        kind: 'position',
        branches: [{ ids: ['t', 'p'], to: 'a' }],
        otherwise: FINISH,
      },
    };
    expect(
      routeLines(position, modules, (id) =>
        id === 't' ? 'Teacher' : 'Para'
      ).map((l) => l.label)
    ).toEqual(['Teacher or Para', 'Everyone else']);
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

const go = (id: string, to: string, moduleId = id): PathNode => ({
  id,
  moduleId,
  next: { kind: 'go', to },
});
const ids = (nodes: readonly PathNode[]) => nodes.map((n) => n.id);

describe('building a path on the map', () => {
  const line = [go('a', 'b'), go('b', 'c'), go('c', FINISH)];

  it('inserts a module on any line, Start and Finish included', () => {
    const mid = orderNodes(
      insertOnLine(line, { from: 'a', outlet: 'to' }, 'm', 'x')
    );
    expect(ids(mid)).toEqual(['a', 'x', 'b', 'c']);
    expect(lineTarget(mid, { from: 'a', outlet: 'to' })).toBe('x');
    expect(lineTarget(mid, { from: 'x', outlet: 'to' })).toBe('b');

    const first = insertOnLine(line, { from: null, outlet: 'to' }, 'm', 'x');
    expect(ids(first)).toEqual(['x', 'a', 'b', 'c']);
    expect(lineTarget(first, { from: null, outlet: 'to' })).toBe('x');
    expect(first[0].next).toEqual({ kind: 'go', to: 'a' });

    const last = insertOnLine(line, { from: 'c', outlet: 'to' }, 'm', 'x');
    expect(last.find((n) => n.id === 'x')?.next).toEqual({
      kind: 'go',
      to: FINISH,
    });

    expect(insertOnLine([], { from: null, outlet: 'to' }, 'm', 'x')).toEqual([
      go('x', FINISH, 'm'),
    ]);
  });

  it('inserts on one route of a split', () => {
    const nodes = insertOnLine(
      scoreNodes,
      { from: 'n1', outlet: 'otherwise' },
      'm',
      'x'
    );
    expect(lineTarget(nodes, { from: 'n1', outlet: 'otherwise' })).toBe('x');
    expect(lineTarget(nodes, { from: 'n1', outlet: 'pass' })).toBe('n3');
    expect(lineTarget(nodes, { from: 'x', outlet: 'to' })).toBe('n2');
  });

  it('heals the path around a removed module', () => {
    expect(removeHealing(line, 'b')).toEqual([go('a', 'c'), go('c', FINISH)]);
    expect(removeHealing(line, 'a')).toEqual([go('b', 'c'), go('c', FINISH)]);
    expect(removeHealing(line, 'c')).toEqual([go('a', 'b'), go('b', FINISH)]);
    expect(removeHealing([go('a', FINISH)], 'a')).toEqual([]);
  });

  it('keeps the selected route of a removed split and drops what only the others reached', () => {
    const split: PathNode[] = [
      {
        id: 'a',
        moduleId: 'pre',
        next: {
          kind: 'score',
          partId: 'q',
          minPercent: 80,
          pass: 'd',
          otherwise: 'b',
        },
      },
      go('b', 'c'),
      go('c', 'd'),
      go('d', FINISH),
    ];
    const kept = tidyPath(removeHealing(split, 'a', 'd'));
    expect(ids(kept.nodes)).toEqual(['d']);
    expect(ids(kept.dropped)).toEqual(['b', 'c']);
    const other = tidyPath(removeHealing(split, 'a', 'b'));
    expect(ids(other.nodes)).toEqual(['b', 'c', 'd']);
    expect(other.dropped).toEqual([]);
  });

  it('counts every module lost when the start keeps the Finish route', () => {
    const line: PathNode[] = [
      {
        id: 'a',
        moduleId: 'pre',
        next: {
          kind: 'score',
          partId: 'q',
          minPercent: 80,
          pass: FINISH,
          otherwise: 'b',
        },
      },
      go('b', 'c'),
      go('c', FINISH),
    ];
    expect(ids(droppedByRemoving(line, 'a', FINISH))).toEqual(['b', 'c']);
    expect(droppedByRemoving(line, 'a', 'b')).toEqual([]);
  });

  it('orders modules by their routes, the start first', () => {
    expect(
      ids(orderNodes([go('a', 'c'), go('c', FINISH), go('b', 'c')]))
    ).toEqual(['a', 'b', 'c']);
    expect(ids(orderNodes([go('a', 'c'), go('b', 'a'), go('c', 'b')]))).toEqual(
      ['a', 'c', 'b']
    );
    expect(ids(orderNodes(scoreNodes))).toEqual(['n1', 'n3', 'n2']);
    expect(orderNodes([])).toEqual([]);
  });

  it('changes a route kind with each new route joining where an old one led', () => {
    const toScore = changeKind({ kind: 'go', to: 'b' }, 'score', 'q');
    expect(toScore).toEqual({
      kind: 'score',
      partId: 'q',
      minPercent: 80,
      pass: 'b',
      otherwise: 'b',
    });
    expect(changeKind(toScore, 'position', '')).toEqual({
      kind: 'position',
      branches: [{ ids: [], to: 'b' }],
      otherwise: 'b',
    });
    expect(changeKind(scoreNodes[0].next, 'go', '')).toEqual({
      kind: 'go',
      to: 'n2',
    });
    expect(
      changeKind(
        {
          kind: 'position',
          branches: [{ ids: ['t'], to: 'x' }],
          otherwise: 'y',
        },
        'level',
        ''
      )
    ).toEqual({
      kind: 'level',
      branches: [{ ids: [], to: 'x' }],
      otherwise: 'y',
    });
  });

  it('offers only targets that lead on, never back', () => {
    const nodes = [go('a', 'b'), go('b', 'c'), go('c', FINISH)];
    expect(routeTargets(nodes, 'b')).toEqual([FINISH, 'c']);
    expect(routeTargets(nodes, 'a')).toEqual([FINISH, 'b', 'c']);
    expect(routeTargets(nodes, 'c')).toEqual([FINISH]);
  });
});

describe('moduleReachesLearner', () => {
  const node = (moduleId: string) =>
    ({ moduleId }) as LearningPath['nodes'][number];
  const m = { id: 'm1', catalog: false };
  it('reaches Catalog, assigned and Assign to staff modules', () => {
    expect(moduleReachesLearner({ ...m, catalog: true }, [], [])).toBe(true);
    expect(moduleReachesLearner(m, [{ moduleId: 'm1' }], [])).toBe(true);
    expect(
      moduleReachesLearner({ id: 'staff-quiz-s1', catalog: false }, [], [])
    ).toBe(true);
  });
  it('reaches a module through a Catalog or assigned path only', () => {
    const p = { id: 'p1', catalog: false, nodes: [node('m1')] };
    expect(moduleReachesLearner(m, [], [p])).toBe(false);
    expect(moduleReachesLearner(m, [{ moduleId: 'p1' }], [p])).toBe(true);
    expect(moduleReachesLearner(m, [], [{ ...p, catalog: true }])).toBe(true);
  });
  it('does not reach an unassigned module outside the Catalog', () => {
    expect(moduleReachesLearner(m, [{ moduleId: 'other' }], [])).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { partResults } from './plReports';

const part = { id: 'p1', title: 'Check', kind: 'quiz' };

describe('part results', () => {
  it('keeps only group numbers from the summary', () => {
    expect(
      partResults(part, {
        completed_responses: 6,
        average_percent: 81,
        score_bands: [{ percent: '80-100', students: 4 }],
        questions: [
          {
            number: 1,
            text: 'Which signs?',
            percent_correct: 50,
            choices: [{ choice: 'A', picked: 3, correct: true }],
          },
        ],
      })
    ).toEqual({
      partId: 'p1',
      title: 'Check',
      kind: 'quiz',
      hidden: false,
      finished: 6,
      average: 81,
      bands: [{ label: '80-100', count: 4 }],
      questions: [{ number: 1, text: 'Which signs?', percentCorrect: 50 }],
    });
  });

  it('shows nothing under the group minimum', () => {
    expect(
      partResults(part, {
        suppressed: true,
        completed_responses: 'fewer than 5',
      })
    ).toMatchObject({
      hidden: true,
      finished: 0,
      average: null,
      bands: [],
      questions: [],
    });
  });
});

type Docs = Record<string, Record<string, unknown>>;

function fakeDb(docs: Docs) {
  const under = (prefix: string) =>
    Object.entries(docs).filter(
      ([k]) =>
        k.startsWith(`${prefix}/`) && !k.slice(prefix.length + 1).includes('/')
    );
  const snapOf = ([path, data]: [string, Record<string, unknown>]) => {
    const segs = path.split('/');
    return {
      id: segs[segs.length - 1],
      data: () => data,
      get: (k: string) => data[k],
      ref: {
        parent: {
          parent:
            segs.length >= 4
              ? {
                  id: segs[segs.length - 3],
                  parent: { id: segs[segs.length - 4] },
                }
              : null,
        },
      },
    };
  };
  const db = {
    getAll: (...refs: { path: string }[]) =>
      Promise.resolve(
        refs.map((r) => ({
          exists: r.path in docs,
          data: () => docs[r.path],
        }))
      ),
    doc: (path: string) => ({
      path,
      get: () =>
        Promise.resolve({
          exists: path in docs,
          data: () => docs[path],
          get: () => undefined,
        }),
    }),
    collection: (path: string) => ({
      get: () => Promise.resolve({ docs: under(path).map(snapOf) }),
      where: (f: string, _op: string, v: unknown) => ({
        get: () =>
          Promise.resolve({
            docs: under(path)
              .filter(([, d]) => d[f] === v)
              .map(snapOf),
          }),
      }),
    }),
    collectionGroup: (name: string) => ({
      where: (f: string, _op: string, v: unknown) => ({
        get: () =>
          Promise.resolve({
            docs: Object.entries(docs)
              .filter(
                ([k, d]) => k.split('/').slice(-2)[0] === name && d[f] === v
              )
              .map(snapOf),
          }),
      }),
    }),
  };
  return db;
}

describe('buildModuleReport', () => {
  it('counts assigned people and others from progress under pl_progress only', async () => {
    const { buildModuleReport } = await import('./plReports');
    const docs: Docs = {
      'pl_assignments/a1': {
        moduleId: 'm1',
        positionIds: ['teacher'],
        buildingIds: [],
        emails: [],
      },
      'organizations/orono/members/a@x.org': {
        positionId: 'teacher',
        status: 'active',
      },
      'organizations/orono/members/b@x.org': { positionId: 'teacher' },
      'organizations/orono/members/gone@x.org': {
        positionId: 'teacher',
        status: 'deactivated',
      },
      'pl_progress/a@x.org/items/m1': {
        moduleId: 'm1',
        state: 'completed',
        parts: {},
      },
      'pl_progress/z@x.org/items/m1': {
        moduleId: 'm1',
        state: 'in-progress',
        parts: {},
      },
      'checklists/c1/items/m1': { moduleId: 'm1', state: 'completed' },
    };
    const db = fakeDb(docs);
    const report = await buildModuleReport(db as never, 'm1', {
      status: 'published',
      parts: [],
      version: 1,
    });
    expect(report).toEqual({
      assigned: { people: 2, finished: 1, inProgress: 0, notStarted: 1 },
      others: { finished: 0, inProgress: 1 },
      minGroup: 5,
      stuck: 0,
      parts: [],
    });
  });
});

describe('a Feedback form Part on the module report', () => {
  const moduleData = {
    status: 'published',
    version: 1,
    parts: [
      {
        id: 'fb',
        kind: 'feedback',
        title: 'Your feedback',
        statements: [
          { id: 's1', text: 'Useful' },
          { id: 's2', text: 'Well paced' },
        ],
        requirement: { kind: 'submit' },
      },
    ],
  };
  const reportFor = async (answers: Record<string, number>[]) => {
    const { buildModuleReport } = await import('./plReports');
    const docs: Docs = {};
    answers.forEach((ratings, i) => {
      docs[`pl_progress/p${i}@x.org/items/m1`] = {
        moduleId: 'm1',
        state: 'completed',
        parts: { fb: { at: 1, ratings } },
      };
    });
    docs['pl_progress/none@x.org/items/m1'] = {
      moduleId: 'm1',
      state: 'in-progress',
      parts: {},
    };
    return buildModuleReport(fakeDb(docs) as never, 'm1', moduleData);
  };

  it('shows one average per statement and nothing about a person', async () => {
    const report = await reportFor([
      { s1: 5, s2: 3 },
      { s1: 4, s2: 3 },
      { s1: 4, s2: 3 },
      { s1: 5, s2: 3 },
      { s1: 4, s2: 4 },
    ]);
    expect(report.parts).toEqual([
      {
        partId: 'fb',
        title: 'Your feedback',
        kind: 'feedback',
        hidden: false,
        finished: 5,
        average: null,
        bands: [],
        questions: [],
        statements: [
          { text: 'Useful', average: 4.4 },
          { text: 'Well paced', average: 3.2 },
        ],
      },
    ]);
    expect(JSON.stringify(report)).not.toContain('@x.org');
  });

  it('hides the averages until 5 people answer', async () => {
    const report = await reportFor(
      Array.from({ length: 4 }, () => ({ s1: 1, s2: 1 }))
    );
    expect(report.parts[0]).toMatchObject({
      hidden: true,
      finished: 0,
      statements: [],
    });
  });

  it('hides a newer statement that fewer than 5 people rated', async () => {
    const report = await reportFor([
      { s1: 5, s2: 1 },
      ...Array.from({ length: 4 }, () => ({ s1: 5 })),
    ]);
    expect(report.parts[0].statements).toEqual([
      { text: 'Useful', average: 5 },
      { text: 'Well paced', average: null },
    ]);
  });
});

describe('buildPathReport', () => {
  const AUTHOR = { email: 'a@x.org', role: 'author' as const };
  const completed = (moduleId: string, score?: number) => ({
    moduleId,
    state: 'completed',
    parts: score === undefined ? {} : { q: { at: 1, score } },
  });
  const levelPath = {
    type: 'path',
    status: 'published',
    ownerEmail: 'a@x.org',
    nodes: [
      {
        id: 'n1',
        moduleId: 'intro',
        next: {
          kind: 'level',
          branches: [{ ids: ['middle'], to: 'n2' }],
          otherwise: '',
        },
      },
      { id: 'n2', moduleId: 'middle', next: { kind: 'go', to: '' } },
    ],
  };
  const people = ['m', 'h1', 'h2', 'h3', 'h4'];

  it('routes each person by their building level and counts the lines', async () => {
    const { buildPathReport } = await import('./plReports');
    const docs: Docs = {
      'pl_modules/intro': { ownerEmail: 'a@x.org', parts: [] },
      'pl_modules/middle': { ownerEmail: 'a@x.org', parts: [] },
      'organizations/orono/buildings/oms': { type: 'middle' },
    };
    for (const p of people) {
      docs[`organizations/orono/members/${p}@x.org`] = {
        buildingIds: p === 'm' ? ['oms'] : [],
      };
      docs[`pl_progress/${p}@x.org/items/intro`] = completed('intro');
    }
    const report = await buildPathReport(
      fakeDb(docs) as never,
      'p1',
      levelPath,
      AUTHOR
    );
    expect(report.lines).toEqual({ '|to': 5, 'n1|0': 1, 'n1|otherwise': 4 });
    expect(report.nodes).toEqual({
      n1: { reached: 5, finished: 5 },
      n2: { reached: 1, finished: 0 },
    });
    expect(report.others).toEqual({ finished: 4, inProgress: 1 });
  });

  it('hides route splits below the group minimum', async () => {
    const { buildPathReport } = await import('./plReports');
    const docs: Docs = {
      'pl_modules/intro': { ownerEmail: 'a@x.org', parts: [] },
      'pl_modules/middle': { ownerEmail: 'a@x.org', parts: [] },
      'organizations/orono/members/m@x.org': { buildingIds: [] },
      'pl_progress/m@x.org/items/intro': completed('intro'),
    };
    const report = await buildPathReport(
      fakeDb(docs) as never,
      'p1',
      levelPath,
      AUTHOR
    );
    expect(report).toMatchObject({
      nodes: {},
      lines: {},
      routesHidden: true,
    });
  });

  it("tells an author nothing about a colleague on another owner's module", async () => {
    const { buildPathReport } = await import('./plReports');
    const docs: Docs = {
      'pl_modules/theirs': { ownerEmail: 'b@x.org', parts: [] },
      'pl_assignments/a1': {
        moduleId: 'p1',
        emails: ['victim@x.org'],
        positionIds: [],
        buildingIds: [],
      },
      'organizations/orono/members/victim@x.org': { buildingIds: [] },
    };
    for (const p of ['victim', ...people]) {
      docs[`pl_progress/${p}@x.org/items/theirs`] = completed('theirs', 92);
    }
    const report = await buildPathReport(
      fakeDb(docs) as never,
      'p1',
      {
        type: 'path',
        status: 'draft',
        ownerEmail: 'a@x.org',
        nodes: [
          {
            id: 'n1',
            moduleId: 'theirs',
            next: {
              kind: 'score',
              partId: 'q',
              minPercent: 90,
              pass: '',
              otherwise: '',
            },
          },
        ],
      },
      AUTHOR
    );
    expect(report.assigned).toEqual({
      people: 1,
      finished: 0,
      inProgress: 0,
      notStarted: 1,
    });
    expect(report.others).toEqual({ finished: 0, inProgress: 0 });
    expect(report.nodes).toEqual({});
    expect(report.lines).toEqual({});
  });
});

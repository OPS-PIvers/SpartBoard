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

/** A Firestore stand-in over a path-to-data map. */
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
    doc: (path: string) => ({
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

describe('buildPathReport', () => {
  it('routes each person by their building level and counts the lines', async () => {
    const { buildPathReport } = await import('./plReports');
    const docs: Docs = {
      'organizations/orono/buildings/oms': { type: 'middle' },
      'organizations/orono/members/m@x.org': { buildingIds: ['oms'] },
      'organizations/orono/members/h@x.org': { buildingIds: [] },
      'pl_progress/m@x.org/items/intro': {
        moduleId: 'intro',
        state: 'completed',
        parts: {},
      },
      'pl_progress/h@x.org/items/intro': {
        moduleId: 'intro',
        state: 'completed',
        parts: {},
      },
    };
    const report = await buildPathReport(fakeDb(docs) as never, 'p1', {
      type: 'path',
      status: 'published',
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
    });
    expect(report.lines).toEqual({ '|to': 2, 'n1|0': 1, 'n1|otherwise': 1 });
    expect(report.nodes).toEqual({
      n1: { reached: 2, finished: 2 },
      n2: { reached: 1, finished: 0 },
    });
    expect(report.others).toEqual({ finished: 1, inProgress: 1 });
  });
});

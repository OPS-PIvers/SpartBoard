import { describe, it, expect } from 'vitest';
import {
  boardWalkIndex,
  collectShareRosterIds,
  effectiveActiveRosterId,
  flattenSharedCollection,
  landingBoardId,
  shareRosterEntries,
  singleBoardTree,
} from '@/utils/subShareSnapshot';
import type { ClassRoster, Collection, Dashboard } from '@/types';

const coll = (
  id: string,
  parentCollectionId: string | null,
  order = 0,
  name = id
): Collection => ({
  id,
  name,
  parentCollectionId,
  order,
  createdAt: 0,
});

const board = (
  id: string,
  collectionId: string | null,
  order = 0
): Dashboard => ({
  id,
  name: `Board ${id}`,
  background: 'bg-slate-800',
  widgets: [],
  createdAt: 0,
  order,
  collectionId,
});

describe('flattenSharedCollection', () => {
  // Monday (2 boards) and Tuesday (1) under a Week root that has one of its own.
  const week = coll('week', null, 0, 'Week');
  const monday = coll('mon', 'week', 0, 'Monday');
  const tuesday = coll('tue', 'week', 1, 'Tuesday');
  const collections = [week, monday, tuesday];
  const boards = [
    board('intro', 'week', 0),
    board('m2', 'mon', 1),
    board('m1', 'mon', 0),
    board('t1', 'tue', 0),
    board('elsewhere', 'other', 0),
  ];

  it('walks the root first, then each sub-collection in order', () => {
    const tree = flattenSharedCollection(week, collections, boards);
    expect(tree.boards.map((b) => b.id)).toEqual(['intro', 'm1', 'm2', 't1']);
    expect(tree.boards.map((b) => b.order)).toEqual([0, 1, 2, 3]);
    expect(tree.orderedBoards.map((b) => b.id)).toEqual(
      tree.boards.map((b) => b.id)
    );
  });

  it('names one section per collection, root first', () => {
    const tree = flattenSharedCollection(week, collections, boards);
    expect(tree.sections.map((s) => s.name)).toEqual([
      'Week',
      'Monday',
      'Tuesday',
    ]);
    expect(tree.boards.find((b) => b.id === 't1')?.sectionId).toBe('tue');
  });

  it('records each sub-collection under its parent, root without one', () => {
    const tree = flattenSharedCollection(week, collections, boards);
    expect(tree.sections.map((s) => s.parentId)).toEqual([
      undefined,
      'week',
      'week',
    ]);
  });

  it('carries the board names the sub will see', () => {
    const tree = flattenSharedCollection(week, collections, boards);
    expect(tree.boards.find((b) => b.id === 'm1')?.name).toBe('Board m1');
  });

  it('leaves out boards in other collections', () => {
    const tree = flattenSharedCollection(week, collections, boards);
    expect(tree.boards.some((b) => b.id === 'elsewhere')).toBe(false);
  });

  it('keeps a section with no boards, so the sub sees the empty day', () => {
    const tree = flattenSharedCollection(week, collections, [
      board('intro', 'week', 0),
    ]);
    expect(tree.sections).toHaveLength(3);
    expect(tree.boards).toHaveLength(1);
  });

  it('terminates on a parent cycle instead of hanging the share', () => {
    const a = coll('a', 'b');
    const b = coll('b', 'a');
    const tree = flattenSharedCollection(a, [a, b], [board('x', 'b', 0)]);
    expect(tree.sections.map((s) => s.id)).toEqual(['a', 'b']);
    expect(tree.boards.map((b2) => b2.id)).toEqual(['x']);
  });
});

describe('singleBoardTree', () => {
  it('is a one-section, one-board share', () => {
    const tree = singleBoardTree(board('solo', null));
    expect(tree.sections).toEqual([{ id: 'solo', name: 'Board solo' }]);
    expect(tree.boards).toEqual([
      { id: 'solo', name: 'Board solo', sectionId: 'solo', order: 0 },
    ]);
    expect(tree.orderedBoards).toHaveLength(1);
  });
});

describe('effectiveActiveRosterId', () => {
  const list = [{ id: 'r1' }, { id: 'r2' }];

  it('keeps an active roster that still exists', () => {
    expect(effectiveActiveRosterId(list, 'r2')).toBe('r2');
  });

  it('falls back to the first roster when none was ever picked', () => {
    expect(effectiveActiveRosterId(list, null)).toBe('r1');
  });

  it('falls back to the first roster when the active one is gone', () => {
    expect(effectiveActiveRosterId(list, 'deleted')).toBe('r1');
  });

  it('is null with no rosters', () => {
    expect(effectiveActiveRosterId([], null)).toBeNull();
  });
});

describe('collectShareRosterIds', () => {
  const withConfig = (config: Record<string, unknown>): Dashboard =>
    ({
      ...board('b', null),
      widgets: [{ id: 'w1', type: 'quiz', position: { x: 0, y: 0 }, config }],
    }) as unknown as Dashboard;

  it('always includes the active roster', () => {
    expect(collectShareRosterIds([withConfig({})], 'active-1')).toEqual([
      'active-1',
    ]);
  });

  it("includes a Group Maker's own class", () => {
    const groupMaker = {
      ...board('b', null),
      widgets: [
        {
          id: 'w2',
          type: 'random',
          position: { x: 0, y: 0 },
          config: { rosterId: 'r9' },
        },
      ],
    } as unknown as Dashboard;
    expect([...collectShareRosterIds([groupMaker], 'active-1')].sort()).toEqual(
      ['active-1', 'r9']
    );
  });

  it("includes every widget's own class and the board default with the flag", () => {
    const shared = {
      ...board('b', null),
      defaultRosterId: 'r-default',
      widgets: [
        {
          id: 'w3',
          type: 'stations',
          position: { x: 0, y: 0 },
          config: { rosterId: 'r-stations' },
        },
        {
          id: 'w4',
          type: 'seating-chart',
          position: { x: 0, y: 0 },
          config: { rosterId: 'r-seats' },
        },
      ],
    } as unknown as Dashboard;
    expect([...collectShareRosterIds([shared], null, true)].sort()).toEqual([
      'r-default',
      'r-seats',
      'r-stations',
    ]);
    expect(collectShareRosterIds([shared], null)).toEqual([]);
  });

  it('includes the star for an unstamped class widget on a board with no default class', () => {
    const unstamped = {
      ...board('b', null),
      widgets: [
        {
          id: 'w5',
          type: 'lunchCount',
          position: { x: 0, y: 0 },
          config: {},
        },
        {
          id: 'w6',
          type: 'checklist',
          position: { x: 0, y: 0 },
          config: { mode: 'manual' },
        },
      ],
    } as unknown as Dashboard;
    const fallback = {
      rosters: [{ id: 'r1' }, { id: 'r-star' }],
      starId: 'r-star',
    };
    expect(collectShareRosterIds([unstamped], null, true, fallback)).toEqual([
      'r-star',
    ]);
    expect(
      collectShareRosterIds(
        [{ ...unstamped, defaultRosterId: 'r1' }],
        null,
        true,
        fallback
      )
    ).toEqual(['r1']);
    const typedList = { ...unstamped, widgets: [unstamped.widgets[1]] };
    expect(collectShareRosterIds([typedList], null, true, fallback)).toEqual(
      []
    );
  });

  it('collects rosters remembered by the quiz and activity pickers', () => {
    const ids = collectShareRosterIds(
      [
        withConfig({
          lastRosterIdsByQuizId: { q1: ['r1', 'r2'], q2: ['r2'] },
          lastRosterIdsBySetId: { s1: ['r3'] },
          unrelated: { x: ['not-a-roster'] },
        }),
      ],
      'active-1'
    );
    expect([...ids].sort()).toEqual(['active-1', 'r1', 'r2', 'r3']);
  });

  it('holds up with no active roster and junk in the config', () => {
    expect(
      collectShareRosterIds(
        [
          withConfig({
            lastRosterIdsByQuizId: null,
            lastRosterIdsBySetId: { s1: 'not-a-list', s2: ['', 'r9'] },
          }),
        ],
        null
      )
    ).toEqual(['r9']);
  });
});

describe('boardWalkIndex / landingBoardId', () => {
  const entries = [
    { id: 'a', name: 'A', sectionId: 's', order: 0 },
    { id: 'b', name: 'B', sectionId: 's', order: 1 },
  ];

  it('finds a board position and reports -1 for one not in the share', () => {
    expect(boardWalkIndex(entries, 'b')).toBe(1);
    expect(boardWalkIndex(entries, 'nope')).toBe(-1);
    expect(boardWalkIndex(undefined, 'a')).toBe(-1);
  });

  it('lands on the collection default when it is in the share', () => {
    expect(landingBoardId(entries, ['a', 'b'], 'b')).toBe('b');
  });

  it('falls back to the first board when the default is gone', () => {
    expect(landingBoardId(entries, ['a', 'b'], 'deleted')).toBe('a');
  });

  it('reads a pre-v2 share from boardIds alone', () => {
    expect(landingBoardId(undefined, ['x', 'y'])).toBe('x');
    expect(landingBoardId(undefined, ['x', 'y'], 'y')).toBe('y');
  });
});

describe('shareRosterEntries', () => {
  const roster = (
    id: string,
    groups: ClassRoster['groups'] = [],
    driveFileId: string | undefined = `file-${id}`
  ): ClassRoster => ({
    id,
    name: `Class ${id}`,
    driveFileId,
    studentCount: 0,
    createdAt: 0,
    students: [],
    groups,
  });
  const pullOut = (enabled: boolean, days: number[]) => ({
    id: 'g',
    name: '',
    studentIds: [],
    reminder: {
      enabled,
      days,
      alerts: [{ time: '10:15', leadMinutes: 0 }],
      repeat: 'weekly' as const,
      startDate: '2026-09-28',
      sound: 'off' as const,
      snoozeMinutes: 3,
      showName: false,
      showTime: false,
      showMessage: false,
      message: '',
      emailAlert: false,
      emailMessage: '',
    },
  });
  const rosters = [
    roster('read'),
    roster('reminders', [pullOut(true, [1])]),
    roster('off', [pullOut(false, [1])]),
    roster('nodays', [pullOut(true, [])]),
    roster('nofile', [pullOut(true, [1])], ''),
  ];

  it('shares only the rosters the boards read without the flag', () => {
    expect(shareRosterEntries(rosters, ['read'], false)).toEqual([
      { id: 'read', name: 'Class read', driveFileId: 'file-read' },
    ]);
  });

  it('adds classes with a scheduled reminder that have a Drive file', () => {
    expect(
      shareRosterEntries(rosters, ['read'], true).map((r) => r.id)
    ).toEqual(['read', 'reminders']);
  });
});

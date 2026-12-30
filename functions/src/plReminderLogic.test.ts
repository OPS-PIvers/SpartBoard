import { describe, expect, it } from 'vitest';
import {
  DAY_MS,
  assignedMail,
  cycleDue,
  dayKey,
  digestMail,
  dueSoon,
  dueSoonMail,
  openWork,
  remindMail,
  type PlAssignmentRow,
} from './plReminderLogic';
import type { PlProgress } from './plProgressLogic';

const NOW = Date.UTC(2026, 9, 5, 15);
const row = (
  id: string,
  moduleId: string,
  patch: Partial<PlAssignmentRow['a']> = {},
  dueAt: number | null = null
): PlAssignmentRow => ({
  id,
  a: { moduleId, positionIds: [], buildingIds: [], emails: [], ...patch },
  dueAt,
  createdAt: NOW - 10 * DAY_MS,
});
const done = (completedAt: number): PlProgress => ({
  moduleId: 'm',
  moduleVersion: 1,
  assignmentId: null,
  state: 'completed',
  parts: {},
  startedAt: completedAt,
  updatedAt: completedAt,
  completedAt,
});
const staff = {
  members: [
    { email: 'pat@x.org', positionId: 'teacher', buildingIds: ['hs'] },
    { email: 'lee@x.org', positionId: 'para', buildingIds: ['hs'] },
  ],
  left: new Set(['gone@x.org']),
};

describe('openWork', () => {
  it('never reminds a learner whose module only waits for its minimum time', () => {
    const held: PlProgress = {
      ...done(NOW),
      state: 'in-progress',
      parts: { read: { at: NOW - DAY_MS } },
      completesAt: NOW + 3600_000,
      completedAt: null,
    };
    const open = openWork({
      assignments: [row('a1', 'm1', { emails: ['pat@x.org', 'lee@x.org'] })],
      titles: new Map([['m1', 'Privacy']]),
      staff,
      progress: new Map([['m1', new Map([['pat@x.org', held]])]]),
      now: NOW,
    });
    expect(open.has('pat@x.org')).toBe(false);
    expect(open.get('lee@x.org')?.[0].id).toBe('m1');
  });

  it('lists each person’s unfinished published items, soonest due first', () => {
    const open = openWork({
      assignments: [
        row('a1', 'm1', { positionIds: ['teacher'] }, NOW + 9 * DAY_MS),
        row('a2', 'm2', { emails: ['pat@x.org', 'gone@x.org'] }, NOW + DAY_MS),
        row('a3', 'm1', { emails: ['pat@x.org'] }, NOW + 2 * DAY_MS),
        row('a4', 'draft', { emails: ['pat@x.org'] }),
        row('a5', 'm3', { buildingIds: ['hs'] }),
      ],
      titles: new Map([
        ['m1', 'Privacy'],
        ['m2', 'Safety'],
        ['m3', 'Ethics'],
      ]),
      staff,
      progress: new Map([['m3', new Map([['lee@x.org', done(NOW - DAY_MS)]])]]),
      now: NOW,
    });
    expect(open.get('pat@x.org')?.map((i) => [i.id, i.assignmentId])).toEqual([
      ['m2', 'a2'],
      ['m1', 'a3'],
      ['m3', 'a5'],
    ]);
    expect(open.get('lee@x.org')).toBeUndefined();
    expect(open.has('gone@x.org')).toBe(false);
  });

  it('counts a lapsed repeat as open again', () => {
    const lapsed = openWork({
      assignments: [
        row('a1', 'm1', {
          emails: ['pat@x.org'],
          repeat: { kind: 'after', months: 12 },
        }),
      ],
      titles: new Map([['m1', 'Privacy']]),
      staff,
      progress: new Map([
        ['m1', new Map([['pat@x.org', done(NOW - 400 * DAY_MS)]])],
      ]),
      now: NOW,
    });
    expect(lapsed.get('pat@x.org')?.[0].id).toBe('m1');
  });

  it('dates a reopened repeat from when it reopened', () => {
    const repeat = { kind: 'after' as const, months: 12 };
    const reopenedAt = Date.UTC(2026, 9, 3, 15);
    const finished = done(Date.UTC(2025, 9, 3, 15));
    const assigned: PlAssignmentRow = {
      id: 'a1',
      a: {
        moduleId: 'm1',
        positionIds: [],
        buildingIds: [],
        emails: ['pat@x.org', 'lee@x.org'],
        repeat,
      },
      dueAt: Date.UTC(2025, 8, 10, 15),
      createdAt: Date.UTC(2025, 8, 5, 15),
    };
    const open = openWork({
      assignments: [assigned],
      titles: new Map([['m1', 'Privacy']]),
      staff,
      progress: new Map([
        [
          'm1',
          new Map<string, PlProgress>([
            ['pat@x.org', finished],
            [
              'lee@x.org',
              {
                ...finished,
                state: 'in-progress',
                completedAt: null,
                cycleFrom: finished.completedAt ?? 0,
              },
            ],
          ]),
        ],
      ]),
      now: NOW,
    });
    for (const email of ['pat@x.org', 'lee@x.org']) {
      expect(open.get(email)?.[0]).toMatchObject({
        dueAt: reopenedAt + 5 * DAY_MS,
        openedAt: reopenedAt,
      });
    }
    expect(cycleDue(assigned, null, NOW)).toEqual({
      dueAt: assigned.dueAt,
      openedAt: assigned.createdAt,
    });
  });

  it('dates a repeat assigned after an old finish from its own first round', () => {
    const fresh: PlAssignmentRow = {
      id: 'a1',
      a: {
        moduleId: 'm1',
        positionIds: [],
        buildingIds: [],
        emails: ['pat@x.org'],
        repeat: { kind: 'yearly', month: 8, day: 15 },
      },
      dueAt: NOW + 20 * DAY_MS,
      createdAt: NOW - DAY_MS,
    };
    const open = openWork({
      assignments: [fresh],
      titles: new Map([['m1', 'Privacy']]),
      staff,
      progress: new Map([
        ['m1', new Map([['pat@x.org', done(NOW - 730 * DAY_MS)]])],
      ]),
      now: NOW,
    });
    expect(open.get('pat@x.org')?.[0]).toMatchObject({
      dueAt: fresh.dueAt,
      openedAt: fresh.createdAt,
    });
  });

  it('lets a finished one-time assignment give way to a reopened repeat', () => {
    const finished = done(NOW - 380 * DAY_MS);
    const open = openWork({
      assignments: [
        {
          ...row('once', 'm1', { emails: ['pat@x.org'] }, NOW - 420 * DAY_MS),
          createdAt: NOW - 440 * DAY_MS,
        },
        {
          ...row(
            'yearly',
            'm1',
            { emails: ['pat@x.org'], repeat: { kind: 'after', months: 12 } },
            NOW - 410 * DAY_MS
          ),
          createdAt: NOW - 430 * DAY_MS,
        },
      ],
      titles: new Map([['m1', 'Privacy']]),
      staff,
      progress: new Map([['m1', new Map([['pat@x.org', finished]])]]),
      now: NOW,
    });
    const item = open.get('pat@x.org')?.[0];
    expect(item?.assignmentId).toBe('yearly');
    expect(item?.dueAt).toBeGreaterThan(NOW);
  });
});

describe('repeat rounds', () => {
  const MAY_20 = Date.UTC(2026, 4, 20, 12);
  const DEC_22 = Date.UTC(2026, 11, 22, 15);
  const OLD_DUE = Date.UTC(2026, 3, 15, 12);
  const emails = ['pat@x.org'];
  const assigned = (
    id: string,
    createdAt: number,
    dueAt: number,
    repeat?: PlAssignmentRow['a']['repeat']
  ): PlAssignmentRow => ({
    ...row(id, 'm', { emails, ...(repeat ? { repeat } : {}) }, dueAt),
    createdAt,
  });
  const sevenMonths = assigned('seven', Date.UTC(2026, 3, 1), OLD_DUE, {
    kind: 'after',
    months: 7,
  });
  const inProgress: PlProgress = {
    ...done(MAY_20),
    state: 'in-progress',
    completedAt: null,
    cycleFrom: MAY_20,
    startedAt: Date.UTC(2026, 11, 20, 13),
  };
  const itemFor = (
    assignments: PlAssignmentRow[],
    progress: PlProgress,
    now = DEC_22
  ) =>
    openWork({
      assignments,
      titles: new Map([['m', 'Privacy']]),
      staff,
      progress: new Map([['m', new Map([['pat@x.org', progress]])]]),
      now,
    }).get('pat@x.org')?.[0];
  const reopenedDue =
    Date.UTC(2026, 11, 20, 12) + (OLD_DUE - sevenMonths.createdAt);

  it('ignores a repeat that hasn’t reopened beside one that has', () => {
    const yearly = assigned('yearly', Date.UTC(2026, 3, 1), OLD_DUE, {
      kind: 'yearly',
      month: 5,
      day: 1,
    });
    for (const progress of [done(MAY_20), inProgress]) {
      expect(itemFor([yearly, sevenMonths], progress)).toMatchObject({
        assignmentId: 'seven',
        dueAt: reopenedDue,
      });
    }
  });

  it('counts a one-time assignment made during a repeat round', () => {
    const due = DEC_22 + 2 * DAY_MS;
    const once = assigned('once', Date.UTC(2026, 11, 21), due);
    for (const progress of [done(MAY_20), inProgress]) {
      expect(itemFor([sevenMonths, once], progress)).toMatchObject({
        assignmentId: 'once',
        dueAt: due,
        openedAt: once.createdAt,
      });
    }
  });

  it('skips a one-time assignment made while the module was still finished', () => {
    const early = assigned('early', Date.UTC(2026, 5, 1), Date.UTC(2026, 6, 1));
    expect(itemFor([sevenMonths, early], inProgress)).toMatchObject({
      assignmentId: 'seven',
      dueAt: reopenedDue,
    });
  });

  it('counts a new repeat made during a round', () => {
    const due = DEC_22 + 5 * DAY_MS;
    const fresh = assigned('fresh', Date.UTC(2026, 11, 21), due, {
      kind: 'yearly',
      month: 5,
      day: 1,
    });
    expect(itemFor([fresh], inProgress)).toMatchObject({ dueAt: due });
  });

  it('keeps an early one-time satisfied once the repeat is removed or lengthened', () => {
    const early = assigned('early', Date.UTC(2026, 5, 1), Date.UTC(2026, 6, 1));
    const removed = assigned('seven', Date.UTC(2026, 3, 1), OLD_DUE);
    const lengthened = assigned('seven', Date.UTC(2026, 3, 1), OLD_DUE, {
      kind: 'after',
      months: 12,
    });
    for (const changed of [removed, lengthened]) {
      expect(itemFor([changed, early], inProgress)).toMatchObject({
        dueAt: null,
      });
    }
  });

  it('keeps a mid-round one-time when only a later repeat is left', () => {
    const due = Date.UTC(2027, 5, 1);
    const once = assigned('once', Date.UTC(2026, 11, 22), due);
    const yearly = assigned('yearly', Date.UTC(2026, 3, 1), OLD_DUE, {
      kind: 'yearly',
      month: 5,
      day: 1,
    });
    const items = itemFor(
      [{ ...yearly, dueAt: null }, once],
      inProgress,
      Date.UTC(2027, 4, 2)
    );
    expect(items).toMatchObject({ assignmentId: 'once', dueAt: due });
  });

  it('gives no due date once a repeat is removed mid-round', () => {
    const removed = assigned('seven', Date.UTC(2026, 3, 1), OLD_DUE);
    expect(itemFor([removed], inProgress)).toMatchObject({ dueAt: null });
  });
});

describe('dueSoon', () => {
  it('fires within three days of the due date, for work assigned before then', () => {
    const early = NOW - 10 * DAY_MS;
    expect(dueSoon({ dueAt: NOW + 2 * DAY_MS }, early, NOW)).toBe(true);
    expect(dueSoon({ dueAt: NOW + 4 * DAY_MS }, early, NOW)).toBe(false);
    expect(dueSoon({ dueAt: NOW - DAY_MS }, early, NOW)).toBe(false);
    expect(dueSoon({ dueAt: null }, early, NOW)).toBe(false);
    expect(dueSoon({ dueAt: NOW + 2 * DAY_MS }, NOW, NOW)).toBe(false);
  });
});

describe('emails', () => {
  const origin = 'https://spartboard.web.app';

  it('link to Professional Learning and escape titles', () => {
    const m = assignedMail('<b>Privacy</b>', NOW, origin);
    expect(m.subject).toBe('New required learning: <b>Privacy</b>');
    expect(m.html).toContain('&lt;b&gt;Privacy&lt;/b&gt; was assigned to you.');
    expect(m.html).toContain('href="https://spartboard.web.app/learning"');
    expect(m.text).toContain('It is due ');
    expect(assignedMail('', null, origin).text).not.toContain('due');
  });

  it('say when work is due, overdue or sent by an author', () => {
    expect(dueSoonMail('Safety', NOW, origin).subject).toMatch(
      /^Safety is due /
    );
    const digest = digestMail(
      [
        {
          id: 'a',
          title: 'Safety',
          dueAt: NOW - DAY_MS,
          openedAt: 0,
          assignmentId: 'x',
        },
        {
          id: 'b',
          title: 'Ethics',
          dueAt: null,
          openedAt: 0,
          assignmentId: 'y',
        },
      ],
      NOW,
      origin
    );
    expect(digest.subject).toBe('You have 2 required items to finish');
    expect(digest.text).toContain('Safety: overdue since ');
    expect(digest.text).toContain('\nEthics\n');
    expect(remindMail('Safety', null, 'Pat Lee', origin).text).toContain(
      'Pat Lee sent a reminder to finish Safety.'
    );
  });

  it('bounds the sender name in a reminder', () => {
    const text = remindMail(
      'Safety',
      null,
      `Pat\nLee ${'x'.repeat(500)}`,
      'https://spartboard.web.app'
    ).text;
    expect(text).toContain('Pat Lee x');
    expect(text).not.toContain('x'.repeat(100));
  });

  it('keys days in Minnesota time', () => {
    expect(dayKey(Date.UTC(2026, 9, 6, 3))).toBe('2026-10-05');
  });
});

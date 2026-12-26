import { describe, expect, it } from 'vitest';
import {
  eventCodeUrl,
  learningItemUrl,
  learningReturnHref,
} from '@/config/professionalLearning';
import * as server from '@/functions/src/plProgressLogic';
import * as reminders from '@/functions/src/plReminderLogic';
import {
  assignmentCycle,
  assignmentReaches,
  attemptStatus,
  durationText,
  learnerCycle,
  parseRepeat,
  renewsAt,
  repeatText,
  catalogFits,
  dueAtFromDate,
  filterCatalog,
  NEEDED_TOPICS,
  learnerState,
  parseAssignment,
  parseProgress,
  partStates,
  parsePartSessions,
  partNeedsWork,
  partSessionUrl,
  partsNeedingSessions,
  sessionVariant,
  EMPTY_FILTERS,
  FRESH_PART_KINDS,
  repeatCycleOpen,
  type LearnerFacts,
} from '@/config/professionalLearningDelivery';
import {
  newModule,
  type LearningModule,
  type ModulePart,
} from '@/config/professionalLearningModules';

const me: LearnerFacts = {
  email: 'pat@orono.k12.mn.us',
  positionId: 'para',
  buildingIds: ['hs'],
  buildingLevels: ['high'],
};

const assignment = (patch: object) =>
  parseAssignment('a', { moduleId: 'm', ...patch });

describe('assignmentReaches', () => {
  it('matches a named person, ignoring case', () => {
    const a = assignment({ emails: ['Pat@Orono.k12.mn.us'] });
    expect(a && assignmentReaches(a, me)).toBe(true);
  });

  it('needs both position and building when both are set', () => {
    const both = assignment({ positionIds: ['para'], buildingIds: ['ms'] });
    const posOnly = assignment({ positionIds: ['para'] });
    const bldOnly = assignment({ buildingIds: ['hs'] });
    expect(both && assignmentReaches(both, me)).toBe(false);
    expect(posOnly && assignmentReaches(posOnly, me)).toBe(true);
    expect(bldOnly && assignmentReaches(bldOnly, me)).toBe(true);
  });

  it('reaches nobody when it names nobody', () => {
    const a = assignment({});
    expect(a && assignmentReaches(a, me)).toBe(false);
  });

  it('drops a record without a module', () => {
    expect(parseAssignment('a', { emails: [] })).toBeNull();
  });
});

describe('catalogFits', () => {
  it('treats empty audience fields as everyone', () => {
    const m = newModule('m', 'a@x.org', 'A', 1);
    expect(catalogFits(m, me)).toBe(true);
    expect(catalogFits({ ...m, positionIds: ['teacher'] }, me)).toBe(false);
    expect(catalogFits({ ...m, buildingLevels: ['high'] }, me)).toBe(true);
    expect(catalogFits({ ...m, buildingLevels: ['elementary'] }, me)).toBe(
      false
    );
  });
});

describe('learnerState', () => {
  const started = parseProgress('m', { parts: { p1: { at: 1 } } });
  it('reads not started, in progress, overdue and completed', () => {
    expect(learnerState(undefined, null, 10)).toBe('not-started');
    expect(learnerState(started, null, 10)).toBe('in-progress');
    expect(learnerState(started, 5, 10)).toBe('overdue');
    expect(
      learnerState(parseProgress('m', { state: 'completed' }), 5, 10)
    ).toBe('completed');
  });
});

describe('partStates', () => {
  const part = (id: string, gated: boolean): ModulePart => ({
    id,
    kind: 'link',
    title: id,
    requirement: gated ? { kind: 'view' } : { kind: 'none' },
  });

  it('locks Parts after an unmet requirement', () => {
    const parts = [part('a', false), part('b', true), part('c', false)];
    expect(partStates(parts, undefined)).toEqual(['open', 'open', 'locked']);
    const progress = parseProgress('m', { parts: { b: { at: 1 } } });
    expect(partStates(parts, progress)).toEqual(['open', 'done', 'open']);
  });
});

describe('dueAtFromDate', () => {
  it('reads the end of the picked day and refuses other text', () => {
    const due = dueAtFromDate('2026-12-20');
    expect(due && new Date(due).getDate()).toBe(20);
    expect(due && new Date(due).getHours()).toBe(23);
    expect(dueAtFromDate('')).toBeNull();
  });
});

describe('filterCatalog', () => {
  const base = newModule('a', 'a@x.org', 'A', 1);
  const mods: LearningModule[] = [
    { ...base, id: 'a', title: 'Reading', hours: 1, tags: ['literacy'] },
    {
      ...base,
      id: 'b',
      title: 'Mental health',
      hours: 3,
      topics: ['mental-health'],
    },
  ];
  it('searches, filters and sorts', () => {
    expect(
      filterCatalog(mods, { ...EMPTY_FILTERS, search: 'liter' }).map(
        (m) => m.id
      )
    ).toEqual(['a']);
    expect(
      filterCatalog(mods, { ...EMPTY_FILTERS, topic: 'mental-health' }).map(
        (m) => m.id
      )
    ).toEqual(['b']);
    expect(
      filterCatalog(mods, { ...EMPTY_FILTERS, sort: 'hours' }).map((m) => m.id)
    ).toEqual(['b', 'a']);
  });

  it('keeps items covering a topic the learner still needs', () => {
    const f = { ...EMPTY_FILTERS, topic: NEEDED_TOPICS };
    expect(
      filterCatalog(mods, f, ['mental-health', 'suicide']).map((m) => m.id)
    ).toEqual(['b']);
    expect(filterCatalog(mods, f, ['suicide'])).toEqual([]);
  });
});

describe('part sessions', () => {
  const part = (
    id: string,
    kind: ModulePart['kind'],
    itemId: string,
    requirement: ModulePart['requirement']
  ): ModulePart => ({ id, kind, title: '', itemId, requirement });
  const quiz = part('p1', 'quiz', 'q1', { kind: 'score', minPercent: 80 });
  const video = part('p2', 'video-activity', 'v1', { kind: 'view' });
  const cards = part('p4', 'flashcards', 'f1', { kind: 'submit' });
  const sessions = parsePartSessions({
    parts: {
      p1: { kind: 'quiz', itemId: 'q1', sessionId: 's1', code: 'AB 12' },
      p2: { kind: 'video-activity', itemId: 'old', sessionId: 's2' },
      p3: { kind: 'quiz' },
      p4: {
        kind: 'flashcards',
        itemId: 'f1',
        sessionId: 's4',
        variant: 'study',
      },
    },
  });
  const at = (p: ModulePart, sessionId: string, variant = ''): string | null =>
    partSessionUrl(
      p,
      { kind: p.kind, itemId: p.itemId ?? '', sessionId, variant, code: null },
      'https://x'
    );

  it('reads sessions and builds each activity link', () => {
    expect([...sessions.keys()]).toEqual(['p1', 'p2', 'p4']);
    expect(partSessionUrl(quiz, sessions.get('p1'), 'https://x')).toBe(
      'https://x/quiz?code=AB%2012'
    );
    expect(partSessionUrl(video, sessions.get('p2'), 'https://x')).toBeNull();
    expect(at(video, 's2')).toBe('https://x/activity/s2');
    expect(
      at(part('g', 'guided-learning', 'g1', { kind: 'submit' }), 's5')
    ).toBe('https://x/guided-learning/s5');
    expect(at(part('m', 'mini-app', 'a1', { kind: 'view' }), 's6')).toBe(
      'https://x/miniapp/s6'
    );
    expect(at(cards, 's7', 'check')).toBe('https://x/flashcards/a/s7?staff=1');
  });

  it('finds activity Parts that need a session', () => {
    expect(
      partsNeedingSessions([quiz, video, cards], sessions).map((p) => p.id)
    ).toEqual(['p2', 'p4']);
    expect(sessionVariant(cards)).toBe('check');
    expect(partSessionUrl(cards, sessions.get('p4'), 'https://x')).toBeNull();
    expect(partNeedsWork(quiz)).toBe(true);
    expect(partNeedsWork(video)).toBe(false);
  });
});

describe('Event Parts', () => {
  it('are never locked and keep their check-in time', () => {
    const parts = [
      {
        id: 'a',
        kind: 'link' as const,
        title: '',
        requirement: { kind: 'view' as const },
      },
      {
        id: 'b',
        kind: 'reflection' as const,
        title: '',
        requirement: { kind: 'submit' as const },
      },
      {
        id: 'e',
        kind: 'event' as const,
        title: '',
        requirement: { kind: 'submit' as const },
      },
    ];
    expect(partStates(parts, undefined)).toEqual(['open', 'locked', 'open']);
    expect(
      parseProgress('m', { checkedIn: { e: 5, x: 'no' } }).checkedIn
    ).toEqual({ e: 5 });
    expect(eventCodeUrl('https://x.app', 'm 1', 'AB2345')).toBe(
      'https://x.app/learning?module=m%201&code=AB2345'
    );
  });
});

describe('attempt caps', () => {
  const HOUR = 3600_000;
  const part = (requirement: ModulePart['requirement']): ModulePart => ({
    id: 'q',
    kind: 'quiz',
    title: '',
    itemId: 'x',
    requirement,
  });
  const capped = part({
    kind: 'score',
    minPercent: 80,
    maxAttempts: 2,
    waitHours: 24,
  });

  it('is null for a Part with no cap or wait', () => {
    expect(
      attemptStatus(part({ kind: 'score', minPercent: 80 }), undefined, 0)
    ).toBeNull();
    expect(attemptStatus(part({ kind: 'submit' }), undefined, 0)).toBeNull();
  });

  it('counts attempts, the wait and attempts the author gave back', () => {
    expect(attemptStatus(capped, undefined, 0)).toEqual({
      allowed: 2,
      next: 1,
      stuck: false,
      waitUntil: null,
    });
    const one = { used: 1, failedAt: 10 * HOUR, extra: 0 };
    expect(attemptStatus(capped, one, 12 * HOUR)?.waitUntil).toBe(34 * HOUR);
    expect(attemptStatus(capped, one, 40 * HOUR)?.waitUntil).toBeNull();
    const two = { used: 2, failedAt: 40 * HOUR, extra: 0 };
    expect(attemptStatus(capped, two, 90 * HOUR)?.stuck).toBe(true);
    expect(attemptStatus(capped, { ...two, extra: 1 }, 90 * HOUR)).toEqual({
      allowed: 3,
      next: 3,
      stuck: false,
      waitUntil: null,
    });
  });

  it('reads attempts from progress and limits from a module', () => {
    expect(
      parseProgress('m', { attempts: { q: { used: 2, failedAt: 5 }, x: 'no' } })
        .attempts
    ).toEqual({ q: { used: 2, failedAt: 5, extra: 0 } });
  });
});

describe('repeating assignments', () => {
  const at = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 12);
  const done = parseProgress('m', {
    state: 'completed',
    completedAt: at(2026, 9, 1),
    parts: { a: { at: at(2026, 9, 1) } },
  });
  const yearly = parseAssignment('a', {
    moduleId: 'm',
    dueAt: at(2026, 9, 15),
    createdAt: at(2026, 8, 15),
    repeat: { kind: 'yearly', month: 8, day: 15 },
  });

  it('reads repeat rules and says them in words', () => {
    expect(yearly?.repeat).toEqual({ kind: 'yearly', month: 8, day: 15 });
    expect(parseRepeat({ kind: 'after', months: 0 })).toBeUndefined();
    expect(repeatText({ kind: 'yearly', month: 8, day: 15 })).toMatch(
      /^Repeats every year on /
    );
    expect(repeatText({ kind: 'after', months: 24 })).toBe(
      'Repeats 2 years after finishing'
    );
  });

  it('renews on the same dates as the server', () => {
    const rules = [
      { kind: 'yearly' as const, month: 8, day: 15 },
      { kind: 'yearly' as const, month: 2, day: 29 },
      { kind: 'after' as const, months: 12 },
      { kind: 'after' as const, months: 60 },
    ];
    for (const r of rules) {
      for (const t of [at(2026, 1, 31), at(2026, 8, 15), at(2028, 2, 29)]) {
        expect(renewsAt(r, t)).toBe(server.renewsAt(r, t));
      }
    }
  });

  it('starts a lapsed completion over, due the same time after it reopens', () => {
    if (!yearly) throw new Error('no assignment');
    expect(assignmentCycle(yearly, done, at(2027, 8, 1))).toEqual({
      progress: done,
      dueAt: yearly.dueAt,
    });
    const lapsed = assignmentCycle(yearly, done, at(2027, 8, 20));
    expect(lapsed.progress).toBeUndefined();
    expect(lapsed.dueAt).toBe(Date.UTC(2027, 7, 15, 6) + 31 * 86400_000);
    expect(learnerState(lapsed.progress, lapsed.dueAt, at(2027, 8, 20))).toBe(
      'not-started'
    );
    expect(learnerCycle([yearly], 'm', done, at(2027, 8, 20))).toEqual(lapsed);
    expect(learnerCycle([yearly], 'other', done, at(2027, 8, 20))).toEqual({
      progress: done,
      dueAt: null,
    });
  });

  it('keeps the reopened due date once the new round is started', () => {
    if (!yearly) throw new Error('no assignment');
    const started = parseProgress('m', {
      state: 'in-progress',
      cycleFrom: at(2026, 9, 1),
      startedAt: at(2027, 8, 20),
      parts: {},
    });
    const cycle = assignmentCycle(yearly, started, at(2027, 8, 21));
    expect(cycle.progress).toBe(started);
    expect(cycle.dueAt).toBe(Date.UTC(2027, 7, 15, 6) + 31 * 86400_000);
    const late = parseAssignment('late', {
      moduleId: 'm',
      dueAt: at(2028, 9, 15),
      createdAt: at(2028, 9, 1),
      repeat: { kind: 'yearly', month: 8, day: 15 },
    });
    if (!late) throw new Error('no assignment');
    expect(assignmentCycle(late, done, at(2028, 9, 2)).dueAt).toBe(late.dueAt);
    const once = parseAssignment('once', {
      moduleId: 'm',
      dueAt: at(2026, 8, 20),
      createdAt: at(2026, 8, 1),
    });
    if (!once) throw new Error('no assignment');
    expect(learnerCycle([once, yearly], 'm', done, at(2027, 8, 20)).dueAt).toBe(
      Date.UTC(2027, 7, 15, 6) + 31 * 86400_000
    );
    expect(learnerCycle([once], 'm', done, at(2027, 8, 20)).dueAt).toBe(
      once.dueAt
    );
    const firstRound = parseProgress('m', { state: 'in-progress', parts: {} });
    expect(assignmentCycle(yearly, firstRound, at(2026, 9, 2)).dueAt).toBe(
      yearly.dueAt
    );
  });
});

describe('repeat rounds match the reminder emails', () => {
  const at = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, 12);
  const now = at(2026, 12, 22);
  const email = 'pat@x.org';
  const oldDue = at(2026, 4, 15);
  const assigned = (id: string, extra: Record<string, unknown> = {}) => {
    const data = {
      moduleId: 'm',
      emails: [email],
      createdAt: at(2026, 4, 1),
      dueAt: oldDue,
      ...extra,
    };
    const mine = parseAssignment(id, data);
    if (!mine) throw new Error('no assignment');
    const a = server.readAssignment(data);
    if (!a) throw new Error('no assignment');
    return {
      mine,
      row: { id, a, dueAt: data.dueAt, createdAt: data.createdAt },
    };
  };
  const completed = {
    moduleId: 'm',
    state: 'completed',
    completedAt: at(2026, 5, 20),
    parts: {},
  };
  const started = {
    moduleId: 'm',
    state: 'in-progress',
    cycleFrom: at(2026, 5, 20),
    startedAt: at(2026, 12, 21),
    parts: {},
  };
  const both = (rows: ReturnType<typeof assigned>[], data: object) => {
    const stored = server.readProgress(data);
    if (!stored) throw new Error('no progress');
    const item = reminders
      .openWork({
        assignments: rows.map((r) => r.row),
        titles: new Map([['m', 'Privacy']]),
        staff: {
          members: [{ email, positionId: 'teacher', buildingIds: [] }],
        },
        progress: new Map([['m', new Map([[email, stored]])]]),
        now,
      })
      .get(email)?.[0];
    const page = learnerCycle(
      rows.map((r) => r.mine),
      'm',
      parseProgress('m', data),
      now
    );
    return { page: page.dueAt, mail: item?.dueAt };
  };
  const sevenMonths = assigned('seven', {
    repeat: { kind: 'after', months: 7 },
  });
  const reopenedDue = at(2026, 12, 20) + (oldDue - at(2026, 4, 1));

  it('dates two repeats from the one that has reopened', () => {
    const yearly = assigned('yearly', {
      repeat: { kind: 'yearly', month: 5, day: 1 },
    });
    for (const data of [completed, started]) {
      expect(both([yearly, sevenMonths], data)).toEqual({
        page: reopenedDue,
        mail: reopenedDue,
      });
    }
  });

  it('dates a one-time assignment made during a repeat round', () => {
    const due = at(2026, 12, 24);
    const once = assigned('once', {
      createdAt: at(2026, 12, 21),
      dueAt: due,
    });
    for (const data of [completed, started]) {
      expect(both([sevenMonths, once], data)).toEqual({
        page: due,
        mail: due,
      });
    }
  });

  it('keeps an early one-time satisfied once the repeat is removed or lengthened', () => {
    const early = assigned('early', {
      createdAt: at(2026, 6, 1),
      dueAt: at(2026, 7, 1),
    });
    const lengthened = assigned('seven', {
      repeat: { kind: 'after', months: 12 },
    });
    for (const changed of [assigned('seven'), lengthened]) {
      expect(both([changed, early], started)).toEqual({
        page: null,
        mail: null,
      });
    }
  });

  it('has no due date once a repeat is removed mid-round', () => {
    expect(both([assigned('seven')], started)).toEqual({
      page: null,
      mail: null,
    });
  });
});

describe('Professional Learning links', () => {
  it('shares a module or path by id', () => {
    expect(learningItemUrl('https://x.app', 'module', 'm 1')).toBe(
      'https://x.app/learning?module=m%201'
    );
    expect(learningItemUrl('https://x.app', 'path', 'p1')).toBe(
      'https://x.app/learning?path=p1'
    );
  });

  it('sends a module activity back to its module and Part', () => {
    expect(learningReturnHref({ plModuleId: 'm/1', plPartId: 'q&1' })).toBe(
      '/learning?module=m%2F1&part=q%261'
    );
    expect(learningReturnHref({ plModuleId: 'm1' })).toBe(
      '/learning?module=m1'
    );
  });

  it('leaves every other session on its own back link', () => {
    expect(learningReturnHref(null)).toBeNull();
    expect(learningReturnHref({})).toBeNull();
    expect(learningReturnHref({ plModuleId: '' })).toBeNull();
    expect(learningReturnHref({ plModuleId: 42 })).toBeNull();
  });

  it('keeps an Assign-to-staff activity on its own back link', () => {
    expect(
      learningReturnHref({
        plModuleId: server.foldModuleId('quiz', 'session1'),
        plPartId: server.FOLD_PART_ID,
      })
    ).toBeNull();
    expect(
      learningReturnHref({ plModuleId: 'staff-quiz-session1', plPartId: 'p1' })
    ).toBe('/learning?module=staff-quiz-session1&part=p1');
  });
});

describe('matchesSearch', () => {
  it('needs every word somewhere in the texts', async () => {
    const { matchesSearch } = await import('@/config/professionalLearning');
    expect(matchesSearch('', 'Anything')).toBe(true);
    expect(matchesSearch('timer basics', 'Timer', 'The basics')).toBe(true);
    expect(matchesSearch('timer quiz', 'Timer basics', null)).toBe(false);
  });
});

describe('repeat cycle fresh start', () => {
  it('resets the same kinds as the server', () => {
    expect(FRESH_PART_KINDS).toEqual(server.FRESH_KINDS);
  });

  it('opens a repeat cycle only after an earlier one', () => {
    const done = parseProgress('m1', {
      state: 'completed',
      parts: { a: { at: 5 } },
      completedAt: 5,
    });
    const reopened = parseProgress('m1', {
      parts: {},
      cycleFrom: 5,
    });
    const first = parseProgress('m1', { parts: { a: { at: 5 } } });
    expect(repeatCycleOpen(done, undefined)).toBe(true);
    expect(repeatCycleOpen(reopened, reopened)).toBe(true);
    expect(repeatCycleOpen(done, done)).toBe(false);
    expect(repeatCycleOpen(first, first)).toBe(false);
    expect(repeatCycleOpen(undefined, undefined)).toBe(false);
  });
});

describe('durationText', () => {
  it('says minutes up to an hour, then hours and minutes', () => {
    expect(durationText(1)).toBe('1 minute');
    expect(durationText(0.2)).toBe('1 minute');
    expect(durationText(12)).toBe('12 minutes');
    expect(durationText(60)).toBe('60 minutes');
    expect(durationText(61)).toBe('1 hour 1 minute');
    expect(durationText(90)).toBe('1 hour 30 minutes');
    expect(durationText(120)).toBe('2 hours');
  });
});

describe('parseProgress completesAt', () => {
  it('reads when a held module may complete', () => {
    expect(parseProgress('m1', { completesAt: 5 }).completesAt).toBe(5);
    expect(parseProgress('m1', {}).completesAt).toBeUndefined();
    expect(parseProgress('m1', { openedAt: 3 }).openedAt).toBe(3);
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildBuildingTrend,
  buildWidgetTrend,
  summarizeOnboarding,
  type TeacherProfile,
} from './adminAnalyticsProfiles';
import { AiLimitTracker } from './adminAiLimits';

const DAY = 24 * 60 * 60 * 1000;
const key = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const start = Date.parse('2026-10-01T15:00:00Z');
const profile = (over: Partial<TeacherProfile>): TeacherProfile => ({
  grades: [],
  subjects: [],
  firstSignInAt: start,
  essentialsDoneAt: 0,
  ...over,
});
const day = (date: string, activeUids: string[]) => ({
  date,
  activeUids,
  estimated: false,
});

describe('summarizeOnboarding', () => {
  it('compares who came back after finishing in the first week', () => {
    const out = summarizeOnboarding(
      new Map([
        ['quick', profile({ essentialsDoneAt: start + 2 * DAY })],
        ['late', profile({ essentialsDoneAt: start + 20 * DAY })],
        ['never', profile({})],
        ['existing', profile({ firstSignInAt: 0 })],
      ]),
      [day('2026-10-20', ['quick', 'existing'])],
      '2026-12-30',
      key
    );
    expect(out).toEqual({
      newTeachers: 3,
      finishedFirstWeek: 1,
      finishedEver: 2,
      finishers: { teachers: 1, returned: 1 },
      others: { teachers: 2, returned: 0 },
    });
  });

  it('waits until the return window is over', () => {
    const out = summarizeOnboarding(
      new Map([['new', profile({})]]),
      [],
      '2026-10-20',
      key
    );
    expect(out.newTeachers).toBe(1);
    expect(out.others.teachers).toBe(0);
  });
});

describe('trends', () => {
  it('counts each teacher once a week per building', () => {
    const out = buildBuildingTrend(
      [day('2026-12-29', ['a', 'b']), day('2026-12-30', ['a'])],
      new Map([
        ['a', ['high']],
        ['b', []],
      ]),
      '2026-12-30'
    );
    expect(out.weeks.at(-1)).toBe('2026-12-30');
    expect(out.active.high.at(-1)).toBe(1);
    expect(out.active.none.at(-1)).toBe(1);
    expect(out.active.high.at(-2)).toBe(0);
  });

  it('starts at the first saved day and marks gaps', () => {
    expect(
      buildWidgetTrend(
        ['a', 'b', 'c', 'd'],
        [null, { clock: { monthly: 4 } }, null, { dice: { monthly: 1 } }]
      )
    ).toEqual({
      dates: ['b', 'c', 'd'],
      monthly: { clock: [4, null, 0], dice: [0, null, 1] },
    });
  });
});

describe('AiLimitTracker', () => {
  it('counts teachers and days at the limit inside 30 days', () => {
    const t = new AiLimitTracker(
      new Map([
        ['gemini-functions', 20],
        ['quiz', 5],
      ]),
      new Set(['admin']),
      Date.parse('2026-12-30T12:00:00Z')
    );
    t.add('quiz', 'a', '2026-12-29', 5);
    t.add('quiz', 'a', '2026-12-30', 5);
    t.add('quiz', 'b', '2026-12-30', 4);
    t.add('quiz', 'c', '2026-10-01', 5);
    t.add('ocr', 'a', '2026-12-30', 99);
    t.add(null, 'b', '2026-12-30', 20);
    t.add('quiz', 'admin', '2026-12-30', 50);
    expect(t.build()).toEqual({
      quiz: { limit: 5, teachers: 1, times: 2 },
      'gemini-functions': { limit: 20, teachers: 1, times: 1 },
    });
  });
});

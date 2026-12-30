import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const calls: string[] = [];
  const broken = new Set<string>();
  const step = (name: string, result: unknown) => () => {
    calls.push(name);
    return broken.has(name)
      ? Promise.reject(new Error(`${name} broke`))
      : Promise.resolve(result);
  };
  const emptyQuery: Record<string, unknown> = {
    doc: () => ({ get: () => Promise.resolve({ exists: false }) }),
    get: () => {
      calls.push('expired');
      return broken.has('expired')
        ? Promise.reject(new Error('expired broke'))
        : Promise.resolve({ docs: [], size: 0 });
    },
  };
  for (const method of ['where', 'orderBy', 'limit', 'startAfter'])
    emptyQuery[method] = () => emptyQuery;
  const warm = vi.fn(() => Promise.resolve());
  return { calls, broken, step, emptyQuery, warm };
});

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(
    () => ({
      collection: () => h.emptyQuery,
      collectionGroup: () => h.emptyQuery,
    }),
    {
      Timestamp: { fromMillis: (ms: number) => ({ toMillis: () => ms }) },
      FieldPath: { documentId: () => '__name__' },
    }
  ),
}));
vi.mock('./expireActivityWallShares', () => ({
  runExpireActivityWallShares: h.step('shares', {
    lapsedShares: 0,
    sessionsRelocked: 0,
  }),
}));
vi.mock('./quizHeldAnswers', () => ({
  runReleaseHeldAnswers: h.step('answers', {}),
}));
vi.mock('./endHeldRuns', () => ({ runEndHeldRuns: h.step('held', {}) }));
vi.mock('./finalizeIdleQuizAttempts', () => ({
  runFinalizeIdleQuizAttempts: h.step('idle', {}),
}));

vi.mock('./warmCallables', () => ({ keepCallablesWarm: h.warm }));

import {
  finalizeExpiredQuizAttempts,
  isHourlyTick,
} from './finalizeExpiredQuizAttempts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR_START = Date.parse('2026-12-25T10:00:00Z');
const HOURLY = '2026-12-25T10:30:02.123456Z';
const ORDINARY = '2026-12-25T10:35:02.123456Z';
const ALL = ['expired', 'answers', 'held', 'idle', 'shares'];

const hourOfTicks = (offsetMs: number, driftMs: (i: number) => number) =>
  Array.from({ length: 12 }, (_, i) =>
    new Date(HOUR_START + offsetMs + i * 5 * MINUTE + driftMs(i)).toISOString()
  );
const hourlyCount = (ticks: string[]) => ticks.filter(isHourlyTick).length;
const tick = (scheduleTime: string) =>
  finalizeExpiredQuizAttempts.run({ scheduleTime });

beforeEach(() => {
  h.warm.mockClear();
  h.calls.length = 0;
  h.broken.clear();
  vi.useRealTimers();
});

describe('isHourlyTick', () => {
  it('matches one tick in 12 whatever second the ticks land on', () => {
    for (let offset = 0; offset < 5 * MINUTE; offset += SECOND)
      expect(hourlyCount(hourOfTicks(offset, () => 0))).toBe(1);
  });

  it('matches one tick in 12 when each scheduled time drifts', () => {
    const late = [2, 49, 0, 12, 119, 3, 90, 1, 30, 7, 60, 5];
    for (let turn = 0; turn < 12; turn++) {
      const drift = (i: number) => late[(i + turn) % 12] * SECOND;
      expect(hourlyCount(hourOfTicks(0, drift))).toBe(1);
      expect(hourlyCount(hourOfTicks(0, (i) => -drift(i)))).toBe(1);
    }
  });

  it('matches one tick when they land at :31 and :36 with seconds of drift', () => {
    const ticks = hourOfTicks(MINUTE, (i) => (i % 4) * 10 * SECOND);
    expect(ticks.filter(isHourlyTick)).toEqual([ticks[6]]);
  });

  it('matches 24 ticks in a day', () => {
    const day = Array.from({ length: 288 }, (_, i) =>
      new Date(HOUR_START + i * 5 * MINUTE).toISOString()
    );
    expect(hourlyCount(day)).toBe(24);
  });
});

describe('finalizeExpiredQuizAttempts schedule', () => {
  it('runs on the clock with room for the hourly steps', () => {
    expect(finalizeExpiredQuizAttempts.__endpoint).toMatchObject({
      timeoutSeconds: 540,
      scheduleTrigger: { schedule: '*/5 * * * *' },
    });
  });

  it('runs every step in order on the hourly tick', async () => {
    await tick(HOURLY);
    expect(h.calls).toEqual(ALL);
  });

  it('keeps the class names function warm on every tick', async () => {
    await tick(HOURLY);
    await tick(ORDINARY);
    expect(h.warm).toHaveBeenCalledTimes(2);
  });

  it('runs only the expired and held-answer passes on the other ticks', async () => {
    await tick(ORDINARY);
    expect(h.calls).toEqual(['expired', 'answers']);
  });

  it('goes by the scheduled time when the run starts late', async () => {
    vi.useFakeTimers({ now: Date.parse(ORDINARY) });
    await tick(HOURLY);
    expect(h.calls).toEqual(ALL);
    h.calls.length = 0;
    vi.setSystemTime(Date.parse(HOURLY));
    await tick(ORDINARY);
    expect(h.calls).toEqual(['expired', 'answers']);
  });

  it.each([
    ['expired', 'expired attempts'],
    ['answers', 'held answers'],
    ['shares', 'lapsed wall shares'],
    ['held', 'held runs'],
    ['idle', 'idle attempts'],
  ])('still runs the rest and fails when %s breaks', async (step, label) => {
    h.broken.add(step);
    await expect(tick(HOURLY)).rejects.toThrow(`failed steps: ${label}`);
    expect(h.calls).toEqual(ALL);
  });

  it('names every step that failed', async () => {
    ALL.forEach((step) => h.broken.add(step));
    await expect(tick(HOURLY)).rejects.toThrow(
      'failed steps: expired attempts, held answers, held runs, idle attempts, lapsed wall shares'
    );
  });

  it('fails an ordinary tick when the expired pass breaks', async () => {
    h.broken.add('expired');
    await expect(tick(ORDINARY)).rejects.toThrow('expired attempts');
    expect(h.calls).toEqual(['expired', 'answers']);
  });
});

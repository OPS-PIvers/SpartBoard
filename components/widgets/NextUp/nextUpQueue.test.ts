import { describe, it, expect } from 'vitest';
import type { NextUpQueueItem } from '@/types';
import {
  advanceNextUpQueue,
  NEXT_UP_QUEUE_CAP,
  nextUpQueueReducer,
  shouldExpireNextUpQueue,
} from './nextUpQueueUtils';

function makeQueue(
  ...statuses: ('waiting' | 'active' | 'done')[]
): NextUpQueueItem[] {
  return statuses.map((status, i) => ({
    id: `s${i}`,
    name: `Student ${i}`,
    status,
    joinedAt: 1000 + i,
  }));
}

describe('advanceNextUpQueue', () => {
  it('advances the active student to done and the first waiting to active', () => {
    const queue = makeQueue('done', 'active', 'waiting', 'waiting');
    const result = advanceNextUpQueue(queue);

    expect(result[0].status).toBe('done');
    expect(result[1].status).toBe('done');
    expect(result[2].status).toBe('active');
    expect(result[3].status).toBe('waiting');
  });

  it('does NOT mutate the original queue items', () => {
    const queue = makeQueue('active', 'waiting');
    const originalStatus0 = queue[0].status;
    const originalStatus1 = queue[1].status;

    advanceNextUpQueue(queue);

    expect(queue[0].status).toBe(originalStatus0);
    expect(queue[1].status).toBe(originalStatus1);
  });

  it('returns new item objects (referential inequality) for changed items', () => {
    const queue = makeQueue('active', 'waiting');
    const result = advanceNextUpQueue(queue);

    expect(result[0]).not.toBe(queue[0]);
    expect(result[1]).not.toBe(queue[1]);
  });

  it('returns the same object reference for unchanged items', () => {
    const queue = makeQueue('done', 'active', 'waiting');
    const result = advanceNextUpQueue(queue);

    expect(result[0]).toBe(queue[0]);
  });

  it('double-advance simulation: calling twice with the same stale queue advances by exactly one step each call', () => {
    const queue = makeQueue('active', 'waiting', 'waiting');

    const after1 = advanceNextUpQueue(queue);
    const after2 = advanceNextUpQueue(queue);

    expect(after1[0].status).toBe('done');
    expect(after1[1].status).toBe('active');
    expect(after1[2].status).toBe('waiting');

    expect(after2[0].status).toBe('done');
    expect(after2[1].status).toBe('active');
    expect(after2[2].status).toBe('waiting');
  });

  it('handles an empty queue without throwing', () => {
    expect(() => advanceNextUpQueue([])).not.toThrow();
    expect(advanceNextUpQueue([])).toEqual([]);
  });

  it('handles a queue with only waiting students (no current active)', () => {
    const queue = makeQueue('waiting', 'waiting');
    const result = advanceNextUpQueue(queue);

    expect(result[0].status).toBe('active');
    expect(result[1].status).toBe('waiting');
  });

  it('handles a queue with no waiting students (last student finishing)', () => {
    const queue = makeQueue('done', 'done', 'active');
    const result = advanceNextUpQueue(queue);

    expect(result[0].status).toBe('done');
    expect(result[1].status).toBe('done');
    expect(result[2].status).toBe('done');
  });
});

describe('shouldExpireNextUpQueue', () => {
  it('does not expire when the session was created today', () => {
    const now = new Date('2026-07-23T20:00:00');
    const createdAt = new Date('2026-07-23T08:00:00').getTime();

    expect(shouldExpireNextUpQueue(true, createdAt, now)).toBe(false);
  });

  it('expires once `now` has rolled over to the next calendar day', () => {
    const createdAt = new Date('2026-07-23T20:00:00').getTime();
    const now = new Date('2026-07-24T00:01:00');

    expect(shouldExpireNextUpQueue(true, createdAt, now)).toBe(true);
  });

  it('does not expire when the session is not active, regardless of date', () => {
    const createdAt = new Date('2026-07-20T08:00:00').getTime();
    const now = new Date('2026-07-24T00:01:00');

    expect(shouldExpireNextUpQueue(false, createdAt, now)).toBe(false);
  });

  it('does not expire when createdAt is missing', () => {
    const now = new Date('2026-07-24T00:01:00');

    expect(shouldExpireNextUpQueue(true, undefined, now)).toBe(false);
  });

  it('expires when createdAt is 0 (Unix epoch — a valid prior-day timestamp, not "missing")', () => {
    const now = new Date('2026-07-24T00:01:00');

    expect(shouldExpireNextUpQueue(true, 0, now)).toBe(true);
  });

  it('models the reported gap: an idle overnight session stays expired-detectable only once `now` ticks past midnight', () => {
    const createdAt = new Date('2026-07-23T23:50:00').getTime();
    const stillBeforeMidnight = new Date('2026-07-23T23:55:00');
    const afterMidnightTick = new Date('2026-07-24T00:05:00');

    expect(shouldExpireNextUpQueue(true, createdAt, stillBeforeMidnight)).toBe(
      false
    );
    expect(shouldExpireNextUpQueue(true, createdAt, afterMidnightTick)).toBe(
      true
    );
  });
});

describe('nextUpQueueReducer', () => {
  it('makes the first join active and later ones waiting', () => {
    const queue = nextUpQueueReducer([], {
      type: 'joined',
      entries: [
        { id: 'a', name: 'A', joinedAt: 1 },
        { id: 'b', name: 'B', joinedAt: 2 },
      ],
    });
    expect(queue.map((q) => q.status)).toEqual(['active', 'waiting']);
  });

  it('returns the same queue when every join is already in it', () => {
    const queue = makeQueue('active');
    expect(
      nextUpQueueReducer(queue, {
        type: 'joined',
        entries: [{ id: 's0', name: 'x', joinedAt: 1 }],
      })
    ).toBe(queue);
  });

  it('stops adding at the cap', () => {
    const full = Array.from({ length: NEXT_UP_QUEUE_CAP }, (_, i) => ({
      id: `f${i}`,
      name: 'x',
      status: 'waiting' as const,
      joinedAt: i,
    }));
    const queue = nextUpQueueReducer(full, {
      type: 'joined',
      entries: [{ id: 'late', name: 'Late', joinedAt: 9 }],
    });
    expect(queue).toHaveLength(NEXT_UP_QUEUE_CAP);
  });

  it('clears on reset and swaps in an imported queue', () => {
    expect(nextUpQueueReducer(makeQueue('active'), { type: 'reset' })).toEqual(
      []
    );
    const imported = makeQueue('active', 'waiting');
    expect(nextUpQueueReducer([], { type: 'replace', queue: imported })).toBe(
      imported
    );
  });
});

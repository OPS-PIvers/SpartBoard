import { describe, expect, it } from 'vitest';
import { createTourLoadCache } from './tourLoadCache';

describe('createTourLoadCache', () => {
  it('returns what was put', () => {
    const cache = createTourLoadCache(() => 0);
    cache.put('a', { title: 'A' });
    expect(cache.get('a')).toEqual({ title: 'A' });
    expect(cache.get('b')).toBeUndefined();
  });

  it('forgets an entry older than the time limit', () => {
    let at = 0;
    const cache = createTourLoadCache(() => at, 1000);
    cache.put('a', 1);
    at = 1000;
    expect(cache.get('a')).toBe(1);
    at = 1001;
    expect(cache.get('a')).toBeUndefined();
  });

  it('drops the oldest on the fourth put', () => {
    const cache = createTourLoadCache(() => 0);
    cache.put('a', 1);
    cache.put('b', 2);
    cache.put('c', 3);
    cache.put('a', 4);
    cache.put('d', 5);
    expect(cache.get('b')).toBeUndefined();
    expect([cache.get('c'), cache.get('a'), cache.get('d')]).toEqual([3, 4, 5]);
  });
});

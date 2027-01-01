import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixKey } from './web/fixClues';
import { parseTourRun, startTourRunLog, type TourRun } from './tourRuns';

vi.mock('@/config/firebase', () => ({ db: {}, isConfigured: false }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
});
afterEach(() => {
  vi.useRealTimers();
});

const writer = () => vi.fn((_run: TourRun) => Promise.resolve());

describe('startTourRunLog', () => {
  it('writes at start, at most once per interval while running, and at the end', () => {
    const write = writer();
    const log = startTourRunLog(
      'set',
      'uid',
      { v: 7, furthest: 0 },
      write,
      30_000
    );
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0][0]).toEqual({
      v: 7,
      startedAt: 1000,
      furthest: 0,
      done: false,
      misses: [],
    });
    log.update({ furthest: 1 });
    log.miss('b');
    log.update({ furthest: 2 });
    log.update({ furthest: 1 });
    expect(write).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_000);
    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls[1][0]).toMatchObject({
      furthest: 2,
      misses: ['b'],
    });

    log.miss('b');
    log.end({ done: false, exit: 2 });
    expect(write).toHaveBeenCalledTimes(3);
    expect(write.mock.calls[2][0]).toMatchObject({ done: false, exit: 2 });
    log.update({ furthest: 3 });
    log.end({ done: true });
    vi.advanceTimersByTime(60_000);
    expect(write).toHaveBeenCalledTimes(3);
  });

  it('marks a finished run done without an exit step', () => {
    const write = writer();
    const log = startTourRunLog('set', 'uid', { v: 1, furthest: 0 }, write);
    log.end({ done: true });
    expect(write.mock.calls[1][0]).toMatchObject({ done: true });
    expect(write.mock.calls[1][0]).not.toHaveProperty('exit');
  });

  it('keeps every write inside the rules bounds', () => {
    const write = writer();
    const log = startTourRunLog('set', 'uid', { v: 7.5, furthest: 600 }, write);
    expect(write.mock.calls[0][0]).toMatchObject({ v: 7, furthest: 500 });
    log.end({ done: false, exit: 700 });
    expect(write.mock.calls[1][0]).toMatchObject({ furthest: 500, exit: 500 });
  });

  it('continues a saved run of the same version, and ignores a finished or older one', () => {
    const write = writer();
    const saved = {
      v: 3,
      startedAt: 5,
      furthest: 2,
      done: false,
      misses: ['a'],
      surface: 'web' as const,
      weak: ['b:text'],
    };
    startTourRunLog(
      'set',
      'uid',
      { v: 3, furthest: 1, surface: 'web', from: saved },
      write
    );
    expect(write.mock.calls[0][0]).toEqual(saved);
    startTourRunLog(
      'set',
      'uid',
      { v: 4, furthest: 0, surface: 'web', from: saved },
      write
    );
    expect(write.mock.calls[1][0]).toMatchObject({ misses: [], weak: [] });
    startTourRunLog(
      'set',
      'uid',
      { v: 3, furthest: 0, surface: 'web', from: { ...saved, done: true } },
      write
    );
    expect(write.mock.calls[2][0]).toMatchObject({ misses: [], furthest: 0 });
  });

  it('stops adding misses at the rules cap', () => {
    const write = writer();
    const log = startTourRunLog('set', 'uid', { v: 1, furthest: 0 }, write);
    for (let i = 0; i < 60; i++) log.miss(`s${i}`);
    log.flush();
    expect(write.mock.calls[1][0].misses).toHaveLength(50);
  });
});

describe('parseTourRun', () => {
  it('reads a run and rejects malformed docs', () => {
    expect(
      parseTourRun({
        v: 1,
        startedAt: 2,
        furthest: 3,
        done: true,
        misses: ['a', 4],
      })
    ).toEqual({ v: 1, startedAt: 2, furthest: 3, done: true, misses: ['a'] });
    expect(parseTourRun({ v: 'x', furthest: 0, misses: [] })).toBeNull();
    expect(parseTourRun(null)).toBeNull();
  });

  it('keeps the latest clue per web step as a miss or weak match', () => {
    const write = writer();
    const log = startTourRunLog(
      'set',
      'uid',
      { v: 3, furthest: 0, surface: 'web' },
      write,
      0
    );
    expect(write.mock.calls[0][0]).toMatchObject({ surface: 'web', weak: [] });
    log.match('a', 'none');
    log.match('b', 'text');
    vi.advanceTimersByTime(0);
    expect(write.mock.calls.at(-1)?.[0]).toMatchObject({
      misses: ['a'],
      weak: ['b:text'],
    });
    log.match('a', 'role');
    log.match('b', 'css');
    vi.advanceTimersByTime(0);
    expect(write.mock.calls.at(-1)?.[0]).toMatchObject({
      misses: [],
      weak: ['b:css'],
    });
    log.match('b', 'score');
    vi.advanceTimersByTime(0);
    expect(write.mock.calls.at(-1)?.[0]).toMatchObject({ weak: ['b:score'] });
    const calls = write.mock.calls.length;
    log.match('b', 'score');
    vi.advanceTimersByTime(0);
    expect(write).toHaveBeenCalledTimes(calls);
  });

  it('keeps a fix only for a step that missed or played weak, until it is found clearly (C14)', () => {
    const write = writer();
    const log = startTourRunLog(
      'set',
      'uid',
      { v: 3, furthest: 0, surface: 'web', admin: true },
      write,
      0
    );
    const fix = { role: 'button', name: 'Save' };
    log.suggest('a', fix);
    log.match('b', 'score');
    log.suggest('b', fix);
    log.match('c', 'none');
    log.suggest('c', { text: 'Post' });
    vi.advanceTimersByTime(0);
    expect(write.mock.calls.at(-1)?.[0]).toMatchObject({
      admin: true,
      fixes: { b: fix, c: { text: 'Post' } },
    });
    log.match('b', 'role');
    vi.advanceTimersByTime(0);
    expect(write.mock.calls.at(-1)?.[0].fixes).toEqual({ c: { text: 'Post' } });
  });

  it('writes a fix again only when its clues change, not its position', () => {
    const write = writer();
    const log = startTourRunLog(
      'set',
      'uid',
      { v: 3, furthest: 0, surface: 'web' },
      write,
      0
    );
    const fix = { css: '#save', box: { x: 0, y: 0, w: 0.1, h: 0.1 } };
    log.match('a', 'none');
    log.suggest('a', fix);
    vi.advanceTimersByTime(0);
    const calls = write.mock.calls.length;
    log.suggest('a', { ...fix, box: { x: 0.5, y: 0.5, w: 0.1, h: 0.1 } });
    vi.advanceTimersByTime(0);
    expect(write).toHaveBeenCalledTimes(calls);
    log.suggest('a', { ...fix, css: '#other' });
    vi.advanceTimersByTime(0);
    expect(write).toHaveBeenCalledTimes(calls + 1);
  });

  it('never adds weak matches to a board tour run', () => {
    const write = writer();
    const log = startTourRunLog('set', 'uid', { v: 1, furthest: 0 }, write, 0);
    log.match('b', 'text');
    log.end({ done: true });
    expect(write.mock.calls.at(-1)?.[0]).not.toHaveProperty('weak');
    expect(write.mock.calls.at(-1)?.[0]).not.toHaveProperty('surface');
  });
});

describe('parseTourRun web fields', () => {
  it('reads surface and weak, dropping non-strings', () => {
    expect(
      parseTourRun({
        v: 1,
        furthest: 0,
        misses: [],
        surface: 'web',
        weak: ['a:css', 3],
      })
    ).toMatchObject({ surface: 'web', weak: ['a:css'] });
    expect(parseTourRun({ v: 1, furthest: 0, misses: [] })).not.toHaveProperty(
      'surface'
    );
  });

  it('reads fixes as checked locators and the admin mark', () => {
    expect(
      parseTourRun({
        v: 1,
        furthest: 0,
        misses: [],
        surface: 'web',
        admin: true,
        fixes: { a: { role: 'button' }, b: { evil: 1 }, c: 'x' },
      })
    ).toMatchObject({ admin: true, fixes: { a: { role: 'button' } } });
  });
});

describe('fix pictures on a run (AB-699)', () => {
  const fix = { role: 'button', name: 'Save' };
  const picture = {
    path: 'web_tour_pictures/set/a.jpg',
    w: 4,
    h: 2,
    handBlurred: false,
  };
  const start = (admin: boolean) => {
    const write = writer();
    const log = startTourRunLog(
      'set',
      'uid',
      { v: 3, furthest: 0, surface: 'web', admin },
      write,
      0
    );
    log.match('a', 'none');
    log.suggest('a', fix);
    const last = () => {
      vi.advanceTimersByTime(0);
      return write.mock.calls.at(-1)?.[0];
    };
    return { log, last };
  };

  it("keeps a picture on an admin's run and never on a teacher's", () => {
    const own = start(true);
    own.log.picture('a', fixKey(fix), picture);
    expect(own.last()?.pictures).toEqual({ a: picture });
    const teacher = start(false);
    teacher.log.picture('a', fixKey(fix), picture);
    expect(teacher.last()).not.toHaveProperty('pictures');
  });

  it('drops a picture whose fix changed or went away', () => {
    const { log, last } = start(true);
    log.picture('a', 'other', picture);
    expect(last()).not.toHaveProperty('pictures');
    log.picture('a', fixKey(fix), picture);
    log.suggest('a', { text: 'Post' });
    expect(last()).not.toHaveProperty('pictures');
    log.picture('a', fixKey({ text: 'Post' }), picture);
    log.match('a', 'role');
    expect(last()).not.toHaveProperty('pictures');
  });

  it('saves a picture that finishes uploading after the run ended', () => {
    const { log, last } = start(true);
    log.end({ done: true });
    log.picture('a', fixKey(fix), picture);
    expect(last()).toMatchObject({ done: true, pictures: { a: picture } });
  });

  it("reads pictures only from an admin's run and the tour's own folder", () => {
    const { log, last } = start(true);
    log.picture('a', fixKey(fix), picture);
    const saved = last();
    expect(parseTourRun(saved, 'set')).toEqual(saved);
    expect(parseTourRun(saved, 'other')).not.toHaveProperty('pictures');
    expect(
      parseTourRun({ ...saved, admin: undefined }, 'set')
    ).not.toHaveProperty('pictures');
  });
});

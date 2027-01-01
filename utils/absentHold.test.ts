// @vitest-environment jsdom
import { onSnapshot } from 'firebase/firestore';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { untilNotAbsent } from '@/utils/absentHold';

vi.mock('@/config/firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/firestore', async (importOriginal) => {
  const path = (parent: unknown, ...segs: string[]) =>
    [...(typeof parent === 'string' ? [parent] : []), ...segs].join('/');
  return {
    ...(await importOriginal<typeof import('firebase/firestore')>()),
    doc: path,
    collection: path,
    onSnapshot: vi.fn(),
  };
});

const HOUR = 3_600_000;
const S = 'quiz_sessions/s1';
const OWN = `${S}/student_times/u1`;
type Next = (snap: { data: () => unknown }) => void;
let listeners: Record<string, Next>;
let stopped: string[];

beforeEach(() => {
  vi.useFakeTimers();
  listeners = {};
  stopped = [];
  vi.mocked(onSnapshot).mockImplementation(((path: string, next: Next) => {
    listeners[path] = next;
    return () => stopped.push(path);
  }) as never);
});
afterEach(() => vi.useRealTimers());

const wait = () => {
  const done = vi.fn();
  const w = untilNotAbsent('quiz_sessions', 's1', 'u1');
  void w.done.then(done);
  return { done, stop: w.stop };
};
const absent = (over = {}) => ({
  data: () => ({ absentUntil: { u1: Date.now() + HOUR }, ...over }),
});

describe('untilNotAbsent', () => {
  it("ends on a Let in that is only on the student's own doc", async () => {
    const { done } = wait();
    listeners[S](absent({ studentTimesHidden: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).not.toHaveBeenCalled();
    listeners[OWN]({
      data: () => ({ studentAccess: { u1: Date.now() + HOUR } }),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalled();
    expect(stopped.sort()).toEqual([S, OWN].sort());
  });

  it('listens to the session alone when it does not hide times', async () => {
    const { done } = wait();
    listeners[S](absent());
    expect(Object.keys(listeners)).toEqual([S]);
    listeners[S](absent({ studentAccess: { u1: Date.now() + HOUR } }));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalled();
  });

  it('stops both listeners when the wait is dropped', () => {
    const { stop } = wait();
    listeners[S](absent({ studentTimesHidden: true }));
    stop();
    expect(stopped.sort()).toEqual([S, OWN].sort());
  });
});

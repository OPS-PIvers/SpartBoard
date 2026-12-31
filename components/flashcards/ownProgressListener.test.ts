import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Listener {
  path: string;
  next: (snap: unknown) => void;
  error: (err: unknown) => void;
  open: boolean;
  metadata: boolean;
}

const h = vi.hoisted(() => ({ listeners: [] as Listener[] }));

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...segs: string[]) => segs.join('/'),
  onSnapshot: (
    path: string,
    ...args:
      | [Listener['next'], Listener['error']]
      | [
          { includeMetadataChanges: boolean },
          Listener['next'],
          Listener['error'],
        ]
  ) => {
    const [next, error] = args.length === 3 ? [args[1], args[2]] : args;
    const listener: Listener = {
      path,
      next,
      error,
      open: true,
      metadata: args.length === 3 && args[0].includeMetadataChanges,
    };
    h.listeners.push(listener);
    return () => {
      listener.open = false;
    };
  },
}));

import { listenToOwnProgress } from './ownProgressListener';

const PROGRESS = 'flashcard_sessions/fc-1/progress/s1';
const RECEIPT = 'flashcard_sessions/fc-1/receipts/s1';
const DENIED = { code: 'permission-denied' };
const latest = () => h.listeners[h.listeners.length - 1];
const send = (data: Record<string, unknown> | null, fromCache = false) =>
  latest().next({
    exists: () => data !== null,
    data: () => data ?? undefined,
    metadata: { fromCache },
  });

const start = () => {
  const onValue = vi.fn();
  const onError = vi.fn();
  const listener = listenToOwnProgress({
    sessionId: 'fc-1',
    studentUid: 's1',
    onValue,
    onError,
  });
  return { onValue, onError, listener };
};

const RECEIPT_DATA = { submittedAt: 5, total: 4, answeredCount: 3 };

beforeEach(() => {
  h.listeners = [];
});

describe('listenToOwnProgress', () => {
  it('falls back to the receipt when hidden results close the progress doc', () => {
    const { onValue, onError } = start();
    send({ round: 1 });
    latest().error(DENIED);
    expect(latest().path).toBe(RECEIPT);
    send(RECEIPT_DATA);
    expect(onValue.mock.calls).toEqual([
      [{ round: 1 }, true],
      [RECEIPT_DATA, false],
    ]);
    expect(onError).not.toHaveBeenCalled();
  });

  it('reads the score again once the class results are published', () => {
    const { onValue, listener } = start();
    latest().error(DENIED);
    send(RECEIPT_DATA);
    listener.recheckResults();
    expect(latest().path).toBe(PROGRESS);
    expect(h.listeners.filter((l) => l.open && l.path === RECEIPT)).toEqual([]);
    send({ submittedAt: 5, score: 3 });
    expect(onValue).toHaveBeenLastCalledWith(
      { submittedAt: 5, score: 3 },
      false
    );
  });

  it('reads the progress again when the receipt changes or goes', () => {
    const { onValue } = start();
    latest().error(DENIED);
    send(RECEIPT_DATA);
    send(null);
    expect(latest().path).toBe(PROGRESS);
    send(null);
    expect(onValue).toHaveBeenLastCalledWith(null, false);
  });

  it('waits for the server before trusting that a receipt is missing', () => {
    const { onValue, onError } = start();
    latest().error(DENIED);
    expect(latest().metadata).toBe(true);
    send(null, true);
    expect(h.listeners).toHaveLength(2);
    send(RECEIPT_DATA);
    expect(onValue).toHaveBeenCalledWith(RECEIPT_DATA, true);
    expect(onError).not.toHaveBeenCalled();
  });

  it('stays on the receipt when only its metadata changes', () => {
    const { onValue } = start();
    latest().error(DENIED);
    send(RECEIPT_DATA, true);
    send({ ...RECEIPT_DATA });
    expect(h.listeners).toHaveLength(2);
    expect(onValue).toHaveBeenCalledTimes(1);
  });

  it('reads the progress again when a reopen removed the receipt first', () => {
    const { onValue, onError } = start();
    latest().error(DENIED);
    send(null);
    expect(latest().path).toBe(PROGRESS);
    send({ round: 1 });
    expect(onValue).toHaveBeenCalledWith({ round: 1 }, true);
    expect(onError).not.toHaveBeenCalled();
  });

  it('reports the refusal when the receipt is still missing after one retry', () => {
    const { onError } = start();
    latest().error(DENIED);
    send(null);
    expect(onError).not.toHaveBeenCalled();
    latest().error(DENIED);
    send(null);
    expect(onError).toHaveBeenCalledWith(DENIED);
    expect(h.listeners).toHaveLength(4);
  });

  it('reports other errors, and leaves an open progress listener alone', () => {
    const { onError, listener } = start();
    listener.recheckResults();
    expect(h.listeners).toHaveLength(1);
    latest().error({ code: 'unavailable' });
    expect(onError).toHaveBeenCalledWith({ code: 'unavailable' });
    expect(h.listeners).toHaveLength(1);
  });
});

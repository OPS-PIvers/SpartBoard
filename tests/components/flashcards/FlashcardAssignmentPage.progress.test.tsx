import '@testing-library/jest-dom';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlashcardProgressAdapter } from '@/components/flashcards/adapters';

const NOW = 1_800_000_000_000;

const h = vi.hoisted(() => ({
  now: 0,
  classIds: ['A'],
  session: null as Record<string, unknown> | null,
  progress: null as Record<string, unknown> | null,
  progressListener: null as ((snap: unknown) => void) | null,
  setDoc: vi.fn((..._args: unknown[]) => Promise.resolve()),
  updateDoc: vi.fn((..._args: unknown[]) => Promise.resolve()),
  callable: vi.fn((..._args: unknown[]) => Promise.resolve({ data: {} })),
  callableNames: [] as string[],
  pointer: null as Record<string, unknown> | null,
  playerCards: [] as unknown[],
}));

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/utils/serverTime', () => ({
  getServerNow: () => h.now,
  syncServerTime: vi.fn(),
}));
vi.mock('@/context/useStudentAuth', () => ({
  useStudentAuth: () => ({ pseudonymUid: 'ps-1', classIds: h.classIds }),
}));
vi.mock('@/hooks/useStudentAssignmentPointer', () => ({
  useStudentAssignmentPointer: () => h.pointer,
}));
vi.mock('firebase/functions', () => ({
  httpsCallable: (_functions: unknown, name: string) => {
    h.callableNames.push(name);
    return (data: unknown) => h.callable(name, data);
  },
}));
vi.mock('@/components/flashcards/FlashcardPlayer', () => ({
  FlashcardPlayer: ({
    adapter,
    cards,
    check,
  }: {
    adapter: FlashcardProgressAdapter;
    cards: unknown;
    check?: { onSubmit: (s: { answerLog: []; flags: [] }) => void };
  }) => {
    h.playerCards.push(cards);
    React.useEffect(
      () => () => {
        void adapter.flush();
      },
      [adapter]
    );
    return (
      <div data-testid="player">
        <span>{JSON.stringify(adapter.load().cards)}</span>
        <button
          type="button"
          onClick={() => {
            adapter.record('c1', true, 1);
          }}
        >
          Mark
        </button>
        <button type="button" onClick={() => void adapter.flush()}>
          Save
        </button>
        <button
          type="button"
          onClick={() => {
            adapter.recordSpeak('c1', true, 90, 1, { e: { n: 1, m: 0, f: 0 } });
          }}
        >
          Speak
        </button>
        <button
          type="button"
          onClick={() => check?.onSubmit({ answerLog: [], flags: [] })}
        >
          Submit
        </button>
      </div>
    );
  },
}));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, ...segs: string[]) => segs.join('/')),
  setDoc: h.setDoc,
  updateDoc: h.updateDoc,
  onSnapshot: vi.fn((path: string, next: (snap: unknown) => void) => {
    if (path.includes('/progress/')) {
      h.progressListener = next;
      next({ exists: () => h.progress !== null, data: () => h.progress });
      return () => undefined;
    }
    next({ exists: () => true, id: 'fc-1', data: () => h.session });
    return () => undefined;
  }),
}));

import { FlashcardAssignmentPage } from '@/components/flashcards/FlashcardAssignmentPage';
import { resetHandOffForTests } from '@/utils/attemptHandOff';

const session = (over: Record<string, unknown> = {}) => ({
  title: 'Numbers',
  kind: 'study',
  status: 'active',
  termLanguage: 'es-ES',
  definitionLanguage: 'en-US',
  teacherUid: 't1',
  classIds: ['A'],
  cards: [{ id: 'c1', term: 'uno', definition: 'one' }],
  ...over,
});

const pushProgress = (next: Record<string, unknown> | null) => {
  h.progress = next;
  act(() => {
    h.progressListener?.({ exists: () => next !== null, data: () => next });
  });
};

const progressWrites = () =>
  h.setDoc.mock.calls.map(([, payload]) => payload as Record<string, unknown>);

beforeEach(() => {
  vi.clearAllMocks();
  h.callableNames = [];
  h.classIds = ['A'];
  h.progress = null;
  h.pointer = null;
  h.playerCards = [];
  h.now = NOW;
  window.history.pushState({}, '', '/flashcards/a/fc-1');
});

describe('FlashcardAssignmentPage tracked progress', () => {
  it("keeps the student's card subset the same array across re-renders", () => {
    h.session = session({
      kind: 'check',
      checkMode: 'write',
      rules: { attemptLimit: 1, sessionOptions: {} },
      cards: [
        { id: 'c1', term: 'uno', definition: 'one' },
        { id: 'c2', term: 'dos', definition: 'two' },
      ],
    });
    h.pointer = { classId: 'A', override: { questionIds: ['c1'] } };
    h.progress = { classId: 'A', lastActiveAt: 1 };
    render(<FlashcardAssignmentPage />);
    const renders = h.playerCards.length;

    pushProgress({ classId: 'A', lastActiveAt: 2 });
    pushProgress({ classId: 'A', lastActiveAt: 3 });

    expect(h.playerCards.length).toBeGreaterThan(renders);
    expect(h.playerCards[0]).toEqual([
      { id: 'c1', term: 'uno', definition: 'one' },
    ]);
    expect(new Set(h.playerCards).size).toBe(1);
  });

  it('drops unsaved work and starts fresh after a teacher reset', async () => {
    h.session = session();
    h.progress = {
      classId: 'A',
      cards: { c1: { s: 2, due: 3, c: 2, w: 0 } },
      starred: ['c1'],
      round: 3,
      studyMs: 90_000,
      modesUsed: ['flashcards', 'test'],
      tests: [{ at: 1, types: ['mc'], count: 1, score: 1 }],
      lastActiveAt: 1,
    };
    render(<FlashcardAssignmentPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark' }));

    pushProgress(null);
    await act(async () => {
      await Promise.resolve();
    });
    expect(h.setDoc).not.toHaveBeenCalled();
    expect(screen.getByTestId('player')).toHaveTextContent('{}');

    fireEvent.click(screen.getByRole('button', { name: 'Mark' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await Promise.resolve();
    });
    expect(progressWrites()).toHaveLength(1);
    expect(progressWrites()[0]).toMatchObject({
      cards: { c1: { s: 1, due: 2, c: 1, w: 0 } },
      starred: [],
      round: 1,
      tests: [],
    });
    expect(progressWrites()[0]?.studyMs).toBeLessThan(90_000);
  });

  it('sends flashcards-mode Check ratings to the server and never writes cards', async () => {
    h.session = session({ kind: 'check', checkMode: 'flashcards' });
    render(<FlashcardAssignmentPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(progressWrites()[0]).not.toHaveProperty('cards');
    expect(h.callableNames).toContain('recordFlashcardCheckRatingsV1');
    expect(h.callable).toHaveBeenCalledWith('recordFlashcardCheckRatingsV1', {
      assignmentId: 'fc-1',
      ratings: [{ cardId: 'c1', correct: true, round: 1 }],
    });
  });

  it('holds the submit while a rating has not reached the server', async () => {
    h.session = session({ kind: 'check', checkMode: 'flashcards' });
    h.callable.mockImplementation((name: unknown) =>
      name === 'recordFlashcardCheckRatingsV1'
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({ data: {} })
    );
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    render(<FlashcardAssignmentPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
      await new Promise((done) => setTimeout(done, 0));
    });
    const names = h.callable.mock.calls.map(([name]) => name);
    expect(names).toContain('recordFlashcardCheckRatingsV1');
    expect(names).not.toContain('submitFlashcardCheckV1');
    consoleError.mockRestore();
    h.callable.mockReset();
    h.callable.mockImplementation(() => Promise.resolve({ data: {} }));
  });

  it('keeps writing cards directly in other Check modes', async () => {
    h.session = session({ kind: 'check', checkMode: 'write' });
    render(<FlashcardAssignmentPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await Promise.resolve();
    });
    expect(progressWrites()[0]).toHaveProperty('cards.c1');
    expect(h.callable).not.toHaveBeenCalled();
  });

  it('closes a Check on screen when its close time passes', () => {
    vi.useFakeTimers();
    try {
      h.session = session({
        kind: 'check',
        checkMode: 'write',
        closeAt: NOW + 1000,
      });
      render(<FlashcardAssignmentPage />);
      expect(screen.getByTestId('player')).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(screen.getByTestId('player')).toBeInTheDocument();
      h.now = NOW + 1000;
      act(() => {
        vi.advanceTimersByTime(600);
      });
      expect(screen.queryByTestId('player')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the class a progress write carries', () => {
  const writtenClass = async () => {
    render(<FlashcardAssignmentPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Mark' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await Promise.resolve();
    });
    return progressWrites()[0]?.classId;
  };

  it.each([
    ['the pointer class', ['A', 'B'], { classId: 'B' }, null, 'B'],
    ['the class already saved', ['A', 'B'], null, { classId: 'B' }, 'B'],
    ['the first session class', ['B', 'A'], null, null, 'A'],
    [
      'a claimed class over a stale pointer',
      ['A'],
      { classId: 'Z' },
      null,
      'A',
    ],
    [
      'a claimed pointer class the session does not list',
      ['Q'],
      { classId: 'Q' },
      null,
      'Q',
    ],
    [
      'a claimed saved class the session does not list',
      ['Q'],
      { classId: 'Z' },
      { classId: 'Q' },
      'Q',
    ],
    ['no class when none is shared', ['Z'], { classId: 'Q' }, null, ''],
  ])('is %s', async (_label, classIds, pointer, progress, expected) => {
    h.classIds = classIds;
    h.session = session({ classIds: ['A', 'B'], classId: 'A' });
    h.pointer = pointer;
    h.progress = progress && {
      cards: {},
      starred: [],
      round: 1,
      studyMs: 0,
      modesUsed: [],
      tests: [],
      lastActiveAt: 1,
      ...progress,
    };
    expect(await writtenClass()).toBe(expected);
  });
});

type Exit = Record<string, unknown>;
const exitWrites = () =>
  h.updateDoc.mock.calls.map(
    ([, payload]) => (payload as { tabExits: Exit[] }).tabExits
  );
const checkWithAwayLimit = () =>
  session({
    kind: 'check',
    checkMode: 'write',
    rules: {
      sessionOptions: {
        tabWarningsEnabled: true,
        tabWarningThreshold: 'off',
        tabAwayLimitSeconds: 30,
        tabAwayAutoSubmit: true,
      },
    },
  });
const baseProgress = (over: Record<string, unknown> = {}) => ({
  classId: 'A',
  cards: {},
  starred: [],
  round: 1,
  studyMs: 0,
  modesUsed: [],
  tests: [],
  lastActiveAt: 1,
  ...over,
});

describe('FlashcardAssignmentPage tab exits', () => {
  let hasFocus = true;
  const leave = async () => {
    hasFocus = false;
    await act(async () => {
      window.dispatchEvent(new Event('blur'));
      await Promise.resolve();
      await Promise.resolve();
    });
  };
  const comeBack = async () => {
    hasFocus = true;
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });
  };

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'Date',
      ],
    });
    vi.setSystemTime(NOW);
    hasFocus = true;
    vi.spyOn(document, 'hasFocus').mockImplementation(() => hasFocus);
    h.session = checkWithAwayLimit();
    h.progress = baseProgress();
  });
  afterEach(() => {
    resetHandOffForTests();
    vi.useRealTimers();
    vi.restoreAllMocks();
    h.updateDoc.mockImplementation(() => Promise.resolve());
    h.setDoc.mockImplementation(() => Promise.resolve());
  });

  it('hands a framed Check off once another tab closes its open exit', async () => {
    render(<FlashcardAssignmentPage />);
    await leave();
    const open = exitWrites()[0]?.[0];
    expect(open).toMatchObject({ attempt: 0 });
    expect(Object.keys(h.updateDoc.mock.calls[0]?.[1] as object)).toEqual([
      'tabExits',
    ]);
    pushProgress({
      ...h.progress,
      tabExits: [{ ...open, durationMs: 5000, outcome: 'returned' }],
    });
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(
      screen.getByRole('dialog', {
        name: 'This activity is open in another tab',
      })
    ).toBeInTheDocument();
    expect(h.callable).not.toHaveBeenCalledWith(
      'submitFlashcardCheckV1',
      expect.anything()
    );
  });

  it('rebuilds the log from the server copy after a refused exit save', async () => {
    const earlier = {
      leftAt: 1,
      attempt: 0,
      returnedAt: 2,
      durationMs: 1,
      outcome: 'returned',
    };
    h.progress = baseProgress({ tabExits: [earlier] });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.updateDoc.mockImplementationOnce(() =>
      Promise.reject(
        Object.assign(new Error('denied'), { code: 'permission-denied' })
      )
    );
    render(<FlashcardAssignmentPage />);
    await leave();
    expect(exitWrites()[0]).toHaveLength(2);
    await comeBack();
    fireEvent.click(screen.getByRole('button', { name: /back/i }));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    await leave();
    expect(exitWrites()).toHaveLength(2);
    const last = exitWrites().at(-1);
    expect(last).toHaveLength(2);
    expect(last?.[0]).toEqual(earlier);
  });

  it('keeps unsaved Speak results when a teacher reset lands after an exit', async () => {
    h.setDoc.mockImplementation((...args: unknown[]) => {
      const exits = (args[1] as { tabExits?: unknown[] }).tabExits;
      return exits && exits.length > 1
        ? Promise.reject(
            Object.assign(new Error('denied'), { code: 'permission-denied' })
          )
        : Promise.resolve();
    });
    render(<FlashcardAssignmentPage />);
    await leave();
    await comeBack();
    expect(exitWrites().length).toBeGreaterThan(0);

    pushProgress(null);
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Speak' }));
    await leave();
    await act(async () => {
      vi.advanceTimersByTime(6000);
      await Promise.resolve();
      await Promise.resolve();
    });
    const sent = progressWrites();
    expect(sent.some((w) => w.speak && Object.hasOwn(w.speak, 'c1'))).toBe(
      true
    );
    const created = sent.find((w) => w.tabExits);
    expect(created?.tabExits).toHaveLength(1);
  });
});

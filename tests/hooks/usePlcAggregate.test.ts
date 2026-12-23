import React from 'react';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { collection, onSnapshot } from 'firebase/firestore';
import { usePlcAggregate, parsePlcAggregate } from '@/hooks/usePlcAggregate';
import { AuthContext } from '@/context/AuthContextValue';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  onSnapshot: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({
  db: { __mock: 'db' },
  isAuthBypass: false,
}));

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'me' } }),
}));

vi.mock('@/context/usePlcContext', () => ({
  usePlcSubcollection: () => null,
}));

const mockCollection = collection as Mock;
const mockOnSnapshot = onSnapshot as Mock;

const PLC_ID = 'plc-1';

function fakeSnap(docs: Array<{ id: string; data: Record<string, unknown> }>) {
  return {
    forEach: (fn: (d: { id: string; data: () => unknown }) => void) => {
      for (const d of docs) fn({ id: d.id, data: () => d.data });
    },
  };
}

function renderWithCapturedSnapshot(
  wrapper?: (props: { children: React.ReactNode }) => React.ReactElement
) {
  let onNext: (snap: unknown) => void = () => undefined;
  let onError: (err: Error) => void = () => undefined;
  mockOnSnapshot.mockImplementation((_ref, next, err) => {
    onNext = next as (snap: unknown) => void;
    onError = err as (e: Error) => void;
    return () => undefined;
  });
  const rendered = renderHook(() => usePlcAggregate(PLC_ID), { wrapper });
  return {
    ...rendered,
    emit: (docs: Array<{ id: string; data: Record<string, unknown> }>) =>
      act(() => onNext(fakeSnap(docs))),
    emitError: (message: string) => act(() => onError(new Error(message))),
  };
}

function ts(millis: number) {
  return { toMillis: () => millis };
}

function validAggregateData(over: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    teacherCount: 2,
    studentCount: 40,
    teamAveragePercent: 78,
    perQuestion: [
      { questionId: 'q1', text: 'Q1', correctPercent: 80, points: 1 },
      { questionId: 'q2', text: 'Q2', correctPercent: 60, points: 2 },
    ],
    perTeacher: [
      {
        teacherUid: 'tA',
        teacherName: 'Teacher A',
        classCount: 2,
        averagePercent: 82,
        studentCount: 22,
      },
    ],
    ranAt: 1718764800000,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCollection.mockImplementation((_db: unknown, ...segs: string[]) =>
    segs.join('/')
  );
});

describe('parsePlcAggregate — tolerant parsing', () => {
  it('carries the Flashcards check kind', () => {
    expect(
      parsePlcAggregate('a', validAggregateData({ kind: 'flashcard-check' }))
        ?.kind
    ).toBe('flashcard-check');
  });

  it('parses a fully valid doc and keys assessmentId off the doc id', () => {
    const parsed = parsePlcAggregate('assess-7', validAggregateData());
    expect(parsed).not.toBeNull();
    expect(parsed?.assessmentId).toBe('assess-7');
    expect(parsed?.schemaVersion).toBe(1);
    expect(parsed?.teacherCount).toBe(2);
    expect(parsed?.studentCount).toBe(40);
    expect(parsed?.teamAveragePercent).toBe(78);
    expect(parsed?.perQuestion).toHaveLength(2);
    expect(parsed?.contributorUids).toEqual(['tA']);
    expect(parsed?.ranAt).toBe(1718764800000);
  });

  it('parses schema 5 score bands and drops a malformed set', () => {
    const bands = [
      { min: 90, max: 100, count: 3 },
      { min: 0, max: 59, count: 1 },
    ];
    expect(
      parsePlcAggregate('a', validAggregateData({ scoreDistribution: bands }))
        ?.scoreDistribution
    ).toEqual(bands);
    const bad = parsePlcAggregate(
      'a',
      validAggregateData({ scoreDistribution: [{ min: 90, count: 'x' }] })
    );
    expect(bad).not.toBeNull();
    expect(bad?.scoreDistribution).toBeUndefined();
  });

  it('prefers the doc id over a (conflicting) stored assessmentId', () => {
    const parsed = parsePlcAggregate(
      'canonical-id',
      validAggregateData({ assessmentId: 'stale-id' })
    );
    expect(parsed?.assessmentId).toBe('canonical-id');
  });

  it('resolves a serverTimestamp()-backed ranAt to millis', () => {
    const parsed = parsePlcAggregate(
      'a',
      validAggregateData({ ranAt: ts(123456) })
    );
    expect(parsed?.ranAt).toBe(123456);
  });

  it('resolves a pending (unresolved) ranAt to 0 — the updating window', () => {
    const parsed = parsePlcAggregate('a', validAggregateData({ ranAt: null }));
    expect(parsed?.ranAt).toBe(0);
  });

  it('never surfaces per-teacher scores or names from a legacy doc', () => {
    const parsed = parsePlcAggregate('a', validAggregateData());
    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain('studentDisplayName');
    expect(parsed).not.toHaveProperty('perTeacher');
    expect(serialized).not.toContain('Teacher A');
    expect(serialized).not.toContain('82');
  });

  it('prefers contributorUids and accepts a doc without perTeacher', () => {
    const data: Record<string, unknown> = validAggregateData({
      contributorUids: ['tB', 'tC'],
    });
    delete data.perTeacher;
    expect(parsePlcAggregate('a', data)?.contributorUids).toEqual(['tB', 'tC']);
  });

  it('parses schema 3 served counts and target rollups', () => {
    const target = {
      targetId: 'target-1',
      kind: 'plc',
      code: 'LT-1',
      label: 'Use evidence',
      questionIds: ['q1'],
      attempted: 8,
      correctPercent: 75,
      lowSample: false,
    };
    const parsed = parsePlcAggregate(
      'a',
      validAggregateData({
        schemaVersion: 3,
        scoredStudentCount: 10,
        linkedSessionCount: 2,
        publishedSessionCount: 1,
        perQuestion: [
          {
            questionId: 'q1',
            text: 'Q1',
            correctPercent: 75,
            points: 1,
            servedCount: 12,
          },
        ],
        perTarget: [target],
        perStandard: [{ ...target, targetId: 'std-1', kind: 'standard' }],
      })
    );
    expect(parsed?.perQuestion[0]?.servedCount).toBe(12);
    expect(parsed?.perTarget).toEqual([target]);
    expect(parsed?.perStandard?.[0]?.targetId).toBe('std-1');
    expect(parsed?.linkedSessionCount).toBe(2);
  });

  it('parses schema 5 point scoring and drops an unknown scoring value', () => {
    const parsed = parsePlcAggregate(
      'a',
      validAggregateData({
        schemaVersion: 5,
        perQuestion: [
          {
            questionId: 'q1',
            text: 'Q1',
            scoring: 'points',
            correctPercent: 75,
            points: 4,
            pointsEarned: 12,
            pointsPossible: 16,
          },
          {
            questionId: 'q2',
            text: 'Q2',
            scoring: 'odd',
            correctPercent: 50,
            points: 1,
          },
        ],
      })
    );
    expect(parsed?.perQuestion[0]).toMatchObject({
      scoring: 'points',
      pointsEarned: 12,
      pointsPossible: 16,
    });
    expect(parsed?.perQuestion[1]?.scoring).toBeUndefined();
  });
});

describe('parsePlcAggregate — rejection of malformed docs', () => {
  it('rejects a non-number schemaVersion', () => {
    expect(
      parsePlcAggregate('a', validAggregateData({ schemaVersion: 'one' }))
    ).toBeNull();
  });
  it('rejects when perQuestion is not an array', () => {
    expect(
      parsePlcAggregate('a', validAggregateData({ perQuestion: {} }))
    ).toBeNull();
  });
  it('rejects the WHOLE doc when a perQuestion entry is malformed', () => {
    expect(
      parsePlcAggregate(
        'a',
        validAggregateData({
          perQuestion: [
            { questionId: 'q1', text: 'Q1', correctPercent: 80, points: 1 },
            { questionId: 'q2', text: 'Q2', correctPercent: 'high', points: 2 },
          ],
        })
      )
    ).toBeNull();
  });
  it('rejects the WHOLE doc when a contributor uid is malformed', () => {
    expect(
      parsePlcAggregate('a', validAggregateData({ contributorUids: ['t', 3] }))
    ).toBeNull();
    expect(
      parsePlcAggregate(
        'a',
        validAggregateData({ perTeacher: [{ name: 'A' }] })
      )
    ).toBeNull();
  });
  it('rejects the WHOLE doc when a target row is malformed', () => {
    expect(
      parsePlcAggregate(
        'a',
        validAggregateData({ schemaVersion: 3, perTarget: [{ targetId: 'x' }] })
      )
    ).toBeNull();
  });
});

describe('usePlcAggregate — listener wiring + selectors', () => {
  it('subscribes to the aggregates subcollection (no orderBy)', () => {
    mockOnSnapshot.mockReturnValue(() => undefined);
    renderHook(() => usePlcAggregate(PLC_ID));
    expect(mockCollection).toHaveBeenCalledWith(
      { __mock: 'db' },
      'plcs',
      PLC_ID,
      'aggregates'
    );
    expect(mockOnSnapshot).toHaveBeenCalledTimes(1);
  });

  it('sorts the list by assessmentId and builds the by-id map', () => {
    const { result, emit } = renderWithCapturedSnapshot();
    emit([
      { id: 'zeta', data: validAggregateData() },
      { id: 'alpha', data: validAggregateData() },
    ]);
    expect(result.current.aggregates.map((a) => a.assessmentId)).toEqual([
      'alpha',
      'zeta',
    ]);
    expect(Object.keys(result.current.aggregatesById).sort()).toEqual([
      'alpha',
      'zeta',
    ]);
    expect(result.current.aggregatesById['alpha']?.assessmentId).toBe('alpha');
    expect(result.current.loading).toBe(false);
  });

  it('leaves out Flashcards check aggregates by default', () => {
    const { result, emit } = renderWithCapturedSnapshot();
    emit([
      { id: 'quiz', data: validAggregateData() },
      { id: 'cards', data: validAggregateData({ kind: 'flashcard-check' }) },
    ]);
    expect(result.current.aggregates.map((a) => a.assessmentId)).toEqual([
      'quiz',
    ]);
    expect(result.current.aggregatesById.cards).toBeUndefined();
  });

  it('hides video aggregates until the preview is on', () => {
    const { result, emit } = renderWithCapturedSnapshot();
    emit([
      { id: 'quiz', data: validAggregateData() },
      { id: 'video', data: validAggregateData({ kind: 'video-activity' }) },
    ]);
    expect(result.current.aggregates.map((a) => a.assessmentId)).toEqual([
      'quiz',
    ]);
    expect(result.current.aggregatesById.video).toBeUndefined();
  });

  it('shows video aggregates with the preview on', () => {
    const value = {
      canAccessFeature: (id: string) => id === 'plc-video-results',
    } as unknown as React.ContextType<typeof AuthContext>;
    const { result, emit } = renderWithCapturedSnapshot(({ children }) =>
      React.createElement(AuthContext.Provider, { value }, children)
    );
    emit([
      { id: 'quiz', data: validAggregateData() },
      { id: 'video', data: validAggregateData({ kind: 'video-activity' }) },
    ]);
    expect(result.current.aggregates.map((a) => a.assessmentId)).toEqual([
      'quiz',
      'video',
    ]);
    expect(result.current.aggregatesById.video?.kind).toBe('video-activity');
  });

  it('drops malformed docs but keeps valid siblings', () => {
    const { result, emit } = renderWithCapturedSnapshot();
    emit([
      { id: 'bad', data: { schemaVersion: 'nope' } },
      { id: 'good', data: validAggregateData() },
    ]);
    expect(result.current.aggregates).toHaveLength(1);
    expect(result.current.aggregates[0]?.assessmentId).toBe('good');
  });

  it('sets error and clears it on recovery', () => {
    const { result, emit, emitError } = renderWithCapturedSnapshot();
    emitError('boom');
    expect(result.current.error?.message).toBe('boom');
    emit([{ id: 'a', data: validAggregateData() }]);
    expect(result.current.error).toBeNull();
    expect(result.current.aggregates).toHaveLength(1);
  });
});

describe('usePlcAggregate — idle path', () => {
  it('stays idle and does not subscribe when plcId is null', () => {
    const { result } = renderHook(() => usePlcAggregate(null));
    expect(result.current.loading).toBe(false);
    expect(result.current.aggregates).toHaveLength(0);
    expect(result.current.aggregatesById).toEqual({});
    expect(mockOnSnapshot).not.toHaveBeenCalled();
  });
});

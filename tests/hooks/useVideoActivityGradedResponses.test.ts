import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { onSnapshot } from 'firebase/firestore';
import {
  useMyGradedVideoActivityResponse,
  useVideoActivityGradedResponses,
} from '@/hooks/useVideoActivityGradedResponses';
import type { VideoActivityResponse, VideoActivitySession } from '@/types';

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, ...path: string[]) => path.join('/')),
  doc: vi.fn((_db: unknown, ...path: string[]) => path.join('/')),
  onSnapshot: vi.fn(),
  deleteField: vi.fn(),
  FieldPath: class {},
  getDoc: vi.fn(),
  runTransaction: vi.fn(),
  writeBatch: vi.fn(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

const grade = { score: 80, attempt: 1, updatedAt: 200 };
const response = {
  studentUid: 'u1',
  completedAt: 100,
  completedAttempts: 1,
  score: null,
  answers: [],
} as unknown as VideoActivityResponse;
const responses = [response];
const listened: string[] = [];
let denied = false;

beforeEach(() => {
  listened.length = 0;
  denied = false;
  vi.mocked(onSnapshot).mockImplementation(((
    path: string,
    next: (snap: unknown) => void,
    error: (err: unknown) => void
  ) => {
    listened.push(path);
    if (denied) error(new Error('permission-denied'));
    else
      next(
        path.split('/').length === 4
          ? { data: () => grade }
          : { docs: [{ id: 'u1', data: () => grade }] }
      );
    return () => undefined;
  }) as unknown as typeof onSnapshot);
});

const session = (scoreVisibility?: string) =>
  ({ id: 's1', scoreVisibility }) as unknown as VideoActivitySession;

const mine = (s: VideoActivitySession, r = response) =>
  renderHook(() => useMyGradedVideoActivityResponse(s, r, 'u1')).result.current;

describe('useVideoActivityGradedResponses', () => {
  it('merges the grade docs into teacher responses', () => {
    const { result } = renderHook(() =>
      useVideoActivityGradedResponses('s1', responses)
    );
    expect(result.current[0].score).toBe(80);
    expect(listened).toEqual(['video_activity_sessions/s1/grades']);
  });

  it('keeps the responses when the grade docs cannot be read', () => {
    denied = true;
    const { result } = renderHook(() =>
      useVideoActivityGradedResponses('s1', responses)
    );
    expect(result.current).toBe(responses);
  });
});

describe('useMyGradedVideoActivityResponse', () => {
  it('reads the grade doc once results are published', () => {
    expect(mine(session('score-only'))?.score).toBe(80);
    expect(listened).toEqual(['video_activity_sessions/s1/grades/u1']);
  });

  it('does not read before publication or when hidden from the student', () => {
    expect(mine(session())).toBe(response);
    expect(mine(session('none'))).toBe(response);
    const hidden = {
      ...response,
      resultsOverride: { mode: 'hidden' as const, publishedAt: 1 },
    };
    expect(mine(session('score-only'), hidden)).toBe(hidden);
    expect(listened).toEqual([]);
  });

  it('keeps the response when the read is denied', () => {
    denied = true;
    expect(mine(session('score-only'))).toBe(response);
  });
});

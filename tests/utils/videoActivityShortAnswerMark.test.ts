import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VideoActivityResponse, WrittenAnswerGrade } from '@/types';
import {
  clearShortAnswerMark,
  saveShortAnswerMark,
} from '@/utils/videoActivityShortAnswerMark';

const docs = new Map<string, Record<string, unknown>>();
const unreadable = new Set<string>();
const writes: unknown[][] = [];
const DELETE = { __delete: true };

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => {
  const snap = (path: string) => ({
    exists: () => docs.has(path),
    data: () => docs.get(path),
  });
  const writer = () => ({
    update: (path: string, field: { joined: string }, value: unknown) =>
      writes.push(['update', path, field.joined, value]),
    set: (path: string, data: unknown, options?: unknown) =>
      writes.push(['set', path, data, options]),
  });
  return {
    doc: (_db: unknown, ...path: string[]) => path.join('/'),
    getDoc: (path: string) =>
      unreadable.has(path)
        ? Promise.reject(new Error('unavailable'))
        : Promise.resolve(snap(path)),
    deleteField: () => DELETE,
    FieldPath: class {
      joined: string;
      constructor(...parts: string[]) {
        this.joined = parts.join('.');
      }
    },
    writeBatch: () => ({ ...writer(), commit: () => Promise.resolve() }),
    runTransaction: (_db: unknown, fn: (tx: unknown) => Promise<unknown>) =>
      fn({ ...writer(), get: (path: string) => Promise.resolve(snap(path)) }),
  };
});

const RESPONSE = 'video_activity_sessions/s1/responses/r1';
const GRADE = 'video_activity_sessions/s1/grades/r1';
const mark: WrittenAnswerGrade = {
  pointsAwarded: 2,
  gradedAt: 1,
  gradedBy: 't',
};
const response = {
  completedAt: 500,
  completedAttempts: 1,
  answers: [],
} as unknown as VideoActivityResponse;

beforeEach(() => {
  docs.clear();
  unreadable.clear();
  writes.length = 0;
  docs.set(RESPONSE, { ...response });
  vi.spyOn(Date, 'now').mockReturnValue(1000);
});

describe('VA short-answer mark with responses published', () => {
  const shown = 'score-and-responses';

  it('writes the same mark to the response and the grade doc', async () => {
    await saveShortAnswerMark('s1', 'r1', 'q1', mark, response, shown);
    expect(writes).toEqual([
      ['update', RESPONSE, 'grading.q1', mark],
      [
        'set',
        GRADE,
        { grading: { q1: mark }, attempt: 1, updatedAt: 1000 },
        { merge: true },
      ],
    ]);
  });

  it('clears the mark from both', async () => {
    await clearShortAnswerMark('s1', 'r1', 'q1', response, shown);
    expect(writes).toEqual([
      ['update', RESPONSE, 'grading.q1', DELETE],
      [
        'set',
        GRADE,
        { grading: { q1: DELETE }, attempt: 1, updatedAt: 1000 },
        { merge: true },
      ],
    ]);
  });

  it('replaces a grade doc left from an earlier attempt', async () => {
    docs.set(GRADE, { score: 10, attempt: 0, updatedAt: 900 });
    await saveShortAnswerMark('s1', 'r1', 'q1', mark, response, shown);
    expect(writes[1]).toEqual([
      'set',
      GRADE,
      { grading: { q1: mark }, attempt: 1, updatedAt: 1000 },
      undefined,
    ]);
  });

  it('replaces the grade doc rather than merging during a retake', async () => {
    docs.set(RESPONSE, { ...response, completedAt: null });
    docs.set(GRADE, { score: 10, attempt: 1, updatedAt: 900 });
    await saveShortAnswerMark('s1', 'r1', 'q1', mark, response, shown);
    expect(writes[1]).toEqual([
      'set',
      GRADE,
      { grading: { q1: mark }, attempt: 1, updatedAt: 1000 },
      undefined,
    ]);
  });
});

describe('VA short-answer mark before responses are published', () => {
  it('writes the response only', async () => {
    await saveShortAnswerMark('s1', 'r1', 'q1', mark, response, 'score-only');
    expect(writes).toEqual([['update', RESPONSE, 'grading.q1', mark]]);
  });

  it('fails the clear when the grade doc cannot be read', async () => {
    unreadable.add(GRADE);
    await expect(
      clearShortAnswerMark('s1', 'r1', 'q1', response, undefined)
    ).rejects.toThrow('unavailable');
    expect(writes).toEqual([]);
  });

  it('removes an already published mark when cleared', async () => {
    docs.set(GRADE, { grading: { q1: mark }, attempt: 1, updatedAt: 900 });
    await clearShortAnswerMark('s1', 'r1', 'q1', response, undefined);
    expect(writes).toEqual([
      ['update', RESPONSE, 'grading.q1', DELETE],
      ['update', GRADE, 'grading.q1', DELETE],
    ]);
  });
});

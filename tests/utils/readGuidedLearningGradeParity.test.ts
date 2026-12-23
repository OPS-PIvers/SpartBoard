import { describe, expect, it } from 'vitest';
import { readGuidedLearningGrade as client } from '@/utils/readGuidedLearningGrade';
import { readGuidedLearningGrade as server } from '@/functions/src/readGuidedLearningGrade';

const answers = [{ stepId: 's1', answer: 'a', isCorrect: null }];
const responses: Record<string, unknown>[] = [
  { completedAt: 100, score: null, answers },
  { completedAt: 100, answers },
  { completedAt: 100, score: 80, answers },
  { completedAt: null, score: null, answers },
  { completedAt: 100, turnIn: { at: 60_000 }, score: null, answers },
  { completedAt: 90_000, turnIn: { at: 100 }, score: null, answers },
  { completedAt: { toMillis: () => 100 }, score: null, answers },
];
const grades = [
  null,
  undefined,
  {},
  { attempt: 0, score: 80, updatedAt: 200 },
  { attempt: 1, score: 80, updatedAt: 200 },
  { attempt: 0, score: Number.NaN, updatedAt: 200 },
  { attempt: 0, score: 80, updatedAt: -60_000 },
];

describe('readGuidedLearningGrade parity', () => {
  it('client and server read the same grade', () => {
    for (const r of responses)
      for (const g of grades) expect(server(r, g)).toEqual(client(r, g));
  });

  it('drops the grade after a reopen and resubmit keeps the old turn-in', () => {
    const resubmitted = responses[5];
    const before = { attempt: 0, score: 80, updatedAt: 200 };
    const after = { attempt: 0, score: 90, updatedAt: 90_000 };
    for (const read of [client, server]) {
      expect(read(resubmitted, before)).toBe(resubmitted);
      expect(read(resubmitted, after)).toEqual({ ...resubmitted, score: 90 });
    }
  });

  it('accepts a Timestamp completedAt', () => {
    const stamped = responses[6];
    expect(client(stamped, grades[3])).toEqual({ ...stamped, score: 80 });
  });

  it('fills a missing score from a current grade doc only', () => {
    const [response, , stored, unfinished, turnedInLater] = responses;
    const grade = grades[3];
    expect(client(response, grade)).toEqual({ ...response, score: 80 });
    expect(client(stored, { attempt: 0, score: 10, updatedAt: 200 })).toBe(
      stored
    );
    expect(client(response, grades[4])).toBe(response);
    expect(client(response, grades[6])).toBe(response);
    expect(client(unfinished, grade)).toBe(unfinished);
    expect(client(turnedInLater, grade)).toBe(turnedInLater);
  });
});

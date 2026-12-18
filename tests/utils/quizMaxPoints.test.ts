import { describe, it, expect } from 'vitest';
import { quizMaxPoints, dedupeQuestionsById } from '@/utils/quizMaxPoints';
import type { QuizQuestion } from '@/types';

let _qCounter = 0;
const q = (points?: number): QuizQuestion =>
  ({ id: `q-${++_qCounter}`, points }) as unknown as QuizQuestion;

describe('quizMaxPoints', () => {
  it('sums per-question points', () => {
    expect(quizMaxPoints([q(2), q(3), q(5)])).toBe(10);
  });

  it('defaults a missing/undefined points to 1', () => {
    expect(quizMaxPoints([q(), q(), q(4)])).toBe(6);
  });

  it('falls back to 100 when there are no questions', () => {
    expect(quizMaxPoints([])).toBe(100);
  });

  it('falls back to 100 when the summed points are 0', () => {
    expect(quizMaxPoints([q(0), q(0)])).toBe(100);
  });

  it('deduplicates questions by id — Drive-sync duplicate guard', () => {
    const dupQuestion: QuizQuestion = {
      id: 'q-dup',
      type: 'MC',
      points: 10,
    } as unknown as QuizQuestion;
    expect(quizMaxPoints([dupQuestion, dupQuestion])).toBe(10);
  });

  it('deduplicates mixed unique and duplicate questions', () => {
    const dup: QuizQuestion = {
      id: 'dup',
      type: 'MC',
      points: 5,
    } as unknown as QuizQuestion;
    const unique: QuizQuestion = {
      id: 'unique',
      type: 'MC',
      points: 3,
    } as unknown as QuizQuestion;
    expect(quizMaxPoints([dup, dup, unique])).toBe(8);
  });
});

describe('dedupeQuestionsById', () => {
  it('keeps the first occurrence and drops later duplicates by id', () => {
    const first = q();
    const dup = { ...first, points: 99 };
    const unique = q();
    expect(dedupeQuestionsById([first, dup, unique])).toEqual([first, unique]);
  });

  it('returns an equivalent array when there are no duplicates', () => {
    const list = [q(), q(), q()];
    expect(dedupeQuestionsById(list)).toEqual(list);
  });

  it('returns an empty array for an empty input', () => {
    expect(dedupeQuestionsById([])).toEqual([]);
  });
});

describe('quizMaxPoints with bank slots', () => {
  const pool = (n: number, prefix: string): QuizQuestion[] =>
    Array.from(
      { length: n },
      (_, i) => ({ id: `${prefix}-${i}`, points: 1 }) as unknown as QuizQuestion
    );

  it('counts only the questions a student draws, not the whole pool', () => {
    const questions = pool(26, 'vocab');
    const slots = [
      {
        count: 10,
        points: 1,
        poolQuestionIds: questions.map((x) => x.id),
      },
    ];
    expect(quizMaxPoints(questions, undefined, slots)).toBe(10);
  });

  it('adds fixed questions to the draw and uses the slot points', () => {
    const fixed = [q(2), q(3)];
    const drawn = pool(8, 'bank');
    const slots = [
      { count: 4, points: 2, poolQuestionIds: drawn.map((x) => x.id) },
    ];
    expect(quizMaxPoints([...fixed, ...drawn], undefined, slots)).toBe(13);
  });

  it('caps a draw at the pool size', () => {
    const drawn = pool(3, 'small');
    const slots = [
      { count: 10, points: 1, poolQuestionIds: drawn.map((x) => x.id) },
    ];
    expect(quizMaxPoints(drawn, undefined, slots)).toBe(3);
  });

  it('applies a choose-N section to the drawn questions', () => {
    const drawn = pool(20, 'sec');
    const ids = drawn.map((x) => x.id);
    const slots = [{ count: 10, points: 1, poolQuestionIds: ids }];
    const sections = [
      { id: 's1', title: 'Part 1', chooseCount: 5, questionIds: ids },
    ];
    expect(quizMaxPoints(drawn, sections, slots)).toBe(5);
  });
});

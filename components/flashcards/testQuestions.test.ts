import { describe, expect, it } from 'vitest';
import type { FlashcardCard } from '@/types';
import {
  buildQuestions,
  matchingBlockSizes,
  matchingPairCount,
  questionSpan,
} from './testQuestions';

const deck = (size: number): FlashcardCard[] =>
  Array.from({ length: size }, (_, index) => ({
    id: `c${index}`,
    term: `term ${index}`,
    definition: `def ${index}`,
  }));

describe('matching blocks', () => {
  it('splits pairs into blocks of 4 to 6', () => {
    expect(matchingBlockSizes(0)).toEqual([]);
    expect(matchingBlockSizes(4)).toEqual([4]);
    expect(matchingBlockSizes(6)).toEqual([6]);
    expect(matchingBlockSizes(8)).toEqual([4, 4]);
    expect(matchingBlockSizes(13)).toEqual([5, 4, 4]);
    for (let pairs = 8; pairs <= 60; pairs += 1) {
      for (const size of matchingBlockSizes(pairs)) {
        expect(size).toBeGreaterThanOrEqual(4);
        expect(size).toBeLessThanOrEqual(6);
      }
    }
  });

  it('gives matching its share of a mixed test, never fewer than 4 pairs', () => {
    expect(matchingPairCount(10, ['mc', 'fib'])).toBe(0);
    expect(matchingPairCount(3, ['matching'])).toBe(0);
    expect(matchingPairCount(10, ['matching'])).toBe(10);
    expect(matchingPairCount(5, ['mc', 'matching'])).toBe(4);
    expect(matchingPairCount(15, ['mc', 'fib', 'matching'])).toBe(5);
    expect(matchingPairCount(14, ['mc', 'matching'])).toBe(6);
  });

  it('keeps the old question order when matching is off', () => {
    const questions = buildQuestions(
      deck(9),
      'term',
      ['mc', 'fib'],
      'all',
      's'
    );
    expect(questions.map((question) => question.type)).toEqual([
      'mc',
      'fib',
      'mc',
      'fib',
      'mc',
      'fib',
      'mc',
      'fib',
      'mc',
    ]);
  });

  it('puts matching blocks last with only their own answers', () => {
    const questions = buildQuestions(
      deck(12),
      'term',
      ['fib', 'matching'],
      'all',
      's'
    );
    expect(questions.slice(0, 6).every((q) => q.type === 'fib')).toBe(true);
    const matching = questions.slice(6);
    expect(matching.every((q) => q.type === 'matching')).toBe(true);
    expect(new Set(matching.map((q) => q.blockId)).size).toBe(1);
    expect([...matching[0].options].sort()).toEqual(
      matching.map((q) => q.card.definition).sort()
    );
    expect(questionSpan(questions, 8)).toEqual({ start: 6, end: 12 });
    expect(questionSpan(questions, 2)).toEqual({ start: 2, end: 3 });
  });
});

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
  it('splits pairs into blocks of 4 to 6 and never forms a smaller block', () => {
    expect(matchingBlockSizes(0)).toEqual([]);
    expect(matchingBlockSizes(3)).toEqual([]);
    expect(matchingBlockSizes(4)).toEqual([4]);
    expect(matchingBlockSizes(6)).toEqual([6]);
    expect(matchingBlockSizes(7)).toEqual([6]);
    expect(matchingBlockSizes(8)).toEqual([4, 4]);
    expect(matchingBlockSizes(13)).toEqual([5, 4, 4]);
    for (let pairs = 4; pairs <= 60; pairs += 1) {
      const sizes = matchingBlockSizes(pairs);
      for (const size of sizes) {
        expect(size).toBeGreaterThanOrEqual(4);
        expect(size).toBeLessThanOrEqual(6);
      }
      const used = sizes.reduce((sum, size) => sum + size, 0);
      expect(used).toBe(pairs === 7 ? 6 : pairs);
    }
  });

  it('gives matching its share of a mixed test, never fewer than 4 pairs', () => {
    expect(matchingPairCount(10, ['mc', 'fib'])).toBe(0);
    expect(matchingPairCount(3, ['matching'])).toBe(0);
    expect(matchingPairCount(10, ['matching'])).toBe(10);
    expect(matchingPairCount(7, ['matching'])).toBe(6);
    expect(matchingPairCount(5, ['mc', 'matching'])).toBe(4);
    expect(matchingPairCount(15, ['mc', 'fib', 'matching'])).toBe(5);
    expect(matchingPairCount(14, ['mc', 'matching'])).toBe(6);
  });

  it('gives a pair that cannot join a block to fill in the blank', () => {
    for (let size = 4; size <= 12; size += 1) {
      const questions = buildQuestions(
        deck(size),
        'term',
        ['matching'],
        'all',
        's'
      );
      expect(questions).toHaveLength(size);
      const blocks = new Map<string, number>();
      for (const question of questions) {
        if (question.blockId)
          blocks.set(question.blockId, (blocks.get(question.blockId) ?? 0) + 1);
      }
      for (const pairs of blocks.values()) {
        expect(pairs).toBeGreaterThanOrEqual(4);
        expect(pairs).toBeLessThanOrEqual(6);
      }
      const singles = questions.filter((question) => !question.blockId);
      expect(singles.every((question) => question.type === 'fib')).toBe(true);
      expect(singles).toHaveLength(size === 7 ? 1 : 0);
    }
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

  it('builds only the locked types, plus fill in the blank for a matching leftover', () => {
    for (let size = 4; size <= 20; size += 1) {
      for (const count of [5, 7, 11, 'all'] as const) {
        const onlyMatching = buildQuestions(
          deck(size),
          'term',
          ['matching'],
          count,
          's'
        );
        expect(
          onlyMatching.every((q) => q.type === 'matching' || q.type === 'fib')
        ).toBe(true);
        const mixed = buildQuestions(
          deck(size),
          'term',
          ['mc', 'matching'],
          count,
          's'
        );
        expect(
          mixed.every((q) => q.type === 'matching' || q.type === 'mc')
        ).toBe(true);
      }
    }
  });
});

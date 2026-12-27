import { describe, expect, it } from 'vitest';
import type { QuizSessionBankSlot } from '@/types';
import { dealFromRotation, servedVersionLabels } from './quizBalancedDeal';

const slot = (
  over: Partial<QuizSessionBankSlot> = {}
): QuizSessionBankSlot => ({
  id: 's1',
  count: 1,
  points: 10,
  poolQuestionIds: ['va', 'vb'],
  position: 1,
  dealing: 'balanced',
  ...over,
});

describe('dealFromRotation', () => {
  it('alternates versions as the counter advances', () => {
    const pool = ['va', 'vb', 'vc'];
    const dealt = [0, 1, 2, 3, 4, 5].map(
      (n) => dealFromRotation(pool, 1, n, new Set())[0]
    );
    expect(dealt).toEqual(['va', 'vb', 'vc', 'va', 'vb', 'vc']);
  });

  it('splits a class evenly', () => {
    const counts = new Map<string, number>();
    for (let n = 0; n < 25; n++) {
      const [id] = dealFromRotation(['va', 'vb'], 1, n, new Set());
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    expect(counts.get('va')).toBe(13);
    expect(counts.get('vb')).toBe(12);
  });

  it('skips a version the student already had', () => {
    expect(dealFromRotation(['va', 'vb'], 1, 0, new Set(['va']))).toEqual([
      'vb',
    ]);
  });

  it('reuses seen versions only when none are left', () => {
    expect(dealFromRotation(['va', 'vb'], 1, 1, new Set(['va', 'vb']))).toEqual(
      ['vb']
    );
  });

  it('deals count questions without repeats', () => {
    const ids = dealFromRotation(['a', 'b', 'c', 'd'], 3, 1, new Set());
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
  });
});

describe('helpers', () => {
  it('labels the served version by bank order', () => {
    expect(servedVersionLabels([slot()], ['q1', 'vb', 'q2'])).toEqual([
      'Version B',
    ]);
    expect(
      servedVersionLabels([slot({ dealing: undefined })], ['q1', 'vb'])
    ).toEqual([]);
  });
});

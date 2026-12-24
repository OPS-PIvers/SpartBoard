import { describe, it, expect } from 'vitest';
import { deleteField } from 'firebase/firestore';
import { retakeKeyStrip } from './useQuizSession';

describe('retakeKeyStrip', () => {
  it('deletes the published key on the response and its override', () => {
    const patch = retakeKeyStrip({
      revealedAnswers: { q1: 'A' },
      revealedExplanations: { q1: { explanation: 'Because' } },
      resultsOverride: {
        mode: 'shown',
        visibility: 'score-responses-and-answers',
        publishedAt: 1,
        revealedAnswers: { q1: 'A' },
        revealedRubricExamples: { q1: { c1: ['Example'] } },
      },
    });
    expect(Object.keys(patch).sort()).toEqual([
      'resultsOverride.revealedAnswers',
      'resultsOverride.revealedRubricExamples',
      'revealedAnswers',
      'revealedExplanations',
    ]);
    expect(patch.revealedAnswers.isEqual(deleteField())).toBe(true);
  });

  it('deletes the previous attempt grades and picks', () => {
    const patch = retakeKeyStrip({
      grading: { q1: { pointsAwarded: 2, gradedBy: 't1', gradedAt: 1 } },
      countedChoices: { attempt: 1, bySection: { s1: ['q2'] } },
    });
    expect(Object.keys(patch).sort()).toEqual(['countedChoices', 'grading']);
    expect(patch.grading.isEqual(deleteField())).toBe(true);
    expect(patch.countedChoices.isEqual(deleteField())).toBe(true);
  });

  it('deletes the previous attempt added time', () => {
    const patch = retakeKeyStrip({ supportRun: { extraMs: 300_000 } });
    expect(Object.keys(patch)).toEqual(['supportRun']);
    expect(patch.supportRun.isEqual(deleteField())).toBe(true);
  });

  it('writes nothing when no key was published', () => {
    expect(
      retakeKeyStrip({ resultsOverride: { mode: 'hidden', publishedAt: 1 } })
    ).toEqual({});
  });
});

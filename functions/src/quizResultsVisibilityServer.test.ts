import { describe, expect, it } from 'vitest';
import { resolveServerResultsVisibility } from './quizResultsVisibilityServer';

const marked = {
  status: 'completed',
  score: 50,
  answers: [{ questionId: 'q1', answer: 'A', isCorrect: false }],
};

describe('resolveServerResultsVisibility on submit', () => {
  it('shows the score alone without right or wrong on submit', () => {
    expect(
      resolveServerResultsVisibility({ showScoreOnSubmit: true }, marked, 1)
        .visibility
    ).toBe('score-only');
  });

  it('shows responses when right or wrong on submit is on and the attempt is marked', () => {
    const session = { showScoreOnSubmit: true, showRightWrongOnSubmit: true };
    expect(resolveServerResultsVisibility(session, marked, 1).visibility).toBe(
      'score-and-responses'
    );
    expect(
      resolveServerResultsVisibility(
        session,
        { ...marked, answers: [{ questionId: 'q1', answer: 'A' }] },
        1
      ).visibility
    ).toBe('score-only');
    expect(
      resolveServerResultsVisibility(
        { showRightWrongOnSubmit: true },
        marked,
        1
      ).visibility
    ).toBe('none');
  });
});

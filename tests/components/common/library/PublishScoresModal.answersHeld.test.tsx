import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PublishScoresModal } from '@/components/common/library/PublishScoresModal';

const LINE =
  'Students with attempts left see correct answers after their last attempt or when the quiz ends.';

const open = (loadAnswersHeld?: () => Promise<boolean>) =>
  render(
    <PublishScoresModal
      assignmentTitle="Quiz"
      currentVisibility={undefined}
      onClose={() => undefined}
      onConfirm={() => undefined}
      loadAnswersHeld={loadAnswersHeld}
    />
  );

describe('PublishScoresModal answers line', () => {
  it('describes the answers level when a student has an attempt left', async () => {
    open(() => Promise.resolve(true));
    await screen.findByText(LINE);
    expect(
      screen.getByRole('radio', { name: 'Score, Responses, & Answers' })
    ).toHaveAccessibleDescription(LINE);
    expect(
      screen.getByRole('radio', { name: 'Score & Responses' })
    ).not.toHaveAccessibleDescription();
  });

  it.each([
    ['no student has one', () => Promise.resolve(false)],
    ['the check fails', () => Promise.reject(new Error('offline'))],
    ['the caller has no check', undefined],
  ])('stays hidden when %s', async (_name, load) => {
    open(load);
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByText(LINE)).toBeNull();
  });
});

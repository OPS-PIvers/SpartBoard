import React, { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_FLASHCARD_ASSIGN_FORM } from '@/components/widgets/Flashcards/utils/flashcardAssign';
import { FlashcardsCheckStep } from './FlashcardsCheckStep';
import {
  formatFlashcardsModeValue,
  type FlashcardsCheckValue,
} from './flashcardsCheckValue';

const { collectSubmission: _omit, ...DEFAULTS } = DEFAULT_FLASHCARD_ASSIGN_FORM;

let latest: FlashcardsCheckValue = DEFAULTS;
const record = (value: FlashcardsCheckValue): void => {
  latest = value;
};
const Harness: React.FC<{
  initial?: Partial<FlashcardsCheckValue>;
  cardCount?: number;
  termOnly?: boolean;
  matchingAvailable?: boolean;
}> = ({ initial, cardCount = 24, termOnly, matchingAvailable }) => {
  const [value, setValue] = useState<FlashcardsCheckValue>({
    ...DEFAULTS,
    ...initial,
  });
  return (
    <FlashcardsCheckStep
      value={value}
      onChange={(next) => {
        record(next);
        setValue(next);
      }}
      cardCount={cardCount}
      termOnly={termOnly}
      matchingAvailable={matchingAvailable}
    />
  );
};

describe('formatFlashcardsModeValue', () => {
  it('reads the mode, Speak included', () => {
    expect(formatFlashcardsModeValue(DEFAULTS)).toBe('Flashcards');
    expect(formatFlashcardsModeValue({ ...DEFAULTS, checkMode: 'test' })).toBe(
      'Test'
    );
    expect(formatFlashcardsModeValue({ ...DEFAULTS, checkMode: 'speak' })).toBe(
      'Speak'
    );
  });
});

describe('FlashcardsCheckStep', () => {
  it('leaves out Write and Test when cards have no definition', () => {
    render(<Harness termOnly />);
    expect(screen.getByRole('radio', { name: 'Flashcards' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Write' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Test' })).toBeNull();
  });

  it('shows mastery only in Flashcards mode and strict only outside it', () => {
    render(<Harness />);
    expect(screen.getByLabelText('Correct in a row to master')).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Strict mode' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Write' }));
    expect(latest.checkMode).toBe('write');
    expect(screen.queryByLabelText('Correct in a row to master')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Strict mode' }));
    expect(latest.strict).toBe(true);
  });

  it('keeps mastery between 2 and 4', () => {
    render(<Harness />);
    const input = screen.getByLabelText('Correct in a row to master');
    fireEvent.change(input, { target: { value: '4' } });
    expect(latest.masteryThreshold).toBe(4);
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.change(input, { target: { value: '1' } });
    expect(latest.masteryThreshold).toBe(4);
  });

  it('edits test question types', () => {
    render(<Harness initial={{ checkMode: 'test' }} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Multiple choice' }));
    expect(latest.testTypes).toEqual(['fib']);
    fireEvent.click(screen.getByRole('switch', { name: 'Fill in the blank' }));
    expect(screen.getByRole('alert').textContent).toBe(
      'Choose at least one question type.'
    );
  });

  it('disables multiple choice under 4 cards', () => {
    render(<Harness initial={{ checkMode: 'test' }} cardCount={3} />);
    const mc = screen.getByRole('switch', { name: 'Multiple choice' });
    expect(mc.getAttribute('aria-checked')).toBe('false');
    expect((mc as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers matching only with the preview on, and not under 4 cards', () => {
    const { unmount } = render(<Harness initial={{ checkMode: 'test' }} />);
    expect(screen.queryByRole('switch', { name: 'Matching' })).toBeNull();
    unmount();
    render(<Harness initial={{ checkMode: 'test' }} matchingAvailable />);
    fireEvent.click(screen.getByRole('switch', { name: 'Matching' }));
    expect(latest.testTypes).toEqual(['mc', 'fib', 'matching']);
  });

  it('disables matching under 4 cards', () => {
    render(
      <Harness
        initial={{ checkMode: 'test', testTypes: ['matching'] }}
        cardCount={3}
        matchingAvailable
      />
    );
    const matching = screen.getByRole('switch', { name: 'Matching' });
    expect(matching.getAttribute('aria-checked')).toBe('false');
    expect((matching as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe(
      'Choose at least one question type.'
    );
  });
});

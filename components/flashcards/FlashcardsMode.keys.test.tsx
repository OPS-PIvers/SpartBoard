import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FlashcardCard } from '@/types';
import { FlashcardsMode } from './FlashcardsMode';

const cards: FlashcardCard[] = [
  { id: 'one', term: 'uno', definition: 'one' },
  { id: 'two', term: 'dos', definition: 'two' },
];

const setup = () => {
  const onRecord = vi.fn();
  const onStar = vi.fn();
  render(
    <FlashcardsMode
      cards={cards}
      round={1}
      showFirst="term"
      starred={[]}
      showMarks
      dark={false}
      onRecord={onRecord}
      onStar={onStar}
      onNextRound={vi.fn()}
    />
  );
  return { onRecord, onStar };
};

describe('FlashcardsMode keys', () => {
  it('stops recording marks once the round summary is showing', () => {
    const { onRecord, onStar } = setup();
    fireEvent.keyDown(document.body, { key: 'ArrowUp' });
    fireEvent.keyDown(document.body, { key: 'ArrowUp' });
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    fireEvent.keyDown(document.body, { key: 's' });
    expect(onRecord.mock.calls).toEqual([
      ['one', true],
      ['two', true],
    ]);
    expect(onStar).not.toHaveBeenCalled();
  });

  it('marks one card when the key is held down', () => {
    const { onRecord } = setup();
    fireEvent.keyDown(document.body, { key: 'ArrowUp' });
    fireEvent.keyDown(document.body, { key: 'ArrowUp', repeat: true });
    expect(onRecord).toHaveBeenCalledTimes(1);
  });
});

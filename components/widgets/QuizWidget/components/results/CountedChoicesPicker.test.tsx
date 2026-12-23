import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CountedChoicesPicker } from './CountedChoicesPicker';

const open = () => {
  render(
    <CountedChoicesPicker
      sectionId="s1"
      sectionTitle="Short answer"
      count={2}
      options={[1, 2, 3].map((number) => ({
        questionId: `q${number}`,
        number,
        text: `Question ${number}`,
      }))}
      counted={['q1', 'q2']}
      teacherPicked={false}
      onSave={vi.fn().mockResolvedValue(undefined)}
    />
  );
  const trigger = screen.getByRole('button', {
    name: 'Answers that count in Short answer',
  });
  fireEvent.click(trigger);
  return trigger;
};

describe('CountedChoicesPicker keyboard', () => {
  it('moves into the menu and between the rows that can be picked', () => {
    open();
    const rows = screen.getAllByRole('menuitemcheckbox');
    expect(document.activeElement).toBe(rows[0]);
    fireEvent.keyDown(rows[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rows[1]);
    fireEvent.keyDown(rows[1], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rows[0]);
  });

  it.each(['Escape', 'Tab'])('returns to the trigger on %s', (key) => {
    const trigger = open();
    fireEvent.keyDown(screen.getAllByRole('menuitemcheckbox')[0], { key });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

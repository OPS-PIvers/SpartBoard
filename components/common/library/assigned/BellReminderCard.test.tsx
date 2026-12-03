import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BellReminderCard } from './BellReminderCard';
import type { BellCard, BellEntry } from './bellReminder';

const entry = (title: string): BellEntry => ({
  sourceKey: `quiz:${title}`,
  kind: 'quiz',
  id: title,
  title,
  classKey: 'P2',
  classLabel: 'Period 2',
  dismissKey: title,
});
const card = (titles: string[]): BellCard => ({
  kind: 'bell',
  classLabel: 'Period 2',
  entries: titles.map(entry),
  sinceYesterday: false,
});

describe('BellReminderCard', () => {
  it('closes only the ticked assignments (B1)', () => {
    const onPrimary = vi.fn<(entries: BellEntry[]) => void>();
    render(
      <BellReminderCard
        card={card(['Cells Quiz', 'Vocab'])}
        onPrimary={onPrimary}
        onSecondary={vi.fn()}
      />
    );
    expect(screen.getByRole('status')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Vocab'));
    fireEvent.click(screen.getByRole('button', { name: 'Close for Period 2' }));
    expect(onPrimary.mock.calls[0][0].map((e: BellEntry) => e.title)).toEqual([
      'Cells Quiz',
    ]);
  });

  it('names a single assignment with no ticks and keeps it open (B2)', () => {
    const onSecondary = vi.fn();
    render(
      <BellReminderCard
        card={card(['Cells Quiz'])}
        onPrimary={vi.fn()}
        onSecondary={onSecondary}
      />
    );
    expect(
      screen.getByText('Cells Quiz is still open for Period 2.')
    ).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Keep open' }));
    expect(onSecondary).toHaveBeenCalled();
  });
});

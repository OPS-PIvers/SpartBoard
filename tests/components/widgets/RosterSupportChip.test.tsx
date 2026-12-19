import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  RosterRowMenu,
  RosterSupportChip,
} from '@/components/widgets/QuizWidget/components/monitor/RosterParts';

describe('RosterSupportChip', () => {
  it('names the action and the Support staff member', () => {
    render(
      <RosterSupportChip
        mark={{ action: 'reopen', at: 1_700_000_000_000, byName: 'Kim Lee' }}
      />
    );
    expect(screen.getByText('Reopened by Kim Lee')).toBeTruthy();
  });

  it('renders nothing for a row without a mark or with an unknown action', () => {
    const { container, rerender } = render(<RosterSupportChip mark={null} />);
    expect(container.textContent).toBe('');
    rerender(
      <RosterSupportChip
        mark={{ action: 'later' as 'reopen', at: 1, byName: 'Kim Lee' }}
      />
    );
    expect(container.textContent).toBe('');
  });
});

describe('RosterRowMenu Support staff note', () => {
  const anchor = {} as never;
  it('keeps the note off the row and shows it in the menu', () => {
    render(
      <RosterRowMenu
        ariaLabel="Actions for Jo Li"
        triggerAnchor={anchor}
        items={[
          { label: 'Remove student', tour: anchor, onClick: () => undefined },
        ]}
        supportMark={{
          action: 'reopen',
          at: 1_700_000_000_000,
          byName: 'Kim Lee',
        }}
      />
    );
    expect(screen.queryByText('Reopened by Kim Lee')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Jo Li' }));
    expect(screen.getByText('Reopened by Kim Lee')).toBeTruthy();
  });

  it('renders no menu for a note alone', () => {
    const { container } = render(
      <RosterRowMenu
        ariaLabel="Actions"
        triggerAnchor={anchor}
        items={[]}
        supportMark={{ action: 'reopen', at: 1, byName: 'Kim Lee' }}
      />
    );
    expect(container.textContent).toBe('');
    expect(screen.queryByRole('button')).toBeNull();
  });
});

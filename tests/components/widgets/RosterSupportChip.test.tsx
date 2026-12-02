import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RosterSupportChip } from '@/components/widgets/QuizWidget/components/monitor/RosterParts';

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

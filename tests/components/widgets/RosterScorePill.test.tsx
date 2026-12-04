import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RosterScorePill } from '@/components/widgets/QuizWidget/components/monitor/RosterParts';

describe('RosterScorePill', () => {
  it('shows points before the percent', () => {
    render(
      <RosterScorePill
        score={80}
        suffix="%"
        points={{ earned: 16, possible: 20 }}
      />
    );
    expect(screen.getByText('16/20 · 80%')).toBeInTheDocument();
  });

  it('rounds partial credit to two places', () => {
    render(
      <RosterScorePill
        score={83}
        suffix="%"
        points={{ earned: 2.4999, possible: 3 }}
      />
    );
    expect(screen.getByText('2.5/3 · 83%')).toBeInTheDocument();
  });

  it('shows the score alone without points', () => {
    render(<RosterScorePill score={120} suffix=" pts" points={null} />);
    expect(screen.getByText('120 pts')).toBeInTheDocument();
  });
});

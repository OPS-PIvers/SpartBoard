import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { LucideProps } from 'lucide-react';
import { ScoreboardItem } from './ScoreboardItem';
import { ScoreboardTeam } from '@/types';

const plusSpy = vi.fn();
vi.mock('lucide-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('lucide-react')>();
  return {
    ...actual,
    Plus: (props: LucideProps) => {
      plusSpy(props);
      return <div data-testid="plus-icon" />;
    },
  };
});

describe('ScoreboardItem', () => {
  const mockTeam: ScoreboardTeam = {
    id: 'team-1',
    name: 'Alpha',
    score: 10,
    color: 'bg-blue-500',
  };

  const mockOnUpdateScore = vi.fn();
  const noKeypad = vi.fn();

  beforeEach(() => {
    mockOnUpdateScore.mockClear();
    plusSpy.mockClear();
  });

  it('renders team name and score', () => {
    render(
      <ScoreboardItem
        team={mockTeam}
        onUpdateScore={mockOnUpdateScore}
        onOpenKeypad={noKeypad}
      />
    );

    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
  });

  it('calls onUpdateScore with correct arguments when increment button is clicked', () => {
    render(
      <ScoreboardItem
        team={mockTeam}
        onUpdateScore={mockOnUpdateScore}
        onOpenKeypad={noKeypad}
      />
    );

    const plusBtn = screen.getByRole('button', { name: /increase score/i });

    fireEvent.click(plusBtn);
    expect(mockOnUpdateScore).toHaveBeenCalledWith('team-1', 1);
  });

  it('calls onUpdateScore with correct arguments when decrement button is clicked', () => {
    render(
      <ScoreboardItem
        team={mockTeam}
        onUpdateScore={mockOnUpdateScore}
        onOpenKeypad={noKeypad}
      />
    );

    const minusBtn = screen.getByRole('button', { name: /decrease score/i });

    fireEvent.click(minusBtn);
    expect(mockOnUpdateScore).toHaveBeenCalledWith('team-1', -1);
  });

  it('applies fallback styles for unknown color', () => {
    // Team labels render as white text on the team's solid color, so the
    // fallback path just needs to still produce a readable label — the
    // exact text-* class is brand-blue's white treatment, not a tinted
    // text-{color}-600 variant from the old transparent-bg design.
    const unknownColorTeam = { ...mockTeam, color: 'bg-unknown-500' };
    render(
      <ScoreboardItem
        team={unknownColorTeam}
        onUpdateScore={mockOnUpdateScore}
        onOpenKeypad={noKeypad}
      />
    );
    const teamName = screen.getByText('Alpha');
    expect(teamName).toBeInTheDocument();
    expect(teamName).toHaveClass('text-white');
  });

  it('applies default styles when no color is provided', () => {
    const noColorTeam: ScoreboardTeam = {
      id: 'team-3',
      name: 'Delta',
      score: 5,
      // color is undefined
    };

    render(
      <ScoreboardItem
        team={noColorTeam}
        onUpdateScore={mockOnUpdateScore}
        onOpenKeypad={noKeypad}
      />
    );
    const teamName = screen.getByText('Delta');
    expect(teamName).toBeInTheDocument();
    expect(teamName).toHaveClass('text-white');
  });
  it('does not re-render if props are equal, but does if linkedGroupId changes', () => {
    const onUpdateScore = vi.fn();
    const team1: ScoreboardTeam = {
      id: 'team-1',
      name: 'Alpha',
      score: 10,
      color: 'bg-blue-500',
    };

    const { rerender } = render(
      <ScoreboardItem
        team={team1}
        onUpdateScore={onUpdateScore}
        onOpenKeypad={noKeypad}
      />
    );

    // First render
    expect(plusSpy).toHaveBeenCalledTimes(1);

    // Rerender with the EXACT same props (cloned object)
    const team2 = { ...team1 };
    rerender(
      <ScoreboardItem
        team={team2}
        onUpdateScore={onUpdateScore}
        onOpenKeypad={noKeypad}
      />
    );

    // Memoization works: render is skipped, call count remains 1
    expect(plusSpy).toHaveBeenCalledTimes(1);

    // Rerender with a change to linkedGroupId
    const team3 = { ...team1, linkedGroupId: 'new-group-id' };
    rerender(
      <ScoreboardItem
        team={team3}
        onUpdateScore={onUpdateScore}
        onOpenKeypad={noKeypad}
      />
    );

    // Memoization busts: render occurs, call count becomes 2
    expect(plusSpy).toHaveBeenCalledTimes(2);
  });

  it('stacks the score above the +/- buttons until the card is clearly wider than tall', () => {
    render(
      <ScoreboardItem
        team={mockTeam}
        onUpdateScore={mockOnUpdateScore}
        onOpenKeypad={noKeypad}
      />
    );

    const score = screen
      .getByText('10')
      .closest('.tabular-nums') as HTMLElement;
    // Portrait default: score fills the top row, buttons share the row beneath it.
    expect(score).toHaveClass('[grid-area:score]');
    expect(score.parentElement?.className).toContain(
      "[grid-template:'score_score'"
    );
    // Landscape override restores the minus / score / plus row.
    expect(score.parentElement?.className).toContain(
      "[@container(min-aspect-ratio:1.4)]:[grid-template:'minus_score_plus'"
    );
    // The score cell is its own container, so the score never outgrows the room left.
    expect(score.style.containerType).toBe('size');
  });

  it('shrinks the score font as the digit count grows', () => {
    const widthFactor = (score: number) => {
      const { unmount } = render(
        <ScoreboardItem
          team={{ ...mockTeam, score }}
          onUpdateScore={mockOnUpdateScore}
          onOpenKeypad={noKeypad}
        />
      );
      const style =
        screen
          .getByText(String(score))
          .closest('.tabular-nums')
          ?.getAttribute('style') ?? '';
      unmount();
      return Number(/min\(([\d.]+)cqw/.exec(style)?.[1]);
    };

    expect(widthFactor(1045)).toBeLessThan(widthFactor(128));
    expect(widthFactor(128)).toBeLessThan(widthFactor(7));
  });
});

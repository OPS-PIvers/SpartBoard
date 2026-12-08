import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ScoreboardKeypad } from './ScoreboardKeypad';
import { ScoreboardItem } from './ScoreboardItem';
import { ScoreboardRowItem } from './ScoreboardRowItem';
import { SCOREBOARD_HOLD_MS } from '../useHoldButton';

const team = { id: 't1', name: 'Team 1', score: 4, color: 'bg-blue-500' };

describe('ScoreboardKeypad', () => {
  it('adds the typed amount', () => {
    const onSubmit = vi.fn();
    render(
      <ScoreboardKeypad
        team={team}
        initialSign={1}
        onSubmit={onSubmit}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: '1' }));
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    fireEvent.click(screen.getByRole('button', { name: /add 15 points/i }));
    expect(onSubmit).toHaveBeenCalledWith(15);
  });

  it('removes when opened from minus or switched', () => {
    const onSubmit = vi.fn();
    render(
      <ScoreboardKeypad
        team={team}
        initialSign={1}
        onSubmit={onSubmit}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Remove' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: '7' });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith(-7);
  });

  it('caps the amount at four digits and ignores zero', () => {
    const onSubmit = vi.fn();
    render(
      <ScoreboardKeypad
        team={team}
        initialSign={-1}
        onSubmit={onSubmit}
        onClose={vi.fn()}
      />
    );
    const confirm = screen.getByRole('button', { name: /remove 0 points/i });
    expect(confirm).toBeDisabled();
    for (const key of ['1', '2', '3', '4', '5']) {
      fireEvent.keyDown(screen.getByRole('dialog'), { key });
    }
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Backspace' });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith(-123);
  });

  it('Enter on a focused button runs that button, not submit', () => {
    const onSubmit = vi.fn();
    render(
      <ScoreboardKeypad
        team={team}
        initialSign={1}
        onSubmit={onSubmit}
        onClose={vi.fn()}
      />
    );
    fireEvent.keyDown(screen.getByRole('dialog'), { key: '4' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), {
      key: 'Enter',
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <ScoreboardKeypad
        team={team}
        initialSign={1}
        onSubmit={vi.fn()}
        onClose={onClose}
      />
    );
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('ScoreboardItem hold to open the keypad', () => {
  it('a tap still adds one point', () => {
    const onUpdateScore = vi.fn();
    const onOpenKeypad = vi.fn();
    render(
      <ScoreboardItem
        team={team}
        onUpdateScore={onUpdateScore}
        onOpenKeypad={onOpenKeypad}
      />
    );
    const plus = screen.getByRole('button', { name: 'Increase score' });
    fireEvent.pointerDown(plus, { button: 0 });
    fireEvent.pointerUp(plus);
    fireEvent.click(plus);
    expect(onUpdateScore).toHaveBeenCalledWith('t1', 1);
    expect(onOpenKeypad).not.toHaveBeenCalled();
  });

  it('a hold opens the keypad and skips the tap', () => {
    vi.useFakeTimers();
    try {
      const onUpdateScore = vi.fn();
      const onOpenKeypad = vi.fn();
      render(
        <ScoreboardItem
          team={team}
          onUpdateScore={onUpdateScore}
          onOpenKeypad={onOpenKeypad}
        />
      );
      const minus = screen.getByRole('button', { name: 'Decrease score' });
      fireEvent.pointerDown(minus, { button: 0 });
      act(() => {
        vi.advanceTimersByTime(SCOREBOARD_HOLD_MS);
      });
      fireEvent.pointerUp(minus);
      fireEvent.click(minus);
      expect(onOpenKeypad).toHaveBeenCalledWith('t1', -1);
      expect(onUpdateScore).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      fireEvent.click(minus);
      expect(onUpdateScore).toHaveBeenCalledWith('t1', -1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('without the keypad, holding does nothing extra', () => {
    const onUpdateScore = vi.fn();
    render(<ScoreboardItem team={team} onUpdateScore={onUpdateScore} />);
    const plus = screen.getByRole('button', { name: 'Increase score' });
    expect(plus).not.toHaveAttribute('title');
    fireEvent.click(plus);
    expect(onUpdateScore).toHaveBeenCalledWith('t1', 1);
  });
});

describe('Scoreboard chevron menus', () => {
  const setup = (layout: 'cards' | 'list') => {
    const onUpdateScore = vi.fn();
    const onOpenKeypad = vi.fn();
    const props = { team, onUpdateScore, onOpenKeypad };
    render(
      layout === 'cards' ? (
        <ScoreboardItem {...props} />
      ) : (
        <ScoreboardRowItem {...props} rank={1} />
      )
    );
    return { onUpdateScore, onOpenKeypad };
  };
  const pick = (menu: string, item: string) => {
    fireEvent.click(screen.getByRole('button', { name: menu }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: menu })).getByRole('button', {
        name: item,
      })
    );
  };

  it.each(['cards', 'list'] as const)(
    '%s: the + menu adds 5 or 10 and Custom opens the keypad',
    (layout) => {
      const { onUpdateScore, onOpenKeypad } = setup(layout);
      pick('More amounts to add', '+5');
      expect(onUpdateScore).toHaveBeenLastCalledWith('t1', 5);
      pick('More amounts to add', '+10');
      expect(onUpdateScore).toHaveBeenLastCalledWith('t1', 10);
      pick('More amounts to add', 'Custom');
      expect(onOpenKeypad).toHaveBeenLastCalledWith('t1', 1);
    }
  );

  it.each(['cards', 'list'] as const)(
    '%s: the - menu removes 5 or 10 and Custom opens the keypad',
    (layout) => {
      const { onUpdateScore, onOpenKeypad } = setup(layout);
      pick('More amounts to remove', '−5');
      expect(onUpdateScore).toHaveBeenLastCalledWith('t1', -5);
      pick('More amounts to remove', '−10');
      expect(onUpdateScore).toHaveBeenLastCalledWith('t1', -10);
      pick('More amounts to remove', 'Custom');
      expect(onOpenKeypad).toHaveBeenLastCalledWith('t1', -1);
    }
  );

  it('shows no chevrons without the flag', () => {
    render(<ScoreboardItem team={team} onUpdateScore={vi.fn()} />);
    expect(
      screen.queryByRole('button', { name: 'More amounts to add' })
    ).toBeNull();
  });
});

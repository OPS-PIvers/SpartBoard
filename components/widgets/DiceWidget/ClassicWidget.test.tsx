import { render, screen, act, fireEvent } from '@testing-library/react';
import { ClassicDiceWidget as DiceWidget } from './ClassicWidget';
import {
  useGlobalStyle,
  useDashboardActions,
  type DashboardActions,
} from '@/context/dashboardCanvasStore';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { WidgetData, DEFAULT_GLOBAL_STYLE } from '@/types';

vi.mock('./utils/audio', () => ({
  getDiceAudioCtx: vi.fn(() => ({
    state: 'running',
    resume: vi.fn(),
  })),
  playRollSound: vi.fn(),
}));

vi.mock('@/context/dashboardCanvasStore');

describe('DiceWidget', () => {
  const mockUpdateWidget = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useGlobalStyle).mockReturnValue(DEFAULT_GLOBAL_STYLE);
    vi.mocked(useDashboardActions).mockReturnValue({
      updateWidget: mockUpdateWidget,
    } as unknown as DashboardActions);
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const createWidgetData = (
    count: number,
    lastRoll?: number[]
  ): WidgetData => ({
    id: 'test-dice-1',
    type: 'dice',
    x: 0,
    y: 0,
    z: 1,
    w: 4,
    h: 4,
    flipped: false,
    config: {
      count,
      lastRoll,
    },
  });

  const dotCount = (face: HTMLElement): number =>
    face.querySelectorAll('div.rounded-full').length;

  const faceValues = (): number[] =>
    screen.getAllByTestId('dice-face').map((face) => dotCount(face));

  it('renders initial dice correctly', () => {
    render(<DiceWidget widget={createWidgetData(2)} />);
    const diceFaces = screen.getAllByTestId('dice-face');
    expect(diceFaces).toHaveLength(2);
  });

  it('updates dice when count prop changes', () => {
    const { rerender } = render(<DiceWidget widget={createWidgetData(2)} />);
    expect(screen.getAllByTestId('dice-face')).toHaveLength(2);

    rerender(<DiceWidget widget={createWidgetData(4)} />);
    expect(screen.getAllByTestId('dice-face')).toHaveLength(4);
  });

  it('recovers from out-of-sync values arrays if diceCount changes during a roll', () => {
    vi.useFakeTimers();

    const { rerender } = render(<DiceWidget widget={createWidgetData(2)} />);
    expect(screen.getAllByTestId('dice-face')).toHaveLength(2);

    const rollButton = screen.getByRole('button', { name: /Roll Dice/i });

    act(() => {
      rollButton.click();
    });

    act(() => {
      vi.advanceTimersByTime(500);
    });

    rerender(<DiceWidget widget={createWidgetData(5)} />);

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getAllByTestId('dice-face')).toHaveLength(5);

    vi.useRealTimers();
  });

  it('persists lastRoll with the current diceCount when count changes mid-roll', () => {
    vi.useFakeTimers();

    const { rerender } = render(<DiceWidget widget={createWidgetData(2)} />);

    const rollButton = screen.getByRole('button', { name: /Roll Dice/i });
    act(() => {
      rollButton.click();
    });

    act(() => {
      vi.advanceTimersByTime(400);
    });

    rerender(<DiceWidget widget={createWidgetData(4)} />);

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    const allCalls = mockUpdateWidget.mock.calls;
    const lastCall = allCalls[allCalls.length - 1];
    const savedLastRoll = (lastCall[1] as { config: { lastRoll: number[] } })
      .config.lastRoll;

    expect(savedLastRoll).toHaveLength(4);

    vi.useRealTimers();
  });

  it('reflects a prop-driven config.lastRoll change while not rolling', () => {
    const { rerender } = render(
      <DiceWidget widget={createWidgetData(2, [6, 6])} />
    );

    expect(faceValues()).toEqual([6, 6]);

    rerender(<DiceWidget widget={createWidgetData(2, [3, 5])} />);

    const updated = screen.getAllByTestId('dice-face');
    expect(dotCount(updated[0])).toBe(3);
    expect(dotCount(updated[1])).toBe(5);

    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });

  it('does not let a mid-roll config update clobber the in-flight roll', () => {
    vi.useFakeTimers();

    const { rerender } = render(
      <DiceWidget widget={createWidgetData(2, [6, 6])} />
    );

    const rollButton = screen.getByRole('button', { name: /Roll Dice/i });
    act(() => {
      rollButton.click();
    });

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(faceValues()).toEqual([1, 1]);

    rerender(<DiceWidget widget={createWidgetData(2, [4, 2])} />);

    expect(faceValues()).toEqual([1, 1]);
    expect(rollButton).toBeDisabled();

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(rollButton).not.toBeDisabled();
    const allCalls = mockUpdateWidget.mock.calls;
    const lastCall = allCalls[allCalls.length - 1];
    const savedLastRoll = (lastCall[1] as { config: { lastRoll: number[] } })
      .config.lastRoll;
    expect(savedLastRoll).toEqual([1, 1]);

    expect(faceValues()).toEqual([4, 2]);

    vi.useRealTimers();
  });

  it('double-click while audio is suspended starts only one roll', async () => {
    vi.useFakeTimers();
    try {
      const releases: Array<() => void> = [];
      const resume = vi.fn(
        () =>
          new Promise<void>((r) => {
            releases.push(r);
          })
      );
      const audio = await import('./utils/audio');
      vi.mocked(audio.getDiceAudioCtx).mockReturnValue({
        state: 'suspended',
        resume,
      } as unknown as AudioContext);

      render(<DiceWidget widget={createWidgetData(1)} />);
      const btn = screen.getByRole('button');
      fireEvent.click(btn);
      fireEvent.click(btn);
      await act(async () => {
        releases.forEach((r) => r());
        await Promise.resolve();
      });
      act(() => {
        vi.advanceTimersByTime(80 * 12);
      });
      expect(mockUpdateWidget).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

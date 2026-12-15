import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useDashboardActions,
  type DashboardActions,
} from '@/context/dashboardCanvasStore';
import type { DiceConfig, WidgetData } from '@/types';
import { ChanceWidget } from './ChanceWidget';

vi.mock('../utils/audio', () => ({
  getDiceAudioCtx: vi.fn(() => ({ state: 'running', resume: vi.fn() })),
  playRollSound: vi.fn(),
}));
vi.mock('@/context/dashboardCanvasStore');

const widget = (config: Partial<DiceConfig>): WidgetData => ({
  id: 'd1',
  type: 'dice',
  x: 0,
  y: 0,
  z: 1,
  w: 300,
  h: 300,
  flipped: false,
  config: { count: 1, ...config },
});

const lastConfig = (fn: ReturnType<typeof vi.fn>) =>
  (fn.mock.calls.at(-1)?.[1] as { config: DiceConfig }).config;

describe('ChanceWidget', () => {
  const updateWidget = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(useDashboardActions).mockReturnValue({
      updateWidget,
    } as unknown as DashboardActions);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    updateWidget.mockReset();
  });

  it('adds and removes dice from the face', () => {
    render(<ChanceWidget widget={widget({ count: 2, lastRoll: [3, 4] })} />);
    expect(screen.getAllByTestId('dice-face')).toHaveLength(2);
    expect(screen.getByTestId('dice-summary')).toHaveTextContent('Total 7');
    fireEvent.click(screen.getByRole('button', { name: 'Add a die' }));
    expect(lastConfig(updateWidget)).toMatchObject({ count: 3 });
    expect(lastConfig(updateWidget).lastRoll?.slice(0, 2)).toEqual([3, 4]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove a die' }));
    expect(lastConfig(updateWidget)).toMatchObject({
      count: 1,
      lastRoll: [3],
    });
  });

  it('rolls, saves the result and adds it to the tally', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    render(<ChanceWidget widget={widget({ count: 2, showTally: true })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(lastConfig(updateWidget)).toMatchObject({
      lastRoll: [4, 4],
      tally: { key: 'dice:2d6', counts: { '8': 1 } },
    });
  });

  it('flips coins and lands on the saved sides', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.7);
    render(<ChanceWidget widget={widget({ mode: 'coin', coinCount: 2 })} />);
    expect(screen.getAllByTestId('coin-face')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Flip' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(lastConfig(updateWidget)).toMatchObject({
      lastFlip: ['tails', 'tails'],
      tally: { key: 'coin', counts: { tails: 2 } },
    });
  });

  it('spins to a section', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    render(
      <ChanceWidget widget={widget({ mode: 'spinner', spinnerSections: 4 })} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Spin' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(lastConfig(updateWidget)).toMatchObject({ lastSpin: 4 });
  });

  it('picks numbers inside the range', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    render(
      <ChanceWidget
        widget={widget({ mode: 'number', numberMin: 10, numberMax: 20 })}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Pick' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(lastConfig(updateWidget)).toMatchObject({ lastNumbers: [20] });
  });

  it('locks the stepper while rolling and drops a roll whose setup changed', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { rerender } = render(
      <ChanceWidget widget={widget({ count: 2, showTally: true })} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Roll' }));
    expect(screen.getByRole('button', { name: 'Add a die' })).toBeDisabled();
    rerender(<ChanceWidget widget={widget({ count: 3, showTally: true })} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(updateWidget).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { WidgetData, ClockConfig } from '@/types';
import { RemoteClockControl } from './RemoteClockControl';

const makeWidget = (config: Partial<ClockConfig>): WidgetData =>
  ({
    id: 'clock-1',
    type: 'clock',
    x: 0,
    y: 0,
    w: 280,
    h: 140,
    z: 1,
    config: { format24: true, showSeconds: false, ...config },
  }) as WidgetData;

const renderControl = (config: Partial<ClockConfig>) => {
  const updateWidget = vi.fn();
  render(
    <RemoteClockControl
      widget={makeWidget(config)}
      updateWidget={updateWidget}
    />
  );
  return updateWidget;
};

describe('RemoteClockControl show time and date', () => {
  it('reads unset showTime and showDate as on and turns one off', () => {
    const updateWidget = renderControl({});
    expect(screen.getByRole('button', { name: 'Show Time' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Show Date' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show Date' }));
    expect(updateWidget).toHaveBeenCalledWith('clock-1', {
      config: { showDate: false },
    });
  });

  it('turns an off switch back on', () => {
    const updateWidget = renderControl({ showTime: false });
    fireEvent.click(screen.getByRole('button', { name: 'Show Time' }));
    expect(updateWidget).toHaveBeenCalledWith('clock-1', {
      config: { showTime: true },
    });
  });

  it('never lets both be off', () => {
    const updateWidget = renderControl({ showDate: false });
    const time = screen.getByRole('button', { name: 'Show Time' });
    expect(time).toBeDisabled();
    fireEvent.click(time);
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it('shows a date-only preview without the time', () => {
    renderControl({ showTime: false });
    expect(screen.queryByText(/^\d{1,2}:\d{2}/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show Date' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Show Seconds' })).toBeDisabled();
  });

  it('shows the time and no date for a time-only clock', () => {
    renderControl({ showDate: false });
    expect(screen.getByText(/\d{1,2}:\d{2}/)).toBeInTheDocument();
  });
});

import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScheduleConfig, WidgetData } from '@/types';
import { RemoteScheduleControl } from './RemoteScheduleControl';

const day = (id: string, days: number[], task: string) => ({
  id,
  name: id,
  days,
  items: [{ id: `${id}-1`, task, startTime: '09:00', done: false }],
});

const widget = (config: Partial<ScheduleConfig>) =>
  ({ id: 'w1', type: 'schedule', config }) as unknown as WidgetData;

describe('RemoteScheduleControl', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 23, 9));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists nothing on a day that has no schedule, as the board does', () => {
    render(
      <RemoteScheduleControl
        widget={widget({
          schedules: [day('mon', [1], 'Math'), day('tue', [2], 'Art')],
        })}
        updateWidget={vi.fn()}
      />
    );
    expect(screen.queryByText('Math')).not.toBeInTheDocument();
    expect(screen.getByText('No schedule items yet.')).toBeInTheDocument();
  });

  it('ticks the schedule for today', () => {
    const update = vi.fn();
    render(
      <RemoteScheduleControl
        widget={widget({
          schedules: [day('mon', [1], 'Math'), day('wed', [3], 'Art')],
        })}
        updateWidget={update}
      />
    );
    fireEvent.click(screen.getByText('Art'));
    const [, patch] = update.mock.calls[0] as [
      string,
      { config: ScheduleConfig },
    ];
    expect(patch.config.schedules?.[0].items[0].done).toBe(false);
    expect(patch.config.schedules?.[1].items[0].done).toBe(true);
  });
});

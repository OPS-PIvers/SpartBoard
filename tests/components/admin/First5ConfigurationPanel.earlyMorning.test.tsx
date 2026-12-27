import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { First5ConfigurationPanel } from '@/components/admin/First5ConfigurationPanel';

const inputValue = () =>
  screen.getByPlaceholderText<HTMLInputElement>('e.g. 777').value;

afterEach(() => vi.useRealTimers());

describe('First5ConfigurationPanel before 6 AM', () => {
  it('shows the number that was just typed', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 2, 5, 0));
    render(
      <First5ConfigurationPanel
        config={{ activeDayNumber: 100, referenceDate: '2026-09-02' }}
        onChange={vi.fn()}
      />
    );
    expect(inputValue()).toBe('100');
  });

  it('syncs to the number for today, not yesterday', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 2, 5, 0));
    const onChange = vi.fn();
    render(
      <First5ConfigurationPanel
        config={{ activeDayNumber: 100, referenceDate: '2026-09-01' }}
        onChange={onChange}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sync to Today' }));
    expect(onChange).toHaveBeenCalledWith({
      activeDayNumber: 101,
      referenceDate: '2026-09-02',
    });
  });
});

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ClassPicker } from './PeriodBar';

const names = ['Period 1', 'Period 3'];

describe('ClassPicker', () => {
  it('labels each class with the shared state', () => {
    const { rerender } = render(
      <ClassPicker
        names={names}
        selected=""
        onSelect={vi.fn()}
        status="active"
      />
    );
    expect(
      screen.getByRole('option', { name: 'Period 1 · Live' })
    ).toBeTruthy();
    rerender(
      <ClassPicker
        names={names}
        selected=""
        onSelect={vi.fn()}
        status="paused"
      />
    );
    expect(
      screen.getByRole('option', { name: 'Period 3 · Paused' })
    ).toBeTruthy();
    rerender(
      <ClassPicker
        names={names}
        selected=""
        onSelect={vi.fn()}
        status="waiting"
      />
    );
    expect(
      screen.getByRole('option', { name: 'Period 1 · Not started' })
    ).toBeTruthy();
  });

  it('picks a class and toggles Pause beside the picker', () => {
    const onSelect = vi.fn();
    const onToggle = vi.fn(() => Promise.resolve());
    render(
      <ClassPicker
        names={names}
        selected=""
        onSelect={onSelect}
        status="paused"
        onToggle={onToggle}
      />
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Class' }), {
      target: { value: 'Period 3' },
    });
    expect(onSelect).toHaveBeenCalledWith('Period 3');
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('hides the toggle when the session cannot be paused here', () => {
    render(
      <ClassPicker
        names={names}
        selected=""
        onSelect={vi.fn()}
        status="active"
      />
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('labels each class with its own state when classes run apart', () => {
    const row = (
      label: string,
      state: 'open' | 'closed',
      closeAt?: number
    ) => ({
      state,
      label,
      openAt: null,
      closeAt: closeAt ?? null,
      bellPeriodId: null,
      verified: true,
    });
    const props = {
      names: ['c1', 'Period 2', 'c3'],
      labelFor: (n: string) => (n === 'Period 2' ? n : `Period ${n[1]}`),
      selected: '',
      onSelect: vi.fn(),
      periodAccess: {
        c1: row('Period 1', 'open'),
        c2: row('Period 2', 'closed'),
        c3: row('Period 3', 'open', 5),
      },
    };
    const { rerender } = render(<ClassPicker {...props} status="active" />);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'All classes',
      'Period 1 · Live',
      'Period 2 · Closed',
      'Period 3 · Closed',
    ]);
    expect(screen.getByText('1 of 3 live')).toBeTruthy();
    rerender(<ClassPicker {...props} status="ended" />);
    expect(screen.getByText('Period 1 · Closed')).toBeTruthy();
    expect(screen.getByText('Closed')).toBeTruthy();
  });
});

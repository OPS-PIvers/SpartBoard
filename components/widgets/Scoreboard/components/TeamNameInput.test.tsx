import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TeamNameInput } from './TeamNameInput';

describe('TeamNameInput', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('never sends back a name that another tab saved', () => {
    const onUpdate = vi.fn();
    const { rerender } = render(
      <TeamNameInput
        aria-label="Team name"
        value="Eagles"
        onUpdate={onUpdate}
      />
    );
    rerender(
      <TeamNameInput
        aria-label="Team name"
        value="Team 1"
        onUpdate={onUpdate}
      />
    );
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Team name')).toHaveValue('Team 1');
  });

  it('does not resend a typed name after a newer one arrives', () => {
    const onUpdate = vi.fn();
    const { rerender } = render(
      <TeamNameInput
        aria-label="Team name"
        value="Team 1"
        onUpdate={onUpdate}
      />
    );
    const input = screen.getByLabelText('Team name');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Eagles' } });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenLastCalledWith('Eagles');
    fireEvent.blur(input);
    rerender(
      <TeamNameInput aria-label="Team name" value="Hawks" onUpdate={onUpdate} />
    );
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(input).toHaveValue('Hawks');
  });

  it('keeps typed text while focused and saves it once typing pauses', () => {
    const onUpdate = vi.fn();
    const { rerender } = render(
      <TeamNameInput
        aria-label="Team name"
        value="Team 1"
        onUpdate={onUpdate}
      />
    );
    const input = screen.getByLabelText('Team name');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Ea' } });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    // Echo of the first save while the teacher keeps typing.
    rerender(
      <TeamNameInput aria-label="Team name" value="Ea" onUpdate={onUpdate} />
    );
    fireEvent.change(input, { target: { value: 'Eagles' } });
    expect(input).toHaveValue('Eagles');
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onUpdate).toHaveBeenLastCalledWith('Eagles');
  });

  it('saves pending text right away on blur', () => {
    const onUpdate = vi.fn();
    render(
      <TeamNameInput
        aria-label="Team name"
        value="Team 1"
        onUpdate={onUpdate}
      />
    );
    const input = screen.getByLabelText('Team name');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Owls' } });
    fireEvent.blur(input);
    expect(onUpdate).toHaveBeenCalledWith('Owls');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it('drops a pending save when the box unmounts', () => {
    const onUpdate = vi.fn();
    const { unmount } = render(
      <TeamNameInput
        aria-label="Team name"
        value="Team 1"
        onUpdate={onUpdate}
      />
    );
    const input = screen.getByLabelText('Team name');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Eag' } });
    unmount();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SetStudentTimeDialog } from './SetStudentTimeDialog';
import { formatStudentTime } from './studentTimeFormat';
import { combineDateAndTime } from '@/utils/localDate';

const NOW = combineDateAndTime('2026-11-24', '08:02') as number;

describe('SetStudentTimeDialog', () => {
  it('saves the picked window, starting at the next five minutes by default', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(
      <SetStudentTimeDialog
        studentName="Lopez, Ana"
        current={null}
        now={NOW}
        onClose={onClose}
        onSave={onSave}
      />
    );
    expect(screen.getByText('Schedule Lopez, Ana')).toBeTruthy();
    expect(screen.queryByText('Remove schedule')).toBeNull();
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith({
      from: combineDateAndTime('2026-11-24', '08:05'),
      until: combineDateAndTime('2026-11-24', '09:05'),
    });
  });

  it('blocks a close before the open and warns past the due date', () => {
    render(
      <SetStudentTimeDialog
        studentName="Lopez, Ana"
        current={null}
        dueAt={NOW + 30 * 60 * 1000}
        now={NOW}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    expect(
      screen.getByText(
        'Any work submitted after the due date will be marked Late.'
      )
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Closes time'), {
      target: { value: '07:00' },
    });
    expect(screen.getByRole('alert').textContent).toBe(
      'Closes must be after Opens.'
    );
    expect(screen.getByText<HTMLButtonElement>('Save').disabled).toBe(true);
  });

  it('removes an existing time', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <SetStudentTimeDialog
        studentName="Lopez, Ana"
        current={{ from: NOW + 1000, until: NOW + 2000 }}
        now={NOW}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );
    fireEvent.click(screen.getByText('Remove schedule'));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(null));
  });

  it('removes extra time it does not show as a schedule', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <SetStudentTimeDialog
        studentName="Lopez, Ana"
        current={null}
        laterCloses={{ from: null, until: NOW + 90 * 60_000 }}
        canRemove
        now={NOW}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );
    expect(screen.getByLabelText<HTMLInputElement>('Opens time').value).toBe(
      '08:05'
    );
    expect(screen.getByLabelText<HTMLInputElement>('Closes time').value).toBe(
      '09:32'
    );
    fireEvent.click(screen.getByText('Remove schedule'));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(null));
  });

  it('starts now in an open class, and writes nothing until a time changes', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    const until = combineDateAndTime('2026-11-24', '11:15') as number;
    const now = NOW + 40_000;
    render(
      <SetStudentTimeDialog
        studentName="Lopez, Ana"
        current={null}
        laterCloses={{ from: NOW - 32 * 60_000, until: until + 20_000 }}
        canRemove
        now={now}
        onClose={onClose}
        onSave={onSave}
      />
    );
    expect(screen.getByLabelText<HTMLInputElement>('Opens time').value).toBe(
      '08:02'
    );
    const closes = screen.getByLabelText('Closes time');
    expect((closes as HTMLInputElement).value).toBe('11:15');
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.change(closes, { target: { value: '11:45' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        from: now,
        until: combineDateAndTime('2026-11-24', '11:45'),
      })
    );
  });

  it('never moves a start back, and keeps the start of a time under way', async () => {
    const until = combineDateAndTime('2026-11-24', '11:45') as number;
    const saveWith = async (
      current: { from: number; until: number },
      opens?: string
    ) => {
      const onSave = vi.fn().mockResolvedValue(undefined);
      const { unmount } = render(
        <SetStudentTimeDialog
          studentName="Lopez, Ana"
          current={current}
          now={NOW}
          onClose={vi.fn()}
          onSave={onSave}
        />
      );
      if (opens)
        fireEvent.change(screen.getByLabelText('Opens time'), {
          target: { value: opens },
        });
      fireEvent.change(screen.getByLabelText('Closes time'), {
        target: { value: '11:45' },
      });
      fireEvent.click(screen.getByText('Save'));
      await waitFor(() => expect(onSave).toHaveBeenCalled());
      unmount();
      return onSave.mock.calls[0][0] as unknown;
    };
    const from = NOW - 30 * 60_000 + 7_000;
    const running = { from, until: NOW + 30 * 60_000 };
    const over = { from, until: NOW - 60_000 };
    expect(await saveWith(running)).toEqual({ from, until });
    expect(await saveWith(running, '07:00')).toEqual({ from: NOW, until });
    expect(await saveWith(over)).toEqual({ from: NOW, until });
  });

  it('saves the shown start when the class never opened', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const until = combineDateAndTime('2026-11-24', '11:15') as number;
    render(
      <SetStudentTimeDialog
        studentName="Lopez, Ana"
        current={null}
        laterCloses={{ from: null, until }}
        now={NOW}
        onClose={vi.fn()}
        onSave={onSave}
      />
    );
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        from: combineDateAndTime('2026-11-24', '08:05'),
        until,
      })
    );
  });

  it('formats a same-day and a two-day window', () => {
    const from = combineDateAndTime('2026-11-26', '09:00') as number;
    expect(formatStudentTime({ from, until: from + 3_600_000 })).toMatch(
      /^Thu, Nov 26, 9:00\sAM to 10:00\sAM$/
    );
    expect(formatStudentTime({ from, until: from + 24 * 3_600_000 })).toMatch(
      /to Fri, Nov 27, 9:00\sAM$/
    );
  });
});

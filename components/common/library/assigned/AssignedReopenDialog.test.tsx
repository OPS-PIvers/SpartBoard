import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AssignedStatus } from '@/utils/assignedStatus';
import { AssignedReopenDialog } from './AssignedReopenDialog';

const status = {
  singleLine: false,
  classes: [
    { key: 'c1', label: 'Period 1', status: 'closed' },
    { key: 'c2', label: 'Period 2', status: 'closed' },
  ],
} as unknown as AssignedStatus;

const open = () => {
  const onPickStudents = vi.fn();
  const onReopen = vi.fn();
  render(
    <AssignedReopenDialog
      title="Cells"
      status={status}
      onPickStudents={onPickStudents}
      onReopen={onReopen}
      onClose={vi.fn()}
    />
  );
  return { onPickStudents, onReopen };
};
const pick = (value: string) =>
  fireEvent.change(screen.getByLabelText('Class'), { target: { value } });
const reopen = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));

describe('AssignedReopenDialog', () => {
  it('passes the class picked on to the student list', () => {
    const { onPickStudents } = open();
    pick('c2');
    fireEvent.click(
      screen.getByRole('radio', { name: 'Selected students only' })
    );
    expect(screen.getByLabelText('Class')).toHaveValue('c2');
    reopen();
    expect(onPickStudents).toHaveBeenCalledWith('c2');
  });

  it('can list the students of every class, and never reopens every class', () => {
    const { onPickStudents, onReopen } = open();
    fireEvent.click(
      screen.getByRole('radio', { name: 'Selected students only' })
    );
    pick('');
    fireEvent.click(
      screen.getByRole('radio', { name: 'Everyone in the class' })
    );
    expect(screen.getByLabelText('Class')).toHaveValue('c1');
    fireEvent.click(
      screen.getByRole('radio', { name: 'Selected students only' })
    );
    pick('');
    reopen();
    expect(onPickStudents).toHaveBeenCalledWith(null);
    expect(onReopen).not.toHaveBeenCalled();
  });
});

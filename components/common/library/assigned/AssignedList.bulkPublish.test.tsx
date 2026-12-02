import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssignedStatus } from '@/utils/assignedStatus';
import { AssignedList, type AssignedListItem } from './AssignedList';

const addToast = vi.fn();
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn(() => Promise.resolve(true)) }),
}));

const closedStatus = {
  bucket: 'active',
  singleLine: true,
  classes: [{ key: 'c1', label: 'P1', status: 'closed' }],
  grading: 'scores-unpublished',
  sortKey: { group: 0, at: 0 },
} as unknown as AssignedStatus;

const item = (id: string, over: Partial<AssignedListItem> = {}) => ({
  id,
  status: closedStatus,
  ...over,
});

describe('AssignedList bulk Publish scores', () => {
  beforeEach(() => addToast.mockClear());

  it('skips a row whose classes are closed but whose assignment is still in progress', async () => {
    const publish = vi.fn();
    render(
      <AssignedList
        items={[item('done'), item('live', { inProgress: true })]}
        loading={false}
        titleOf={(i) => i.id}
        renderRow={(i) => <div>{i.id}</div>}
        emptyTitle="None"
        emptySub="None"
        tourWidgetType="quiz"
        bulk={{ remove: () => Promise.resolve(0), publish }}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Publish scores' })
    );
    expect(publish).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'done' }),
    ]);
    expect(addToast).toHaveBeenCalledWith(
      '1 assignment was skipped. It is not closed yet.',
      'info'
    );
  });
});

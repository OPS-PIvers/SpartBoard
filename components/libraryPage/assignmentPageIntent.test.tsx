import React, { useState } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  AssignmentPageIntentContext,
  useAssignmentPageIntent,
  type AssignmentPageIntent,
} from './assignmentPageIntent';

type A = { id: string };

const intentFor = (assignmentId: string, results = false) => ({
  assignmentId,
  results,
  onShown: vi.fn(),
  onLeft: vi.fn(),
  onMissing: vi.fn(),
});

const FakeWidget: React.FC<{
  assignments: A[];
  loading: boolean;
  open: (a: A, results: boolean) => unknown;
}> = ({ assignments, loading, open }) => {
  const [page, setPage] = useState<string | null>(null);
  useAssignmentPageIntent({
    assignments,
    loading,
    open: (a, results) => {
      const ok = open(a, results);
      if (ok !== false) setPage(a.id);
      return ok;
    },
    onPage: page != null,
  });
  return (
    <button type="button" onClick={() => setPage(null)}>
      Leave
    </button>
  );
};

const mount = (
  intent: AssignmentPageIntent | null,
  props: React.ComponentProps<typeof FakeWidget>
) =>
  render(
    <AssignmentPageIntentContext.Provider value={intent}>
      <FakeWidget {...props} />
    </AssignmentPageIntentContext.Provider>
  );

describe('useAssignmentPageIntent', () => {
  it('opens the asked assignment once loading ends, then reports shown and left', () => {
    const intent = intentFor('b', true);
    const open = vi.fn();
    const assignments = [{ id: 'a' }, { id: 'b' }];
    const view = mount(intent, { assignments, loading: true, open });
    expect(open).not.toHaveBeenCalled();
    view.rerender(
      <AssignmentPageIntentContext.Provider value={intent}>
        <FakeWidget assignments={assignments} loading={false} open={open} />
      </AssignmentPageIntentContext.Provider>
    );
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith({ id: 'b' }, true);
    expect(intent.onShown).toHaveBeenCalled();
    expect(intent.onLeft).not.toHaveBeenCalled();
    fireEvent.click(view.getByText('Leave'));
    expect(intent.onLeft).toHaveBeenCalledTimes(1);
    expect(intent.onMissing).not.toHaveBeenCalled();
  });

  it('reports missing for an unknown assignment or a refused open', async () => {
    const unknown = intentFor('zzz');
    mount(unknown, {
      assignments: [{ id: 'a' }],
      loading: false,
      open: vi.fn(),
    });
    expect(unknown.onMissing).toHaveBeenCalledTimes(1);

    const refused = intentFor('a');
    mount(refused, {
      assignments: [{ id: 'a' }],
      loading: false,
      open: () => false,
    });
    await act(() => Promise.resolve());
    expect(refused.onMissing).toHaveBeenCalledTimes(1);
    expect(refused.onShown).not.toHaveBeenCalled();
  });

  it('does nothing on a board, with no intent', () => {
    const open = vi.fn();
    mount(null, { assignments: [{ id: 'a' }], loading: false, open });
    expect(open).not.toHaveBeenCalled();
  });
});

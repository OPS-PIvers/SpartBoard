import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChecklistConfig } from '@/types';
import { renderOnBoard } from '@/tests/testHelpers/faceEditBoard';
import { ChecklistWidget } from './Widget';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: () => false, selectedBuildings: [] }),
}));
vi.mock('@/hooks/useRosterGroupsGate', () => ({
  useRosterGroupsGate: () => false,
}));

const show = (items: ChecklistConfig['items'], options = {}) =>
  renderOnBoard<Partial<ChecklistConfig>>(
    ChecklistWidget,
    { type: 'checklist', config: { mode: 'manual', items } },
    options
  );
const TASKS = [
  { id: 'a', text: 'Alpha', completed: true },
  { id: 'b', text: 'Beta', completed: false },
];
const save = () => act(() => void vi.advanceTimersByTime(2000));

describe('Tasks edited after selecting the widget', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('keeps the pencil space but hides pencils until selected', () => {
    const board = show(TASKS, { selected: false });
    const pencil = screen.getByRole('button', { name: 'Edit Alpha' });
    expect(pencil).toHaveClass('invisible');
    expect(screen.queryByRole('button', { name: 'Add task' })).toBeNull();
    board.setSelected(true);
    expect(pencil).not.toHaveClass('invisible');
    expect(screen.getByRole('button', { name: 'Add task' })).toBeVisible();
  });

  it('saves the open edit after the widget is deselected', () => {
    const board = show(TASKS);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Beta' }));
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Beta 2' },
    });
    board.setSelected(false);
    fireEvent.blur(screen.getByRole('textbox'));
    save();
    expect(board.config().items?.[1].text).toBe('Beta 2');
  });

  it('undoes a delete with the check mark kept', () => {
    const board = show(TASKS);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Alpha' }));
    fireEvent.click(screen.getByRole('button', { name: /^Delete/ }));
    save();
    expect(board.config().items?.map((i) => i.id)).toEqual(['b']);
    board.undo();
    save();
    expect(board.config().items).toEqual(TASKS);
  });

  it('keeps a check made just before a delete', () => {
    const board = show(TASKS);
    fireEvent.click(screen.getByText('Beta'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Alpha' }));
    fireEvent.click(screen.getByRole('button', { name: /^Delete/ }));
    save();
    expect(board.config().items).toEqual([
      { id: 'b', text: 'Beta', completed: true },
    ]);
  });
});

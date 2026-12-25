import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RandomGroups, type GroupControls } from './RandomGroups';

vi.mock('@dnd-kit/core', () => ({
  useDroppable: () => ({ isOver: false, setNodeRef: vi.fn() }),
  useDraggable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: vi.fn(),
    setActivatorNodeRef: vi.fn(),
    transform: null,
    isDragging: false,
  }),
}));

const show = (groupControls: GroupControls) => {
  const onRenameGroup = vi.fn();
  render(
    <RandomGroups
      displayResult={[{ id: 'g1', names: ['Ann', 'Ben'] }]}
      sharedGroups={[{ id: 'g1', name: 'Owls' }]}
      editable
      onRenameGroup={onRenameGroup}
      onToggleLock={vi.fn()}
      onChangeGroupColor={vi.fn()}
      groupControls={groupControls}
    />
  );
  return onRenameGroup;
};

describe('group name controls', () => {
  it('keeps their space but hides them until the widget is selected', () => {
    const onRename = show('hidden');
    for (const button of screen.getAllByRole('button', {
      name: /group|Rename/i,
      hidden: true,
    }))
      expect(button).toHaveClass('invisible');
    fireEvent.doubleClick(screen.getByText('Owls'));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(onRename).not.toHaveBeenCalled();
  });

  it('renames from one click on the name while selected', () => {
    const onRename = show('selected');
    fireEvent.click(screen.getByText('Owls'));
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'Foxes' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onRename).toHaveBeenCalledWith('g1', 'Foxes');
  });
});

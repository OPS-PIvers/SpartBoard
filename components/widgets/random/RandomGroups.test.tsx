import React from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RandomGroups } from './RandomGroups';
import type { RandomGroup } from '@/types';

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
  DndContext: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const makeGroups = (data: Record<string, string[]>): RandomGroup[] =>
  Object.entries(data).map(([id, names]) => ({ id, names }));

describe('GroupDropZone — rename input', () => {
  const groups = makeGroups({ g1: ['Alice', 'Bob'], g2: ['Carol'] });
  const sharedGroups = [{ id: 'g1', name: 'Team Alpha' }];

  let onRenameGroup: (groupId: string, newName: string) => void;

  beforeEach(() => {
    onRenameGroup = vi.fn() as (groupId: string, newName: string) => void;
  });

  function renderEditable(extraProps = {}) {
    return render(
      <RandomGroups
        displayResult={groups}
        sharedGroups={sharedGroups}
        editable
        onRenameGroup={onRenameGroup}
        onToggleLock={vi.fn()}
        {...extraProps}
      />
    );
  }

  it('renders the group name and pencil icon', () => {
    renderEditable();
    expect(screen.getByText('Team Alpha')).toBeInTheDocument();
  });

  it('opens the rename input when the pencil button is clicked', () => {
    renderEditable();
    const pencil = screen.getByRole('button', { name: /Rename Team Alpha/i });
    fireEvent.click(pencil);
    expect(
      screen.getByRole('textbox', { name: /Rename Team Alpha/i })
    ).toBeInTheDocument();
  });

  it('commits the new name on Enter', () => {
    renderEditable();
    fireEvent.click(screen.getByRole('button', { name: /Rename Team Alpha/i }));
    const input = screen.getByRole('textbox', {
      name: /Rename Team Alpha/i,
    });
    fireEvent.change(input, { target: { value: 'Team Beta' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onRenameGroup).toHaveBeenCalledWith('g1', 'Team Beta');
  });

  it('does not commit when Enter confirms an IME composition', () => {
    renderEditable();
    fireEvent.click(screen.getByRole('button', { name: /Rename Team Alpha/i }));
    const input = screen.getByRole('textbox', { name: /Rename Team Alpha/i });
    fireEvent.change(input, { target: { value: 'チーム' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(onRenameGroup).not.toHaveBeenCalled();
  });

  it('commits the new name on blur (without cancel)', () => {
    renderEditable();
    fireEvent.click(screen.getByRole('button', { name: /Rename Team Alpha/i }));
    const input = screen.getByRole('textbox', {
      name: /Rename Team Alpha/i,
    });
    fireEvent.change(input, { target: { value: 'Team Gamma' } });
    fireEvent.blur(input);
    expect(onRenameGroup).toHaveBeenCalledWith('g1', 'Team Gamma');
  });

  it('REGRESSION: does NOT call onRenameGroup when Escape is pressed to cancel a rename', () => {
    renderEditable();

    fireEvent.click(screen.getByRole('button', { name: /Rename Team Alpha/i }));
    const input = screen.getByRole('textbox', {
      name: /Rename Team Alpha/i,
    });

    fireEvent.change(input, { target: { value: 'Unwanted Name' } });

    act(() => {
      fireEvent.keyDown(input, { key: 'Escape' });
      fireEvent.blur(input);
    });

    expect(onRenameGroup).not.toHaveBeenCalled();
  });

  it('does NOT call onRenameGroup when the value is unchanged and blur fires', () => {
    renderEditable();
    fireEvent.click(screen.getByRole('button', { name: /Rename Team Alpha/i }));
    const input = screen.getByRole('textbox', {
      name: /Rename Team Alpha/i,
    });
    fireEvent.blur(input);
    expect(onRenameGroup).not.toHaveBeenCalled();
  });

  it('does NOT call onRenameGroup when the trimmed value is empty', () => {
    renderEditable();
    fireEvent.click(screen.getByRole('button', { name: /Rename Team Alpha/i }));
    const input = screen.getByRole('textbox', {
      name: /Rename Team Alpha/i,
    });
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.blur(input);
    expect(onRenameGroup).not.toHaveBeenCalled();
  });

  it('allows a subsequent rename after a cancelled one', () => {
    renderEditable();

    fireEvent.click(screen.getByRole('button', { name: /Rename Team Alpha/i }));
    let input = screen.getByRole('textbox', {
      name: /Rename Team Alpha/i,
    });
    fireEvent.change(input, { target: { value: 'Nope' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onRenameGroup).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Rename Team Alpha/i }));
    input = screen.getByRole('textbox', {
      name: /Rename Team Alpha/i,
    });
    fireEvent.change(input, { target: { value: 'Good Name' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onRenameGroup).toHaveBeenCalledTimes(1);
    expect(onRenameGroup).toHaveBeenCalledWith('g1', 'Good Name');
  });
});

describe('GroupDropZone — color picker Escape', () => {
  const groups = makeGroups({ g1: ['Alice', 'Bob'], g2: ['Carol'] });
  const sharedGroups = [{ id: 'g1', name: 'Team Alpha' }];

  it('REGRESSION: closes the color picker on Escape and stops it reaching window-level handlers', () => {
    const onChangeGroupColor = vi.fn();
    render(
      <RandomGroups
        displayResult={groups}
        sharedGroups={sharedGroups}
        editable
        onToggleLock={vi.fn()}
        onChangeGroupColor={onChangeGroupColor}
      />
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Change Team Alpha color/i })
    );
    expect(screen.getByLabelText('Reset to default color')).toBeInTheDocument();

    const windowKeydownSpy = vi.fn();
    window.addEventListener('keydown', windowKeydownSpy);

    try {
      fireEvent.keyDown(document, { key: 'Escape', bubbles: true });

      expect(
        screen.queryByLabelText('Reset to default color')
      ).not.toBeInTheDocument();
      expect(windowKeydownSpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowKeydownSpy);
    }
  });

  it('leaves the color picker open when Escape comes from the rename input', () => {
    render(
      <div data-draggable-window="">
        <RandomGroups
          displayResult={groups}
          sharedGroups={sharedGroups}
          editable
          onToggleLock={vi.fn()}
          onRenameGroup={vi.fn()}
          onChangeGroupColor={vi.fn()}
        />
      </div>
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Change Team Alpha color/i })
    );
    fireEvent.click(screen.getByRole('button', { name: /Rename Team Alpha/i }));
    const input = screen.getByRole('textbox', { name: /Rename Team Alpha/i });

    fireEvent.keyDown(input, { key: 'Escape', bubbles: true });

    expect(screen.getByLabelText('Reset to default color')).toBeInTheDocument();
  });
});

describe('RandomGroups — group looks and display names', () => {
  const groups = makeGroups({
    a: ['Johnny Bravo', 'Peter Pan'],
    b: ['George Washington'],
  });

  it('gives each group its own default color and animal name', () => {
    render(
      <RandomGroups
        displayResult={groups}
        sharedGroups={[{ id: 'b', name: '', color: 'bg-pink-500' }]}
        editable
        groupLooks
        onToggleLock={vi.fn()}
      />
    );
    const first = screen.getByText('Blue Barracudas');
    expect(first.parentElement?.className).toContain('bg-blue-500');
    const second = screen.getByText('Red Raccoons');
    expect(second.parentElement?.className).toContain('bg-pink-500');
  });

  it('keeps "Group N" names when looks are off', () => {
    render(
      <RandomGroups displayResult={groups} editable onToggleLock={vi.fn()} />
    );
    expect(screen.getByText('Group 1')).toBeInTheDocument();
  });

  it('shows chips in the Display name format', () => {
    render(
      <RandomGroups
        displayResult={groups}
        editable
        onToggleLock={vi.fn()}
        formatName={(n) => n.split(' ').reverse().join(', ')}
      />
    );
    expect(screen.getByText('Bravo, Johnny')).toBeInTheDocument();
  });
});

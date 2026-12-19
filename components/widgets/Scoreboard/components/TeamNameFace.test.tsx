import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TeamNameFace } from './TeamNameFace';

const renderFace = (onRename?: (name: string) => void) =>
  render(
    <TeamNameFace
      name="Team 1"
      onRename={onRename}
      className=""
      style={{}}
      fieldKey="team-1"
    >
      Team 1
    </TeamNameFace>
  );

describe('TeamNameFace', () => {
  it('shows plain text without a rename handler', () => {
    renderFace();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Team 1')).toBeInTheDocument();
  });

  it('renames on Enter', () => {
    const onRename = vi.fn();
    renderFace(onRename);
    fireEvent.click(screen.getByRole('button'));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '  Eagles ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onRename).toHaveBeenCalledWith('Eagles');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('renames on blur', () => {
    const onRename = vi.fn();
    renderFace(onRename);
    fireEvent.click(screen.getByRole('button'));
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Hawks' } });
    fireEvent.blur(input);
    expect(onRename).toHaveBeenCalledWith('Hawks');
  });

  it('keeps the name on Escape, a blank name or no change', () => {
    const onRename = vi.fn();
    renderFace(onRename);
    fireEvent.click(screen.getByRole('button'));
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Owls' },
    });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  ' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button'));
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(onRename).not.toHaveBeenCalled();
  });
});

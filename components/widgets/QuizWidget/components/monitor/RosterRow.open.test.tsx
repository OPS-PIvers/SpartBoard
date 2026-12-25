import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RosterRow } from './RosterParts';

const anchor = { 'data-tour': 'quiz-monitor.student-name:quiz#row-1' };

const renderRow = (props: Partial<React.ComponentProps<typeof RosterRow>>) => {
  const onPause = vi.fn();
  render(
    <RosterRow name="Ada Lovelace" {...props}>
      <button type="button" onClick={onPause}>
        Pause
      </button>
    </RosterRow>
  );
  return { onPause };
};

describe('RosterRow onOpen', () => {
  it('opens from a click on the student name only', async () => {
    const onClick = vi.fn();
    renderRow({ onOpen: { onClick, title: 'Live view', anchor } });
    const open = screen.getByRole('button', { name: 'Ada Lovelace' });
    expect(open.className).not.toContain('after:');
    expect(open).toHaveAttribute('data-tour', anchor['data-tour']);
    await userEvent.click(open);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('opens on Enter', async () => {
    const onClick = vi.fn();
    renderRow({ onOpen: { onClick, title: 'Live view', anchor } });
    screen.getByRole('button', { name: 'Ada Lovelace' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('keeps an inner button on its own action', async () => {
    const onClick = vi.fn();
    const { onPause } = renderRow({
      onOpen: { onClick, title: 'Live view', anchor },
    });
    const pause = screen.getByRole('button', { name: 'Pause' });
    await userEvent.click(pause);
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('leaves the rest of the row unclickable, so a near miss on Pause opens nothing', async () => {
    const onClick = vi.fn();
    renderRow({ onOpen: { onClick, title: 'Live view', anchor } });
    const row = screen
      .getByRole('button', { name: 'Pause' })
      .closest('.justify-between') as HTMLElement;
    await userEvent.click(row);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('stays a plain row without onOpen', () => {
    renderRow({});
    expect(
      screen.queryByRole('button', { name: 'Ada Lovelace' })
    ).not.toBeInTheDocument();
  });

  it('keeps the expand toggle when the row also expands', async () => {
    const onClick = vi.fn();
    const onToggle = vi.fn();
    renderRow({
      onOpen: { onClick, title: 'Live view', anchor },
      expand: { open: false, onToggle },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });
});

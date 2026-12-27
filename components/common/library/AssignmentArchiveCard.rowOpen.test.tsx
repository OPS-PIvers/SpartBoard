import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Monitor, Trash2 } from 'lucide-react';
import { AssignmentArchiveCard } from './AssignmentArchiveCard';

const renderCard = (onOpen?: () => void) => {
  const onPrimary = vi.fn();
  const onDelete = vi.fn();
  render(
    <AssignmentArchiveCard
      assignment={{ id: 'a1' }}
      mode="active"
      status={{ label: 'Live', tone: 'success', dot: true }}
      title="Unit quiz"
      meta={
        <button type="button" onClick={vi.fn()}>
          Sync now
        </button>
      }
      tourIndex={0}
      tourWidgetType="quiz"
      primaryAction={{ label: 'Monitor', icon: Monitor, onClick: onPrimary }}
      secondaryActions={[
        { id: 'delete', label: 'Delete', icon: Trash2, onClick: onDelete },
      ]}
      onOpen={onOpen}
    />
  );
  return { onPrimary, onDelete };
};

describe('AssignmentArchiveCard row open', () => {
  it('opens the assignment when the row is clicked', async () => {
    const onOpen = vi.fn();
    renderCard(onOpen);
    await userEvent.click(screen.getByRole('button', { name: 'Unit quiz' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('stretches the open button over the whole row', () => {
    renderCard(vi.fn());
    const open = screen.getByRole('button', { name: 'Unit quiz' });
    expect(open.className).toContain('after:inset-0');
    expect(open).toHaveAttribute('data-tour', 'library-shell.archive-open');
    expect(open).toHaveAttribute('data-tour-field', 'row-1');
  });

  it('opens on Enter', async () => {
    const onOpen = vi.fn();
    renderCard(onOpen);
    screen.getByRole('button', { name: 'Unit quiz' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('keeps the primary button, the menu and meta buttons on their own actions', async () => {
    const onOpen = vi.fn();
    const { onPrimary, onDelete } = renderCard(onOpen);
    await userEvent.click(screen.getByRole('button', { name: 'Monitor' }));
    expect(onPrimary).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    await userEvent.click(screen.getByRole('button', { name: /actions/i }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Monitor' }).parentElement?.className
    ).toContain('z-10');
    expect(
      screen.getByRole('button', { name: 'Sync now' }).closest('.flex-wrap')
        ?.className
    ).toContain('[&_button]:z-10');
  });

  it('leaves a row with no main view unclickable', () => {
    renderCard();
    expect(
      screen.queryByRole('button', { name: 'Unit quiz' })
    ).not.toBeInTheDocument();
    expect(screen.getByText('Unit quiz').tagName).toBe('DIV');
  });
});

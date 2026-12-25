import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';

describe('LibraryItemCard badges', () => {
  it('keeps a pill only for exceptions and leaves normal states as text', () => {
    render(
      <LibraryItemCard
        id="q1"
        title="Cells"
        sortable={false}
        badges={[
          { label: 'Needs answer', tone: 'warn' },
          { label: 'Synced', tone: 'info' },
        ]}
      />
    );
    expect(screen.getByText('Needs answer').className).toContain(
      'rounded-full'
    );
    const synced = screen.getByText('Synced');
    expect(synced.className).not.toContain('rounded-full');
    expect(synced.className).toContain('text-slate-500');
  });

  it('keeps a clickable normal state clickable as a text link', () => {
    const onResults = vi.fn();
    const onClick = vi.fn();
    render(
      <LibraryItemCard
        id="q1"
        title="Cells"
        sortable={false}
        onClick={onClick}
        badges={[{ label: 'Results', tone: 'neutral', onClick: onResults }]}
      />
    );
    const link = screen.getByRole('button', { name: 'Results' });
    expect(link.className).toContain('hover:underline');
    expect(link.className).not.toContain('rounded-full');
    expect(link).toHaveAttribute('data-tour', 'library-shell.card-badge');
    fireEvent.click(link);
    expect(onResults).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });
});

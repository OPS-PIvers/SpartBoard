import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';
import { performStep } from '@/components/tours/autopilot';

afterEach(cleanup);

describe('LibraryItemCard live tour click', () => {
  it('clicks the card itself and none of its buttons', async () => {
    const onClick = vi.fn();
    const primary = vi.fn();
    const secondary = vi.fn();
    render(
      <LibraryItemCard
        id="card-1"
        title="Test card"
        sortable={false}
        tourIndex={0}
        onClick={onClick}
        primaryAction={{ label: 'Assign', onClick: primary }}
        secondaryActions={[
          { id: 'delete', label: 'Delete', onClick: secondary },
        ]}
      />
    );
    const card = document.querySelector<HTMLElement>(
      '[data-tour="library-shell.card-open"]'
    );
    if (!card) throw new Error('no anchor');
    await act(() =>
      performStep(
        card,
        { action: 'click' },
        { instant: true, signal: new AbortController().signal }
      )
    );
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(primary).not.toHaveBeenCalled();
    expect(secondary).not.toHaveBeenCalled();
  });
});

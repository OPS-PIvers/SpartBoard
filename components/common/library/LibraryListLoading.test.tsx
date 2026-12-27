import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LibraryListLoading } from './LibraryListLoading';
import { LibraryPageChromeContext } from './LibraryPageChromeContext';

const loading = (framed: boolean) => (
  <LibraryPageChromeContext.Provider
    value={{
      title: 'Quizzes',
      framed,
      folderSlot: null,
      setRootHandler: vi.fn(),
    }}
  >
    <LibraryListLoading>
      <p>Old spinner</p>
    </LibraryListLoading>
  </LibraryPageChromeContext.Provider>
);

describe('LibraryListLoading', () => {
  it('keeps the old spinner off the page frame', () => {
    const { rerender } = render(
      <LibraryListLoading>
        <p>Old spinner</p>
      </LibraryListLoading>
    );
    expect(screen.getByText('Old spinner')).toBeInTheDocument();
    rerender(loading(false));
    expect(screen.getByText('Old spinner')).toBeInTheDocument();
  });

  it('shows the grey outline on the page frame', () => {
    render(loading(true));
    expect(screen.queryByText('Old spinner')).toBeNull();
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
  });
});

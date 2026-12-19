import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { PageStrip } from './PageStrip';

const makePages = (title = 'Page 1') => [{ id: 'p1', objects: [], title }];

const baseProps = {
  currentPage: 0,
  onSelectPage: vi.fn(),
  onAddPage: vi.fn(),
  onDeletePage: vi.fn(),
};

describe('InlineTitle (via PageStrip) — Escape-cancel stale onBlur guard', () => {
  it('FAIL-BEFORE / PASS-AFTER: Escape + synchronous blur must NOT commit the edited text', () => {
    const onRenamePage = vi.fn();
    const pages = makePages('Page 1');

    render(
      <PageStrip pages={pages} onRenamePage={onRenamePage} {...baseProps} />
    );

    const renameBtn = screen.getByRole('button', { name: /rename "Page 1"/i });
    fireEvent.click(renameBtn);

    const input = screen.getByRole('textbox', { name: /page title/i });

    fireEvent.change(input, { target: { value: 'Unwanted Name' } });

    act(() => {
      fireEvent.keyDown(input, { key: 'Escape' });
      fireEvent.blur(input);
    });

    expect(onRenamePage).not.toHaveBeenCalled();
  });

  it('calls onRenamePage with edited text on plain blur (normal commit path)', () => {
    const onRenamePage = vi.fn();
    render(
      <PageStrip
        pages={makePages()}
        onRenamePage={onRenamePage}
        {...baseProps}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /rename "Page 1"/i }));
    const input = screen.getByRole('textbox', { name: /page title/i });
    fireEvent.change(input, { target: { value: 'New Name' } });

    act(() => {
      fireEvent.blur(input);
    });

    expect(onRenamePage).toHaveBeenCalledWith(0, 'New Name');
  });

  it('calls onRenamePage with edited text on Enter (normal commit path)', () => {
    const onRenamePage = vi.fn();
    render(
      <PageStrip
        pages={makePages()}
        onRenamePage={onRenamePage}
        {...baseProps}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /rename "Page 1"/i }));
    const input = screen.getByRole('textbox', { name: /page title/i });
    fireEvent.change(input, { target: { value: 'Enter Name' } });

    act(() => {
      fireEvent.keyDown(input, { key: 'Enter' });
    });

    expect(onRenamePage).toHaveBeenCalledWith(0, 'Enter Name');
  });
});

describe('InlineTitle (via PageStrip) — Escape-cancel does not dismiss the popover', () => {
  const multiPages = [
    { id: 'p1', objects: [], title: 'Page 1' },
    { id: 'p2', objects: [], title: 'Page 2' },
  ];

  const openPopoverAndEditRow = (
    onRenamePage: (index: number, title: string) => void
  ) => {
    render(
      <PageStrip
        pages={multiPages}
        onRenamePage={onRenamePage}
        {...baseProps}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /manage pages/i }));
    expect(screen.getByTestId('drawing-page-popover')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /rename page 2/i }));
    return screen.getByRole('textbox', { name: /page title/i });
  };

  it('keeps the popover open when Escape cancels an in-popover rename', () => {
    const onRenamePage = vi.fn();
    const input = openPopoverAndEditRow(onRenamePage);

    fireEvent.change(input, { target: { value: 'Discarded' } });
    act(() => {
      fireEvent.keyDown(input, { key: 'Escape' });
    });

    expect(onRenamePage).not.toHaveBeenCalled();
    expect(screen.getByTestId('drawing-page-popover')).toBeInTheDocument();
    expect(
      screen.queryByRole('textbox', { name: /page title/i })
    ).not.toBeInTheDocument();
  });

  it('still dismisses the popover on Escape when no rename is in progress', () => {
    render(
      <PageStrip pages={multiPages} onRenamePage={vi.fn()} {...baseProps} />
    );
    fireEvent.click(screen.getByRole('button', { name: /manage pages/i }));
    const popover = screen.getByTestId('drawing-page-popover');

    act(() => {
      fireEvent.keyDown(popover, { key: 'Escape' });
    });

    expect(
      screen.queryByTestId('drawing-page-popover')
    ).not.toBeInTheDocument();
  });
});

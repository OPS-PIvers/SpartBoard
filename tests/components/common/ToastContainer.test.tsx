import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastContainer } from '@/components/common/ToastContainer';
import { useDashboard } from '@/context/useDashboard';
import type { Toast } from '@/types';

vi.mock('@/context/useDashboard', () => ({ useDashboard: vi.fn() }));

const showToasts = (toasts: Toast[]) => {
  vi.mocked(useDashboard).mockReturnValue({
    toasts,
    removeToast: vi.fn(),
  } as unknown as ReturnType<typeof useDashboard>);
};

const saved: Toast = { id: 'saved', message: 'Saved', type: 'success' };
const copied: Toast = { id: 'copied', message: 'Copied', type: 'info' };
const failed: Toast = { id: 'failed', message: 'Save failed', type: 'error' };

describe('ToastContainer announcements', () => {
  beforeEach(() => showToasts([]));

  it('keeps one polite live region mounted before the first toast and writes each message into it once', () => {
    const { rerender } = render(<ToastContainer />);
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveAttribute('aria-atomic', 'false');
    expect(region).toBeEmptyDOMElement();

    showToasts([saved]);
    rerender(<ToastContainer />);
    const first = region.firstElementChild;
    expect(region.textContent).toBe('Saved');

    showToasts([saved, copied]);
    rerender(<ToastContainer />);
    expect(screen.getAllByRole('status')).toEqual([region]);
    expect(region.firstElementChild).toBe(first);
    expect(region.textContent).toBe('SavedCopied');
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(1);
  });

  it('leaves error toasts to their alert role', () => {
    showToasts([failed]);
    render(<ToastContainer />);
    expect(screen.getByRole('alert')).toHaveTextContent('Save failed');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});

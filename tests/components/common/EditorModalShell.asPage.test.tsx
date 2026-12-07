import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { EditorModalShell } from '@/components/common/EditorModalShell';

const showConfirm = vi.fn(() => Promise.resolve(true));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showAlert: vi.fn(), showConfirm, showPrompt: vi.fn() }),
}));

describe('EditorModalShell as a page', () => {
  it('renders inline with a back arrow in place of the X and full screen', async () => {
    const onClose = vi.fn();
    render(
      <EditorModalShell
        isOpen
        title="Essay"
        isDirty
        onSave={() => undefined}
        onClose={onClose}
        tourScope="writing"
        asPage={{ backLabel: 'Back to Writing' }}
      >
        <div>body</div>
      </EditorModalShell>
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'View full screen' })
    ).toBeNull();
    const back = screen.getByRole('button', { name: 'Back to Writing' });
    expect(back.getAttribute('data-tour')).toContain('editor.back');
    fireEvent.click(back);
    // A dirty draft still asks before it is thrown away.
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(showConfirm).toHaveBeenCalledTimes(1);
  });
});

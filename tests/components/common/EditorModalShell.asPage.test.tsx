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
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(showConfirm).toHaveBeenCalledTimes(1);
  });

  it('closes on browser back, and stays open when the teacher keeps editing', async () => {
    await new Promise((r) => setTimeout(r, 20));
    window.history.replaceState(null, '');
    const onClose = vi.fn();
    const shell = (
      <EditorModalShell
        isOpen
        title="Quiz"
        isDirty
        onSave={() => undefined}
        onClose={onClose}
        asPage={{ backLabel: 'Back to Quizzes' }}
      >
        <div>body</div>
      </EditorModalShell>
    );
    render(shell);
    expect(window.history.state).toMatchObject({ libraryItem: true });

    showConfirm.mockClear();
    showConfirm.mockResolvedValueOnce(false);
    window.history.back();
    await waitFor(() => expect(showConfirm).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(window.history.state).toMatchObject({ libraryItem: true })
    );
    expect(onClose).not.toHaveBeenCalled();

    window.history.back();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('stays open on browser back while the item may not close', async () => {
    await new Promise((r) => setTimeout(r, 20));
    window.history.replaceState(null, '');
    const onClose = vi.fn();
    const canClose = vi.fn(() => false);
    render(
      <EditorModalShell
        isOpen
        title=""
        isDirty={false}
        onSave={() => undefined}
        autosave={{ draftToken: 1 }}
        onClose={onClose}
        canClose={canClose}
        asPage={{ backLabel: 'Back to Flashcards' }}
      >
        <div>body</div>
      </EditorModalShell>
    );
    window.history.back();
    await waitFor(() => expect(canClose).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(window.history.state).toMatchObject({ libraryItem: true })
    );
    expect(onClose).not.toHaveBeenCalled();
  });
});

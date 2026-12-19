import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

let dialog: Record<string, unknown> | null = null;
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ currentDialog: dialog }),
}));

import { Modal } from './Modal';
import { DialogContainer } from './DialogContainer';

const makePopup = () => {
  const frame = document.createElement('iframe');
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  if (!win) throw new Error('no iframe window');
  const close = vi.fn();
  win.close = close;
  return { win, close };
};

const Harness: React.FC<{ showDialog?: boolean }> = ({ showDialog }) => {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Grade Free Response"
        allowPopOut
      >
        <input aria-label="Score" />
      </Modal>
      {showDialog && <DialogContainer />}
    </>
  );
};

afterEach(() => {
  vi.restoreAllMocks();
  dialog = null;
});

describe('Modal pop-out', () => {
  it('moves the same content into the new window and leaves a note behind', () => {
    const { win: popup, close } = makePopup();
    vi.spyOn(window, 'open').mockReturnValue(popup);
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('Score'), {
      target: { value: '3' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open in new window' }));

    const input = popup.document.querySelector('input');
    expect(input?.value).toBe('3');
    expect(document.body.textContent).toContain(
      'Grade Free Response is open in another window.'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Move back here' }));
    expect(close).toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLInputElement>('Score').value).toBe('3');
  });

  it('opens app dialogs in the popped-out window', () => {
    const { win: popup } = makePopup();
    vi.spyOn(window, 'open').mockReturnValue(popup);
    const { rerender } = render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open in new window' }));
    dialog = {
      id: 'd1',
      kind: 'confirm',
      message: 'Leave now?',
      options: {},
      resolve: vi.fn(),
    };
    rerender(<Harness showDialog />);
    expect(popup.document.body.textContent).toContain('Leave now?');
  });

  it('stays on the page when the browser blocks the window', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open in new window' }));
    expect(screen.getByLabelText('Score')).toBeTruthy();
    expect(document.body.textContent).toContain(
      'Your browser blocked the new window.'
    );
    expect(
      screen.getByRole('button', { name: 'Open in new window' })
    ).toBeTruthy();
  });

  it('Escape in the popped-out window brings the modal back', () => {
    const { win: popup, close } = makePopup();
    vi.spyOn(window, 'open').mockReturnValue(popup);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open in new window' }));
    fireEvent.keyDown(popup, { key: 'Escape' });
    expect(close).toHaveBeenCalled();
    expect(screen.getByLabelText('Score')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Open in new window' })
    ).toBeTruthy();
  });

  it('moves a dialog to the main page when its popup closed under it', () => {
    const { win: popup } = makePopup();
    vi.spyOn(window, 'open').mockReturnValue(popup);
    const { rerender } = render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open in new window' }));
    dialog = {
      id: 'd2',
      kind: 'confirm',
      message: 'Discard grades?',
      options: {},
      resolve: vi.fn(),
    };
    rerender(<Harness showDialog />);
    expect(popup.document.body.textContent).toContain('Discard grades?');
    Object.defineProperty(popup, 'closed', { value: true });
    act(() => {
      popup.dispatchEvent(new Event('pagehide'));
    });
    rerender(<Harness showDialog />);
    expect(document.body.textContent).toContain('Discard grades?');
  });

  it('moves a dialog to the main page when the main window was focused before the popup closed', () => {
    const { win: popup } = makePopup();
    vi.spyOn(window, 'open').mockReturnValue(popup);
    const { rerender } = render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open in new window' }));
    dialog = {
      id: 'd3',
      kind: 'confirm',
      message: 'Discard now?',
      options: {},
      resolve: vi.fn(),
    };
    rerender(<Harness showDialog />);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    Object.defineProperty(popup, 'closed', { value: true });
    act(() => {
      popup.dispatchEvent(new Event('pagehide'));
    });
    expect(document.body.textContent).toContain('Discard now?');
  });

  it('ignores Escape while composing', () => {
    const { win: popup, close } = makePopup();
    vi.spyOn(window, 'open').mockReturnValue(popup);
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open in new window' }));
    fireEvent.keyDown(popup, { key: 'Escape', isComposing: true });
    expect(close).not.toHaveBeenCalled();
  });

  it('pops out when the permission arrives after mount', () => {
    const { win: popup } = makePopup();
    vi.spyOn(window, 'open').mockReturnValue(popup);
    const Late: React.FC<{ can: boolean }> = ({ can }) => (
      <Modal
        isOpen
        onClose={vi.fn()}
        title="Grade"
        allowPopOut={can}
        poppedOut={can ? true : undefined}
        onPopOutChange={can ? vi.fn() : undefined}
      >
        <input aria-label="Score" />
      </Modal>
    );
    const { rerender } = render(<Late can={false} />);
    rerender(<Late can />);
    expect(popup.document.querySelector('input')).toBeTruthy();
  });
});

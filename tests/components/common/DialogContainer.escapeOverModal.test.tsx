import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';

const resolve = vi.fn();
let mockCurrentDialog: {
  id: string;
  kind: 'confirm';
  message: string;
  options: Record<string, unknown>;
  resolve: (v: boolean) => void;
} | null = null;

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    currentDialog: mockCurrentDialog,
    showAlert: vi.fn(),
    showConfirm: vi.fn(),
    showPrompt: vi.fn(),
  }),
}));

import { Modal } from '@/components/common/Modal';
import { DialogContainer } from '@/components/common/DialogContainer';

const onClose = vi.fn();

const Tree: React.FC = () => (
  <>
    <Modal isOpen onClose={onClose} title="Host Modal" captureEscape>
      <div>modal body</div>
    </Modal>
    <DialogContainer />
  </>
);

describe('Escape on a dialog over a captureEscape Modal', () => {
  afterEach(() => {
    mockCurrentDialog = null;
    resolve.mockClear();
    onClose.mockClear();
    cleanup();
  });

  it('cancels the dialog and leaves the modal open', () => {
    const { rerender } = render(<Tree />);
    mockCurrentDialog = {
      id: 'd1',
      kind: 'confirm',
      message: 'Delete this?',
      options: {},
      resolve,
    };
    rerender(<Tree />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(resolve).toHaveBeenCalledWith(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes the modal on Escape once the dialog is gone', () => {
    const { rerender } = render(<Tree />);
    mockCurrentDialog = {
      id: 'd1',
      kind: 'confirm',
      message: 'Delete this?',
      options: {},
      resolve,
    };
    rerender(<Tree />);
    mockCurrentDialog = null;
    rerender(<Tree />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

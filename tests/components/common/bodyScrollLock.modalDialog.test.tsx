import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { render, cleanup } from '@testing-library/react';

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
import { getBodyScrollLockCount } from '@/components/common/bodyScrollLock';

const noop = vi.fn();

const Tree: React.FC = () => (
  <>
    <Modal isOpen onClose={noop} title="Host Modal">
      <div>modal body</div>
    </Modal>
    <DialogContainer />
  </>
);

describe('body scroll lock shared between Modal and DialogContainer', () => {
  afterEach(() => {
    mockCurrentDialog = null;
    cleanup();
    delete (document.body.style as { overflow?: string }).overflow;
    document.body.style.overflow = '';
  });

  it('keeps the page scroll-locked when a dialog opened over a modal closes', () => {
    expect(getBodyScrollLockCount()).toBe(0);

    mockCurrentDialog = null;
    const { rerender } = render(<Tree />);
    expect(document.body.style.overflow).toBe('hidden');

    mockCurrentDialog = {
      id: 'd1',
      kind: 'confirm',
      message: 'Delete this item?',
      options: {},
      resolve: vi.fn(),
    };
    rerender(<Tree />);
    expect(document.body.style.overflow).toBe('hidden');

    mockCurrentDialog = null;
    rerender(<Tree />);

    expect(document.body.style.overflow).toBe('hidden');
  });
});

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { Modal } from '@/components/common/Modal';
import { AIGeneratorOverlay } from '@/components/common/AIGeneratorOverlay';

afterEach(() => {
  cleanup();
  delete (document.body.style as { overflow?: string }).overflow;
  document.body.style.overflow = '';
});

describe('AIGeneratorOverlay — Escape does not leak to ancestor Modal', () => {
  it('closes only the overlay on Escape, not the ancestor Modal', () => {
    const onModalClose = vi.fn();
    const onOverlayClose = vi.fn();

    render(
      <Modal isOpen={true} onClose={onModalClose} title="Editor">
        <AIGeneratorOverlay
          open={true}
          onClose={onOverlayClose}
          title="Draft with AI"
          generating={false}
          canGenerate={true}
          onGenerate={vi.fn()}
        >
          <textarea aria-label="prompt" />
        </AIGeneratorOverlay>
      </Modal>
    );

    const textarea = screen.getByLabelText('prompt');
    textarea.focus();
    fireEvent.keyDown(textarea, { key: 'Escape', bubbles: true });

    expect(onOverlayClose).toHaveBeenCalledTimes(1);
    expect(onModalClose).not.toHaveBeenCalled();
  });

  it('closes only the overlay on Escape even when focus never entered it (Video Activity has no focusable field)', () => {
    const onModalClose = vi.fn();
    const onOverlayClose = vi.fn();

    render(
      <Modal isOpen={true} onClose={onModalClose} title="Editor">
        {/* Simulates the Video Activity editor: the trigger that opened the
            panel lives outside AIGeneratorOverlay's DOM subtree and keeps
            focus after the click, and the overlay body below (mirroring
            the real +/- stepper-only body) has nothing focusable at all. */}
        <button type="button">Draft with AI trigger</button>
        <AIGeneratorOverlay
          open={true}
          onClose={onOverlayClose}
          title="Draft with AI"
          generating={false}
          canGenerate={true}
          onGenerate={vi.fn()}
        >
          <div>Question mix — no focusable field here</div>
        </AIGeneratorOverlay>
      </Modal>
    );

    screen.getByText('Draft with AI trigger').focus();
    fireEvent.keyDown(document.activeElement as Element, {
      key: 'Escape',
      bubbles: true,
    });

    expect(onOverlayClose).toHaveBeenCalledTimes(1);
    expect(onModalClose).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ activeDashboard: { id: 'board-1' } }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    remoteControlEnabled: false,
    updateAccountPreferences: vi.fn(),
  }),
}));

import RemoteControlMenu from '@/components/layout/RemoteControlMenu';

afterEach(cleanup);

const anchorRect = {
  left: 10,
  right: 50,
  top: 10,
  bottom: 40,
  width: 40,
  height: 30,
} as DOMRect;

describe('RemoteControlMenu — Escape does not leak to window-level handlers', () => {
  it('closes on Escape and stops propagation before it reaches window listeners', () => {
    const onClose = vi.fn();
    render(<RemoteControlMenu onClose={onClose} anchorRect={anchorRect} />);

    expect(
      screen.getByRole('dialog', { name: /remote control menu/i })
    ).toBeInTheDocument();

    const windowKeydownSpy = vi.fn();
    window.addEventListener('keydown', windowKeydownSpy);

    try {
      fireEvent.keyDown(document, { key: 'Escape', bubbles: true });
      expect(onClose).toHaveBeenCalled();
      expect(windowKeydownSpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowKeydownSpy);
    }
  });
});

import {
  render,
  screen,
  fireEvent,
  act,
  waitFor,
} from '@testing-library/react';
import { DraggableSticker } from './DraggableSticker';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { WidgetData } from '@/types';

const mockUpdateWidget = vi.fn();
const mockRemoveWidget = vi.fn();
const mockBringToFront = vi.fn();
const mockMoveWidgetLayer = vi.fn();
const mockDeleteAllWidgets = vi.fn();
const mockShowConfirm = vi.fn();
let mockIsActiveBoardReadOnly = false;

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    updateWidget: mockUpdateWidget,
    removeWidget: mockRemoveWidget,
    bringToFront: mockBringToFront,
    moveWidgetLayer: mockMoveWidgetLayer,
    deleteAllWidgets: mockDeleteAllWidgets,
    isActiveBoardReadOnly: mockIsActiveBoardReadOnly,
  }),
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: mockShowConfirm }),
}));

vi.mock('@/hooks/useClickOutside', () => ({
  useClickOutside: vi.fn(),
}));

describe('DraggableSticker', () => {
  const mockWidget: WidgetData = {
    id: 'sticker-1',
    type: 'sticker',
    x: 100,
    y: 100,
    w: 200,
    h: 200,
    z: 1,
    flipped: false,
    config: {
      url: 'test.png',
      rotation: 0,
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockIsActiveBoardReadOnly = false;
  });

  it('shows resize and rotate handles immediately when selected', () => {
    render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );

    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    fireEvent(
      sticker,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );

    const resizeHandle = sticker.querySelector('.cursor-nwse-resize');
    expect(resizeHandle).toBeInTheDocument();

    const rotateHandle = sticker.querySelector('.cursor-grab');
    expect(rotateHandle).toBeInTheDocument();
  });

  it('shows the 3-dots menu button when selected and opens menu on click', () => {
    render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );

    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    fireEvent(
      sticker,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );

    const menuButton = screen.getByTitle('Sticker Options');
    expect(menuButton).toBeInTheDocument();

    expect(screen.queryByText('Bring Forward')).not.toBeInTheDocument();

    fireEvent.click(menuButton);

    expect(screen.getByText('Bring Forward')).toBeInTheDocument();
    expect(screen.getByText('Send Backward')).toBeInTheDocument();
    expect(screen.getByText('Delete')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Delete'));
    expect(mockRemoveWidget).toHaveBeenCalledWith('sticker-1');
  });

  it('disables the menu Delete button when the sticker is locked', () => {
    render(
      <DraggableSticker widget={{ ...mockWidget, isLocked: true }}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );

    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    fireEvent(
      sticker,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );
    fireEvent.click(screen.getByTitle('Sticker Options'));

    const deleteButton = screen.getByText('Delete').closest('button');
    if (!deleteButton) throw new Error('Delete button not found');
    expect(deleteButton).toHaveAttribute('aria-disabled', 'true');
    expect(deleteButton).toHaveAttribute('tabindex', '-1');

    fireEvent.click(deleteButton);
    expect(mockRemoveWidget).not.toHaveBeenCalled();
    expect(screen.queryByText('Delete')).not.toBeInTheDocument();
  });

  it('hides rotate/resize handles and blocks dragging when locked', () => {
    render(
      <DraggableSticker widget={{ ...mockWidget, isLocked: true }}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );

    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    fireEvent(
      sticker,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );
    expect(screen.getByTitle('Sticker Options')).toBeInTheDocument();

    expect(sticker.querySelector('.cursor-grab')).not.toBeInTheDocument();
    expect(
      sticker.querySelector('.cursor-nwse-resize')
    ).not.toBeInTheDocument();

    expect(mockBringToFront).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          clientX: 500,
          clientY: 500,
        })
      );
    });
    expect(mockBringToFront).not.toHaveBeenCalled();
    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });

  it('disables the layer buttons when the sticker is locked', () => {
    render(
      <DraggableSticker widget={{ ...mockWidget, isLocked: true }}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );

    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    fireEvent(
      sticker,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );
    fireEvent.click(screen.getByTitle('Sticker Options'));

    const forward = screen.getByText('Bring Forward').closest('button');
    const backward = screen.getByText('Send Backward').closest('button');
    expect(forward).toHaveAttribute('aria-disabled', 'true');
    expect(backward).toHaveAttribute('aria-disabled', 'true');

    if (!forward) throw new Error('Bring Forward not found');
    fireEvent.click(forward);
    expect(mockMoveWidgetLayer).not.toHaveBeenCalled();
    expect(screen.queryByText('Bring Forward')).not.toBeInTheDocument();
  });

  it('performs no mutating writes when a sticker is selected on a read-only board', () => {
    mockIsActiveBoardReadOnly = true;
    render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );

    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    fireEvent(
      sticker,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );

    expect(screen.getByTitle('Sticker Options')).toBeInTheDocument();
    expect(sticker.querySelector('.cursor-grab')).not.toBeInTheDocument();
    expect(
      sticker.querySelector('.cursor-nwse-resize')
    ).not.toBeInTheDocument();
    expect(mockBringToFront).not.toHaveBeenCalled();
    expect(mockUpdateWidget).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTitle('Sticker Options'));
    const deleteButton = screen.getByText('Delete').closest('button');
    const forward = screen.getByText('Bring Forward').closest('button');
    const backward = screen.getByText('Send Backward').closest('button');
    expect(deleteButton).toHaveAttribute('aria-disabled', 'true');
    expect(forward).toHaveAttribute('aria-disabled', 'true');
    expect(backward).toHaveAttribute('aria-disabled', 'true');

    if (!deleteButton) throw new Error('Delete button not found');
    fireEvent.click(deleteButton);
    expect(mockRemoveWidget).not.toHaveBeenCalled();
    expect(mockMoveWidgetLayer).not.toHaveBeenCalled();
    expect(screen.queryByText('Delete')).not.toBeInTheDocument();
  });

  it.each([
    ['rotate', '.cursor-grab'],
    ['resize', '.cursor-nwse-resize'],
  ])('removes %s-gesture window listeners on unmount mid-gesture', (_, sel) => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const { unmount } = render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );
    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    fireEvent(
      sticker,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );
    act(() => {
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    });

    const handle = sticker.querySelector(sel);
    if (!handle) throw new Error(`${sel} handle not found`);

    addSpy.mockClear();
    fireEvent(
      handle,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );
    const moveHandler = addSpy.mock.calls.find(
      (c) => c[0] === 'pointermove'
    )?.[1];
    expect(moveHandler).toBeTruthy();

    removeSpy.mockClear();
    unmount();
    expect(removeSpy).toHaveBeenCalledWith('pointermove', moveHandler);
  });

  it('chains gesture cleanups so a concurrent body-drag is not orphaned on unmount', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const { unmount } = render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );
    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    addSpy.mockClear();
    fireEvent(
      sticker,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );
    const dragMove = addSpy.mock.calls.find((c) => c[0] === 'pointermove')?.[1];
    expect(dragMove).toBeTruthy();

    const rotateHandle = sticker.querySelector('.cursor-grab');
    if (!rotateHandle) throw new Error('Rotate handle not found');
    addSpy.mockClear();
    fireEvent(
      rotateHandle,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );
    const rotateMove = addSpy.mock.calls.find(
      (c) => c[0] === 'pointermove'
    )?.[1];
    expect(rotateMove).toBeTruthy();
    expect(rotateMove).not.toBe(dragMove);

    removeSpy.mockClear();
    unmount();
    expect(removeSpy).toHaveBeenCalledWith('pointermove', dragMove);
    expect(removeSpy).toHaveBeenCalledWith('pointermove', rotateMove);
  });

  it('a rotate ending normally leaves a concurrent drag registered (removed only on unmount)', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const { unmount } = render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );
    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    addSpy.mockClear();
    fireEvent(
      sticker,
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 })
    );
    const dragMove = addSpy.mock.calls.find((c) => c[0] === 'pointermove')?.[1];
    expect(dragMove).toBeTruthy();

    const rotateHandle = sticker.querySelector('.cursor-grab');
    if (!rotateHandle) throw new Error('Rotate handle not found');
    addSpy.mockClear();
    fireEvent(
      rotateHandle,
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 2 })
    );
    const rotateMove = addSpy.mock.calls.find(
      (c) => c[0] === 'pointermove'
    )?.[1];
    expect(rotateMove).toBeTruthy();

    removeSpy.mockClear();
    act(() => {
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2 }));
    });
    expect(removeSpy).toHaveBeenCalledWith('pointermove', rotateMove);
    expect(removeSpy).not.toHaveBeenCalledWith('pointermove', dragMove);

    removeSpy.mockClear();
    unmount();
    expect(removeSpy).toHaveBeenCalledWith('pointermove', dragMove);
  });

  it('deselects sticker on widget-escape-press event', () => {
    render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );

    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    fireEvent(
      sticker,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );

    const event = new CustomEvent('widget-escape-press', {
      detail: { widgetId: 'sticker-1' },
    });
    act(() => {
      window.dispatchEvent(event);
    });

    expect(mockRemoveWidget).not.toHaveBeenCalled();
    const rotateHandle = sticker.querySelector('.cursor-grab');
    expect(rotateHandle).not.toBeInTheDocument();
  });

  it('removes sticker on widget-keyboard-action Delete event', () => {
    render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );

    const event = new CustomEvent('widget-keyboard-action', {
      detail: { widgetId: 'sticker-1', key: 'Delete', shiftKey: false },
    });
    act(() => {
      window.dispatchEvent(event);
    });

    expect(mockRemoveWidget).toHaveBeenCalledWith('sticker-1');
  });

  it('ignores a keyboard Delete event on a read-only board', () => {
    mockIsActiveBoardReadOnly = true;
    render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );

    act(() => {
      window.dispatchEvent(
        new CustomEvent('widget-keyboard-action', {
          detail: { widgetId: 'sticker-1', key: 'Delete', shiftKey: false },
        })
      );
    });

    expect(mockRemoveWidget).not.toHaveBeenCalled();
  });

  it('clears all widgets on Alt+Delete after confirmation', async () => {
    mockShowConfirm.mockResolvedValue(true);
    render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );

    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    fireEvent.keyDown(sticker, { key: 'Delete', altKey: true });

    await waitFor(() => expect(mockShowConfirm).toHaveBeenCalled());
    await waitFor(() => expect(mockDeleteAllWidgets).toHaveBeenCalledTimes(1));
    expect(mockRemoveWidget).not.toHaveBeenCalled();
  });

  it('does not clear all widgets on Alt+Delete when the board is read-only', async () => {
    mockIsActiveBoardReadOnly = true;
    mockShowConfirm.mockResolvedValue(true);
    render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );

    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    fireEvent.keyDown(sticker, { key: 'Delete', altKey: true });

    await Promise.resolve();
    expect(mockShowConfirm).not.toHaveBeenCalled();
    expect(mockDeleteAllWidgets).not.toHaveBeenCalled();
  });

  it('absorbs Alt+Delete on a locked sticker so it never reaches the window (no board clear)', () => {
    const windowHandler = vi.fn();
    window.addEventListener('keydown', windowHandler);
    try {
      render(
        <DraggableSticker widget={{ ...mockWidget, isLocked: true }}>
          <div>Sticker Content</div>
        </DraggableSticker>
      );
      const sticker = screen.getByText('Sticker Content').closest('.absolute');
      if (!sticker) throw new Error('Sticker not found');

      fireEvent.keyDown(sticker, { key: 'Delete', altKey: true });

      expect(mockShowConfirm).not.toHaveBeenCalled();
      expect(mockDeleteAllWidgets).not.toHaveBeenCalled();
      expect(windowHandler).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowHandler);
    }
  });

  it('absorbs Shift+Delete on a locked sticker so it never reaches the window (no board clear)', () => {
    const windowHandler = vi.fn();
    window.addEventListener('keydown', windowHandler);
    try {
      render(
        <DraggableSticker widget={{ ...mockWidget, isLocked: true }}>
          <div>Sticker Content</div>
        </DraggableSticker>
      );
      const sticker = screen.getByText('Sticker Content').closest('.absolute');
      if (!sticker) throw new Error('Sticker not found');

      fireEvent.keyDown(sticker, { key: 'Delete', shiftKey: true });

      expect(mockRemoveWidget).not.toHaveBeenCalled();
      expect(mockShowConfirm).not.toHaveBeenCalled();
      expect(mockDeleteAllWidgets).not.toHaveBeenCalled();
      expect(windowHandler).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowHandler);
    }
  });

  it('cancels a queued animation frame on unmount mid-gesture', () => {
    const { unmount } = render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );
    const sticker = screen.getByText('Sticker Content').closest('.absolute');
    if (!sticker) throw new Error('Sticker not found');

    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockReturnValue(4242);
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');

    fireEvent(
      sticker,
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 })
    );
    act(() => {
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 1,
          clientX: 20,
          clientY: 20,
        })
      );
    });
    expect(rafSpy).toHaveBeenCalled();

    cancelSpy.mockClear();
    unmount();
    expect(cancelSpy).toHaveBeenCalledWith(4242);

    rafSpy.mockRestore();
    cancelSpy.mockRestore();
  });

  it('does not remove sticker on widget-escape-press for a different ID', () => {
    render(
      <DraggableSticker widget={mockWidget}>
        <div>Sticker Content</div>
      </DraggableSticker>
    );

    const event = new CustomEvent('widget-escape-press', {
      detail: { widgetId: 'other-sticker' },
    });
    act(() => {
      window.dispatchEvent(event);
    });

    expect(mockRemoveWidget).not.toHaveBeenCalled();
  });
});

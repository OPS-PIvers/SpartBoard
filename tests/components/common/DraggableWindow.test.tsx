import { render, screen, fireEvent, act } from '@testing-library/react';
import { DraggableWindow } from '@/components/common/DraggableWindow';
import { WidgetData, GlobalStyle } from '@/types';
import {
  DashboardContext,
  DashboardContextValue,
} from '@/context/DashboardContextValue';
import { useDialog } from '@/context/useDialog';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { resetSettingsCloseSignal } from '@/components/settings/settingsCloseSignal';
import { Z_INDEX } from '@/config/zIndex';

vi.mock('@/context/useDialog', () => ({
  useDialog: vi.fn(),
}));

vi.mock('lucide-react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('lucide-react')>();
  return {
    ...actual,
    Settings: () => <span data-testid="settings-icon">Settings</span>,
    X: () => <span data-testid="close-icon">Close</span>,
    ChevronRight: () => <span data-testid="chevron-icon">Chevron</span>,
    Columns: () => <span data-testid="columns-icon" />,
    Grid2x2: () => <span data-testid="grid-icon" />,
    Sidebar: () => <span data-testid="sidebar-icon" />,
    Columns3: () => <span data-testid="columns3-icon" />,
    SquareSplitVertical: () => <span data-testid="split-icon" />,
    LayoutTemplate: () => <span data-testid="layout-template-icon" />,
    Layout: () => <span data-testid="priority-icon" />,
  };
});

vi.mock('@/hooks/useScreenshot', () => ({
  useScreenshot: () => ({
    takeScreenshot: vi.fn(),
    isFlashing: false,
    isCapturing: false,
  }),
}));

describe('DraggableWindow (Tests folder)', () => {
  const mockWidget: WidgetData = {
    id: 'test-widget',
    type: 'text',
    x: 100,
    y: 100,
    w: 200,
    h: 200,
    z: 1,
    flipped: false,
    minimized: false,
    maximized: false,
    transparency: 1,
    config: { content: 'test', bgColor: 'white', fontSize: 16 },
  };

  const mockGlobalStyle = {
    fontFamily: 'sans',
    windowTransparency: 1,
    windowBorderRadius: 'md',
    dockTransparency: 0.5,
    dockBorderRadius: 'full',
    dockTextColor: '#000000',
    dockTextShadow: false,
  } as GlobalStyle;

  const mockContext = {
    updateWidget: vi.fn(),
    removeWidget: vi.fn(),
    duplicateWidget: vi.fn(),
    bringToFront: vi.fn(),
    addToast: vi.fn(),
    resetWidgetSize: vi.fn(),
    selectedWidgetId: null,
    setSelectedWidgetId: vi.fn(),
    zoom: 1,
    panOffset: { x: 0, y: 0 },
    setPanOffset: vi.fn(),
  };

  const mockShowConfirm = vi.fn().mockResolvedValue(true);

  beforeEach(() => {
    resetSettingsCloseSignal();
    vi.clearAllMocks();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.mocked(useDialog).mockReturnValue({
      currentDialog: null,
      showAlert: vi.fn().mockResolvedValue(undefined),
      showConfirm: mockShowConfirm,
      showPrompt: vi.fn().mockResolvedValue(null),
    });
  });

  it('renders toolbar buttons in the correct order', () => {
    render(
      <DashboardContext.Provider
        value={
          {
            ...mockContext,
            selectedWidgetId: mockWidget.id,
          } as unknown as DashboardContextValue
        }
      >
        <DraggableWindow
          widget={mockWidget}
          title="Test Widget"
          globalStyle={mockGlobalStyle}
        >
          <div>Content</div>
        </DraggableWindow>
      </DashboardContext.Provider>
    );

    const settingsIcon = screen.getByTestId('settings-icon');
    const closeIcon = screen.getByTestId('close-icon');

    expect(settingsIcon).toBeInTheDocument();
    expect(closeIcon).toBeInTheDocument();

    const settingsBtn = settingsIcon.closest('button');
    const closeBtn = closeIcon.closest('button');

    const toolbarContainer = screen
      .getByTestId('settings-icon')
      .closest('[data-settings-exclude]');
    const allButtons = Array.from(
      toolbarContainer?.querySelectorAll('button') ?? []
    );

    if (!settingsBtn || !closeBtn) {
      throw new Error('Buttons not found');
    }

    expect(allButtons.indexOf(settingsBtn)).toBeLessThan(
      allButtons.indexOf(closeBtn)
    );
  });

  it('draws the keyboard focus mark as an outline, not the overridden shadow ring', () => {
    render(
      <DashboardContext.Provider
        value={mockContext as unknown as DashboardContextValue}
      >
        <DraggableWindow
          widget={mockWidget}
          title="Focused Widget"
          globalStyle={mockGlobalStyle}
        >
          <div data-testid="focus-content">Content</div>
        </DraggableWindow>
      </DashboardContext.Provider>
    );
    const card = screen
      .getByTestId('focus-content')
      .closest('.widget') as HTMLElement;
    expect(card).toHaveClass(
      'focus-visible:outline-2',
      'focus-visible:outline-blue-500'
    );
    expect(card).not.toHaveClass('focus-visible:outline-hidden');
    expect(card).toHaveClass('data-pointer-focus:outline-none!');
    expect(card).not.toHaveAttribute('data-pointer-focus');
    fireEvent.pointerDown(card);
    expect(card).toHaveAttribute('data-pointer-focus');
    fireEvent.blur(card);
    expect(card).not.toHaveAttribute('data-pointer-focus');
  });

  it('uses portal and correct z-index when maximized', () => {
    const maximizedWidget = { ...mockWidget, maximized: true };

    render(
      <DashboardContext.Provider
        value={mockContext as unknown as DashboardContextValue}
      >
        <div id="dashboard-root">
          <DraggableWindow
            widget={maximizedWidget}
            title="Maximized Widget"
            globalStyle={mockGlobalStyle}
          >
            <div data-testid="maximized-content">Maximized Content</div>
          </DraggableWindow>
        </div>
      </DashboardContext.Provider>
    );

    const dashboardRoot = document.getElementById('dashboard-root');
    const content = screen.getByTestId('maximized-content');

    expect(dashboardRoot).not.toContainElement(content);
    expect(document.body).toContainElement(content);

    const widgetCard = content.closest('.widget') as HTMLElement;
    expect(widgetCard.style.zIndex).toBe(String(Z_INDEX.maximized));

    expect(widgetCard.style.width).toBe('100vw');
    expect(widgetCard.style.height).toBe('100vh');
    expect(widgetCard.style.left).toBe('0px');
    expect(widgetCard.style.top).toBe('0px');
    const focusMark = screen.getByTestId('maximized-focus-outline');
    expect(widgetCard).toContainElement(focusMark);
    expect(Number(focusMark.style.zIndex)).toBeGreaterThan(
      Z_INDEX.widgetInternalOverlay
    );
  });

  it('applies universal style properties to wrapper and content', () => {
    const styledWidget = {
      ...mockWidget,
      backgroundColor: 'bg-emerald-50' as const,
      fontFamily: 'comic' as const,
      baseTextSize: '2xl' as const,
    };

    render(
      <DashboardContext.Provider
        value={mockContext as unknown as DashboardContextValue}
      >
        <DraggableWindow
          widget={styledWidget}
          globalStyle={mockGlobalStyle}
          title="Test Styled Widget"
        >
          <div data-testid="styled-content">Content</div>
        </DraggableWindow>
      </DashboardContext.Provider>
    );

    const content = screen.getByTestId('styled-content');

    const dragSurface = content.closest(
      '[data-testid="drag-surface"]'
    ) as HTMLElement;
    expect(dragSurface.className).toContain('font-comic');
    const scope = content.closest('.widget-text-scope') as HTMLElement;
    expect(scope.style.getPropertyValue('--widget-text-scale')).toBe('1.5');

    const widgetCard = content.closest('.widget') as HTMLElement;
    expect(widgetCard.style.backgroundColor).toMatch(/^rgba?\(236, 253, 245/);
  });

  it('keeps an explicitly chosen frame color opaque at zero transparency', () => {
    const styledWidget = {
      ...mockWidget,
      transparency: 0,
      backgroundColor: 'bg-emerald-50' as const,
    };

    render(
      <DashboardContext.Provider
        value={mockContext as unknown as DashboardContextValue}
      >
        <DraggableWindow
          widget={styledWidget}
          globalStyle={{ ...mockGlobalStyle, windowTransparency: 0 }}
          title="Opaque Frame Widget"
        >
          <div data-testid="opaque-content">Content</div>
        </DraggableWindow>
      </DashboardContext.Provider>
    );

    const widgetCard = screen
      .getByTestId('opaque-content')
      .closest('.widget') as HTMLElement;
    expect(widgetCard.style.backgroundColor).toBe('rgb(236, 253, 245)');
  });

  it('leaves the default glass frame on the transparency slider', () => {
    render(
      <DashboardContext.Provider
        value={mockContext as unknown as DashboardContextValue}
      >
        <DraggableWindow
          widget={{ ...mockWidget, transparency: 0.4 }}
          globalStyle={mockGlobalStyle}
          title="Default Frame Widget"
        >
          <div data-testid="default-frame-content">Content</div>
        </DraggableWindow>
      </DashboardContext.Provider>
    );

    const widgetCard = screen
      .getByTestId('default-frame-content')
      .closest('.widget') as HTMLElement;
    expect(widgetCard.style.backgroundColor).toBe('rgba(255, 255, 255, 0.4)');
  });

  describe('Pin feature', () => {
    const renderWithToolbar = (
      widgetOverrides: Partial<WidgetData> = {},
      contextOverrides: Partial<typeof mockContext> = {}
    ) => {
      const widget = { ...mockWidget, ...widgetOverrides };
      return render(
        <DashboardContext.Provider
          value={
            {
              ...mockContext,
              selectedWidgetId: widget.id,
              ...contextOverrides,
            } as unknown as DashboardContextValue
          }
        >
          <DraggableWindow
            widget={widget}
            title="Test Widget"
            globalStyle={mockGlobalStyle}
          >
            <div data-testid="widget-content">Content</div>
          </DraggableWindow>
        </DashboardContext.Provider>
      );
    };

    it('renders pin button in toolbar when widget is selected', () => {
      renderWithToolbar();

      const pinButton = screen.getByLabelText(/pin position/i);
      expect(pinButton).toBeInTheDocument();
    });

    it('shows unpin label when widget is pinned', () => {
      renderWithToolbar({ isPinned: true });

      const unpinButton = screen.getByLabelText(/unpin position/i);
      expect(unpinButton).toBeInTheDocument();
    });

    it('calls updateWidget with isPinned toggle when pin button is clicked', () => {
      renderWithToolbar();

      const pinButton = screen.getByLabelText(/pin position/i);
      fireEvent.click(pinButton);

      expect(mockContext.updateWidget).toHaveBeenCalledWith('test-widget', {
        isPinned: true,
      });
    });

    it('calls updateWidget to unpin when pinned widget pin button is clicked', () => {
      renderWithToolbar({ isPinned: true });

      const unpinButton = screen.getByLabelText(/unpin position/i);
      fireEvent.click(unpinButton);

      expect(mockContext.updateWidget).toHaveBeenCalledWith('test-widget', {
        isPinned: false,
      });
    });

    it('applies active styling when pinned', () => {
      renderWithToolbar({ isPinned: true });

      const unpinButton = screen.getByLabelText(/unpin position/i);
      expect(unpinButton.className).toContain('bg-amber-500/20');
      expect(unpinButton.className).toContain('text-amber-600');
    });

    it('disables pin button when widget is admin-locked', () => {
      renderWithToolbar({ isLocked: true });

      const pinButton = screen.getByLabelText(/pin position/i);
      expect(pinButton).toBeDisabled();
    });

    it('hides resize handles when pinned', () => {
      renderWithToolbar({ isPinned: true });

      const resizeHandles = document.querySelectorAll('.resize-handle');
      expect(resizeHandles).toHaveLength(0);
    });

    it('shows resize handles when not pinned', () => {
      renderWithToolbar();

      const resizeHandles = document.querySelectorAll('.resize-handle');
      expect(resizeHandles.length).toBeGreaterThan(0);
    });

    it('disables snap layout button when pinned', () => {
      renderWithToolbar({ isPinned: true });

      const snapButton = screen.getByLabelText(/snap layout/i);
      expect(snapButton).toBeDisabled();
    });

    it('does not disable close button when pinned', () => {
      renderWithToolbar({ isPinned: true });

      const closeButton = screen.getByLabelText(/close/i);
      expect(closeButton).not.toBeDisabled();
    });

    it('toggles pin via Alt+P keyboard shortcut (widget-keyboard-action)', () => {
      renderWithToolbar();

      act(() => {
        const event = new CustomEvent('widget-keyboard-action', {
          detail: { widgetId: 'test-widget', key: 'Pin', shiftKey: false },
        });
        window.dispatchEvent(event);
      });

      expect(mockContext.updateWidget).toHaveBeenCalledWith('test-widget', {
        isPinned: true,
      });
    });

    it('does not toggle pin via Alt+P when widget is locked', () => {
      renderWithToolbar({ isLocked: true });

      act(() => {
        const event = new CustomEvent('widget-keyboard-action', {
          detail: { widgetId: 'test-widget', key: 'Pin', shiftKey: false },
        });
        window.dispatchEvent(event);
      });

      expect(mockContext.updateWidget).not.toHaveBeenCalled();
    });

    it('sets data-widget-portal only on the title input, not on surrounding action buttons', () => {
      renderWithToolbar();

      const titleEl = screen.getByText('Test Widget');
      fireEvent.click(titleEl);

      const titleInput = document.querySelector<HTMLInputElement>(
        'input[data-widget-portal]'
      );
      expect(titleInput).not.toBeNull();

      const pinButton = screen.getByLabelText(/pin position/i);
      expect(pinButton.closest('[data-widget-portal]')).toBeNull();
    });
  });

  describe('Pinned visual indicator', () => {
    const renderWidget = (widgetOverrides: Partial<WidgetData> = {}) => {
      const widget = { ...mockWidget, ...widgetOverrides };
      return render(
        <DashboardContext.Provider
          value={mockContext as unknown as DashboardContextValue}
        >
          <DraggableWindow
            widget={widget}
            title="Test Widget"
            globalStyle={mockGlobalStyle}
          >
            <div data-testid="widget-content">Content</div>
          </DraggableWindow>
        </DashboardContext.Provider>
      );
    };

    beforeEach(() => {
      sessionStorage.clear();
    });

    it('renders the corner pin glyph when widget is pinned', () => {
      renderWidget({ isPinned: true });
      expect(screen.getByTestId('pinned-indicator')).toBeInTheDocument();
    });

    it('does not render the corner pin glyph when widget is unpinned', () => {
      renderWidget({ isPinned: false });
      expect(screen.queryByTestId('pinned-indicator')).not.toBeInTheDocument();
    });

    it('does not render the corner pin glyph when pinned widget is maximized', () => {
      renderWidget({ isPinned: true, maximized: true });
      expect(screen.queryByTestId('pinned-indicator')).not.toBeInTheDocument();
    });

    it('renders pinned blocker zones with not-allowed cursor when pinned', () => {
      renderWidget({ isPinned: true });
      const corner = screen.getByTestId('pinned-blocker-se');
      expect(corner.style.cursor).toBe('not-allowed');
    });

    it('does not render pinned blocker zones when unpinned', () => {
      renderWidget({ isPinned: false });
      expect(screen.queryByTestId('pinned-blocker-se')).not.toBeInTheDocument();
    });

    it('brightens the pin glyph on blocker hover', () => {
      renderWidget({ isPinned: true });
      const glyph = screen.getByTestId('pinned-indicator');
      const corner = screen.getByTestId('pinned-blocker-se');

      expect(glyph.style.opacity).toBe('0.4');
      fireEvent.pointerEnter(corner);
      expect(glyph.style.opacity).toBe('1');
      fireEvent.pointerLeave(corner);
      expect(glyph.style.opacity).toBe('0.4');
    });

    it('shows the tooltip on first pointerdown and not on a fresh widget within the same session', () => {
      renderWidget({ isPinned: true });
      const corner = screen.getByTestId('pinned-blocker-se');

      fireEvent.pointerDown(corner, { clientX: 100, clientY: 200 });
      expect(screen.getByTestId('pinned-tooltip')).toBeInTheDocument();
      expect(sessionStorage.getItem('spart_pinned_tip_shown')).toBe('true');

      const second = renderWidget({ isPinned: true });
      const secondCorner = second.getAllByTestId('pinned-blocker-se')[1];
      fireEvent.pointerDown(secondCorner, { clientX: 50, clientY: 50 });
      expect(screen.getAllByTestId('pinned-tooltip')).toHaveLength(1);
    });

    it('auto-dismisses the tooltip after the timeout', () => {
      vi.useFakeTimers();
      try {
        renderWidget({ isPinned: true });
        const corner = screen.getByTestId('pinned-blocker-se');
        fireEvent.pointerDown(corner, { clientX: 100, clientY: 200 });
        expect(screen.getByTestId('pinned-tooltip')).toBeInTheDocument();

        act(() => {
          vi.advanceTimersByTime(3500);
        });
        expect(screen.queryByTestId('pinned-tooltip')).not.toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it('resets hover-brighten state when the widget is unpinned mid-hover', () => {
      const { rerender } = renderWidget({ isPinned: true });
      const corner = screen.getByTestId('pinned-blocker-se');
      const glyph = screen.getByTestId('pinned-indicator');

      fireEvent.pointerEnter(corner);
      expect(glyph.style.opacity).toBe('1');

      rerender(
        <DashboardContext.Provider
          value={mockContext as unknown as DashboardContextValue}
        >
          <DraggableWindow
            widget={{ ...mockWidget, isPinned: false }}
            title="Test Widget"
            globalStyle={mockGlobalStyle}
          >
            <div data-testid="widget-content">Content</div>
          </DraggableWindow>
        </DashboardContext.Provider>
      );
      expect(screen.queryByTestId('pinned-indicator')).not.toBeInTheDocument();

      rerender(
        <DashboardContext.Provider
          value={mockContext as unknown as DashboardContextValue}
        >
          <DraggableWindow
            widget={{ ...mockWidget, isPinned: true }}
            title="Test Widget"
            globalStyle={mockGlobalStyle}
          >
            <div data-testid="widget-content">Content</div>
          </DraggableWindow>
        </DashboardContext.Provider>
      );
      const reGlyph = screen.getByTestId('pinned-indicator');
      expect(reGlyph.style.opacity).toBe('0.4');
    });

    it('does not call updateWidget when blocker zones receive pointerdown', () => {
      renderWidget({ isPinned: true });
      const corner = screen.getByTestId('pinned-blocker-se');
      fireEvent.pointerDown(corner, { clientX: 0, clientY: 0 });
      expect(mockContext.updateWidget).not.toHaveBeenCalled();
    });

    it('caps tooltip at one show per mount when sessionStorage is unavailable', () => {
      const getItemSpy = vi
        .spyOn(Storage.prototype, 'getItem')
        .mockImplementation(() => {
          throw new Error('sessionStorage disabled');
        });
      const setItemSpy = vi
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(() => {
          throw new Error('sessionStorage disabled');
        });

      try {
        renderWidget({ isPinned: true });
        const corner = screen.getByTestId('pinned-blocker-se');

        fireEvent.pointerDown(corner, { clientX: 100, clientY: 200 });
        expect(screen.getByTestId('pinned-tooltip')).toBeInTheDocument();

        fireEvent.pointerDown(corner, { clientX: 50, clientY: 50 });
        expect(screen.getAllByTestId('pinned-tooltip')).toHaveLength(1);
      } finally {
        getItemSpy.mockRestore();
        setItemSpy.mockRestore();
      }
    });
  });

  describe('Alt+Delete keyboard shortcut', () => {
    const renderWidget = (widgetOverrides: Partial<WidgetData> = {}) => {
      const widget = { ...mockWidget, ...widgetOverrides };
      return render(
        <DashboardContext.Provider
          value={mockContext as unknown as DashboardContextValue}
        >
          <DraggableWindow
            widget={widget}
            title="Test Widget"
            globalStyle={mockGlobalStyle}
          >
            <div data-testid="widget-content">Content</div>
          </DraggableWindow>
        </DashboardContext.Provider>
      );
    };

    it('does NOT call showConfirm for Alt+Delete (DashboardView owns that shortcut)', () => {
      renderWidget();
      const widgetEl = screen.getByTestId('widget-content').closest('.widget');
      if (!widgetEl) throw new Error('.widget element not found');

      fireEvent.keyDown(widgetEl, { key: 'Delete', altKey: true });

      expect(mockShowConfirm).not.toHaveBeenCalled();
    });

    it('does NOT call showConfirm for Alt+Backspace (DashboardView owns that shortcut)', () => {
      renderWidget();
      const widgetEl = screen.getByTestId('widget-content').closest('.widget');
      if (!widgetEl) throw new Error('.widget element not found');

      fireEvent.keyDown(widgetEl, { key: 'Backspace', altKey: true });

      expect(mockShowConfirm).not.toHaveBeenCalled();
    });
  });

  describe('handleCustomKeyboard Escape on locked/read-only board', () => {
    const renderLocked = (widgetOverrides: Partial<WidgetData> = {}) => {
      const widget = { ...mockWidget, ...widgetOverrides, isLocked: true };
      return render(
        <DashboardContext.Provider
          value={
            {
              ...mockContext,
              selectedWidgetId: widget.id,
            } as unknown as DashboardContextValue
          }
        >
          <DraggableWindow
            widget={widget}
            title="Test Widget"
            globalStyle={mockGlobalStyle}
          >
            <div data-testid="widget-content">Content</div>
          </DraggableWindow>
        </DashboardContext.Provider>
      );
    };

    it('does not call updateWidget to minimize when Escape widget-keyboard-action fires on a locked widget', () => {
      renderLocked();

      act(() => {
        window.dispatchEvent(
          new CustomEvent('widget-keyboard-action', {
            detail: { widgetId: 'test-widget', key: 'Escape', shiftKey: false },
          })
        );
      });

      expect(mockContext.updateWidget).not.toHaveBeenCalled();
    });

    it('calls updateWidget({ flipped: false }) when Escape fires on a per-widget-locked flipped widget (escape-trapped-settings fix)', () => {
      renderLocked({ flipped: true });

      act(() => {
        window.dispatchEvent(
          new CustomEvent('widget-keyboard-action', {
            detail: { widgetId: 'test-widget', key: 'Escape', shiftKey: false },
          })
        );
      });

      expect(mockContext.updateWidget).toHaveBeenCalledWith('test-widget', {
        flipped: false,
      });
    });

    it('does not call updateWidget when Escape fires on a read-only board (isActiveBoardReadOnly path)', () => {
      const widget = { ...mockWidget, isLocked: false };
      render(
        <DashboardContext.Provider
          value={
            {
              ...mockContext,
              selectedWidgetId: widget.id,
              isActiveBoardReadOnly: true,
            } as unknown as DashboardContextValue
          }
        >
          <DraggableWindow
            widget={widget}
            title="Test Widget"
            globalStyle={mockGlobalStyle}
          >
            <div data-testid="widget-content">Content</div>
          </DraggableWindow>
        </DashboardContext.Provider>
      );

      act(() => {
        window.dispatchEvent(
          new CustomEvent('widget-keyboard-action', {
            detail: { widgetId: 'test-widget', key: 'Escape', shiftKey: false },
          })
        );
      });

      expect(mockContext.updateWidget).not.toHaveBeenCalled();
    });

    it('does not call updateWidget to unflip when Escape fires on a read-only board with a flipped widget', () => {
      const widget = { ...mockWidget, isLocked: false, flipped: true };
      render(
        <DashboardContext.Provider
          value={
            {
              ...mockContext,
              selectedWidgetId: widget.id,
              isActiveBoardReadOnly: true,
            } as unknown as DashboardContextValue
          }
        >
          <DraggableWindow
            widget={widget}
            title="Test Widget"
            globalStyle={mockGlobalStyle}
          >
            <div data-testid="widget-content">Content</div>
          </DraggableWindow>
        </DashboardContext.Provider>
      );

      act(() => {
        window.dispatchEvent(
          new CustomEvent('widget-keyboard-action', {
            detail: { widgetId: 'test-widget', key: 'Escape', shiftKey: false },
          })
        );
      });

      expect(mockContext.updateWidget).not.toHaveBeenCalled();
    });

    it('does not call updateWidget when Escape fires via the React onKeyDown handler on a per-widget-locked widget', () => {
      const widget = { ...mockWidget, isLocked: true };
      render(
        <DashboardContext.Provider
          value={
            {
              ...mockContext,
              selectedWidgetId: widget.id,
            } as unknown as DashboardContextValue
          }
        >
          <DraggableWindow
            widget={widget}
            title="Test Widget"
            globalStyle={mockGlobalStyle}
          >
            <div data-testid="widget-content">Content</div>
          </DraggableWindow>
        </DashboardContext.Provider>
      );

      const widgetEl = screen.getByTestId('widget-content').closest('.widget');
      if (!widgetEl) throw new Error('.widget element not found');
      fireEvent.keyDown(widgetEl, { key: 'Escape' });

      expect(mockContext.updateWidget).not.toHaveBeenCalled();
    });
  });

  describe('handleCustomKeyboard Escape priority (showConfirm vs. flipped)', () => {
    const renderFlipped = () =>
      render(
        <DashboardContext.Provider
          value={
            {
              ...mockContext,
              selectedWidgetId: mockWidget.id,
            } as unknown as DashboardContextValue
          }
        >
          <DraggableWindow
            widget={{ ...mockWidget, flipped: true }}
            title="Test Widget"
            globalStyle={mockGlobalStyle}
          >
            <div data-testid="widget-content">Content</div>
          </DraggableWindow>
        </DashboardContext.Provider>
      );

    it('dismisses an open delete-confirm dialog via Escape even while the settings panel is also open (flipped)', () => {
      renderFlipped();

      act(() => {
        window.dispatchEvent(
          new CustomEvent('widget-keyboard-action', {
            detail: { widgetId: 'test-widget', key: 'Delete', shiftKey: false },
          })
        );
      });
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();

      act(() => {
        window.dispatchEvent(
          new CustomEvent('widget-keyboard-action', {
            detail: { widgetId: 'test-widget', key: 'Escape', shiftKey: false },
          })
        );
      });

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(mockContext.updateWidget).not.toHaveBeenCalledWith('test-widget', {
        flipped: false,
      });
    });
  });

  describe('Toolbar button lock guards', () => {
    const renderLocked = (widgetOverrides: Partial<WidgetData> = {}) => {
      const widget = { ...mockWidget, isLocked: true, ...widgetOverrides };
      return render(
        <DashboardContext.Provider
          value={
            {
              ...mockContext,
              selectedWidgetId: widget.id,
            } as unknown as DashboardContextValue
          }
        >
          <DraggableWindow
            widget={widget}
            title="Test Widget"
            globalStyle={mockGlobalStyle}
          >
            <div data-testid="widget-content">Content</div>
          </DraggableWindow>
        </DashboardContext.Provider>
      );
    };

    it('disables the settings gear button when widget is locked', () => {
      renderLocked();
      expect(screen.getByLabelText(/^settings/i)).toBeDisabled();
    });

    it('does not call updateWidget when the locked settings gear button is clicked (early-return guard)', () => {
      renderLocked();
      fireEvent.click(screen.getByLabelText(/^settings/i));
      expect(mockContext.updateWidget).not.toHaveBeenCalled();
    });

    it('disables the annotate button when widget is locked', () => {
      renderLocked();
      expect(screen.getByLabelText(/^annotate/i)).toBeDisabled();
    });

    it('disables the duplicate button when widget is locked', () => {
      renderLocked();
      expect(screen.getByLabelText(/^duplicate$/i)).toBeDisabled();
    });

    it('does not call duplicateWidget when the locked duplicate button is clicked (early-return guard)', () => {
      renderLocked();
      fireEvent.click(screen.getByLabelText(/^duplicate$/i));
      expect(mockContext.duplicateWidget).not.toHaveBeenCalled();
    });

    it('disables the minimize button when widget is locked', () => {
      renderLocked();
      expect(screen.getByLabelText(/^minimize/i)).toBeDisabled();
    });

    it('does not call updateWidget when the locked minimize button is clicked (early-return guard)', () => {
      renderLocked();
      fireEvent.click(screen.getByLabelText(/^minimize/i));
      expect(mockContext.updateWidget).not.toHaveBeenCalled();
    });
  });
});

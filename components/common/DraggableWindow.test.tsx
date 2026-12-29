import '@testing-library/jest-dom/vitest';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { createPortal } from 'react-dom';
import {
  render,
  screen,
  waitFor,
  fireEvent,
  cleanup,
  act,
} from '@testing-library/react';
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  type Mock,
  type MockInstance,
} from 'vitest';
import { DraggableWindow } from './DraggableWindow';
import { useWidgetPageAnnotation } from './widgetPageAnnotation';
import { openSelectMenu } from '@/utils/selectMenu';
import { setTourRunning } from '@/components/tours/tourState';
import { WidgetData, GlobalStyle } from '@/types';
import {
  DashboardContext,
  DashboardContextValue,
} from '@/context/DashboardContextValue';
import {
  incrementOpenModalCount,
  decrementOpenModalCount,
  getOpenModalCount,
} from './modalStore';

const { mockTakeScreenshot, mockUseScreenshot } = vi.hoisted(() => ({
  mockTakeScreenshot: vi.fn(),
  mockUseScreenshot: vi.fn(),
}));

vi.mock('@/hooks/useScreenshot', () => ({
  useScreenshot: (...args: unknown[]) => {
    mockUseScreenshot(...args);
    return {
      takeScreenshot: mockTakeScreenshot,
      isFlashing: false,
      isCapturing: false,
    };
  },
}));

vi.mock('@/utils/selectMenu', () => ({
  openSelectMenu: vi.fn(() => true),
}));

vi.mock('@/hooks/useClickOutside', () => ({
  useClickOutside: vi.fn(),
}));

const { mockGetLocalIsoDate, defaultGetLocalIsoDate } = vi.hoisted(() => ({
  mockGetLocalIsoDate: vi.fn<() => string>(),
  defaultGetLocalIsoDate: { current: (): string => '' },
}));

vi.mock('@/utils/localDate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/localDate')>();
  defaultGetLocalIsoDate.current = actual.getLocalIsoDate;
  mockGetLocalIsoDate.mockImplementation(actual.getLocalIsoDate);
  return {
    ...actual,
    getLocalIsoDate: mockGetLocalIsoDate,
  };
});

interface GlassCardProps {
  children: React.ReactNode;
  className?: string;
  onPointerDown?: (e: React.PointerEvent) => void;
  onPointerDownCapture?: (e: React.PointerEvent) => void;
  onPointerMoveCapture?: (e: React.PointerEvent) => void;
  onPointerUpCapture?: (e: React.PointerEvent) => void;
  onPointerCancelCapture?: (e: React.PointerEvent) => void;
  onClick?: (e: React.MouseEvent) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  onTouchStart?: (e: React.TouchEvent) => void;
  onTouchEnd?: (e: React.TouchEvent) => void;
  onTouchMove?: (e: React.TouchEvent) => void;
  style?: React.CSSProperties;
}

interface HTMLElementWithCapture extends HTMLDivElement {
  setPointerCapture: (id: number) => void;
  hasPointerCapture: (id: number) => boolean;
  releasePointerCapture: (id: number) => void;
}

vi.mock('./GlassCard', () => {
  const GlassCard = React.forwardRef<
    HTMLDivElement,
    GlassCardProps & { tabIndex?: number; role?: string; 'aria-label'?: string }
  >(
    (
      {
        children,
        className,
        onPointerDown,
        onPointerDownCapture,
        onPointerMoveCapture,
        onPointerUpCapture,
        onPointerCancelCapture,
        onClick,
        onKeyDown,
        onTouchStart,
        onTouchEnd,
        onTouchMove,
        style,
        tabIndex,
        role,
        'aria-label': ariaLabel,
      },
      ref
    ) => (
      <div
        ref={ref}
        role={role}
        aria-label={ariaLabel}
        tabIndex={tabIndex}
        data-testid="draggable-window"
        className={className}
        onPointerDown={onPointerDown}
        onPointerDownCapture={onPointerDownCapture}
        onPointerMoveCapture={onPointerMoveCapture}
        onPointerUpCapture={onPointerUpCapture}
        onPointerCancelCapture={onPointerCancelCapture}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchMove={onTouchMove}
        style={style}
      >
        {children}
      </div>
    )
  );
  GlassCard.displayName = 'GlassCard';
  return { GlassCard };
});

const { annotationCanvasSizeProps } = vi.hoisted(() => ({
  annotationCanvasSizeProps: [] as Array<{
    canvasWidth: number;
    canvasHeight: number;
  }>,
}));

vi.mock('./AnnotationCanvas', () => ({
  AnnotationCanvas: (props: { canvasWidth: number; canvasHeight: number }) => {
    annotationCanvasSizeProps.push({
      canvasWidth: props.canvasWidth,
      canvasHeight: props.canvasHeight,
    });
    return <div data-testid="annotation-canvas" />;
  },
}));

const mockWidget: WidgetData = {
  id: 'test-widget',
  type: 'clock',
  x: 100,
  y: 100,
  w: 200,
  h: 200,
  z: 1,
  flipped: false,
  config: {
    format24: true,
    showSeconds: true,
  },
};

const mockGlobalStyle: GlobalStyle = {
  fontFamily: 'sans',
  windowTransparency: 0.8,
  windowBorderRadius: '2xl',
  dockTransparency: 0.4,
  dockBorderRadius: 'full',
  dockTextColor: '#334155',
  dockTextShadow: false,
};

describe('DraggableWindow', () => {
  let mockUpdateWidget: Mock<
    (id: string, updates: Partial<WidgetData>) => void
  >;
  let mockRemoveWidget: Mock<(id: string) => void>;
  let mockDuplicateWidget: Mock<(id: string) => void>;
  let mockBringToFront: Mock<(id: string) => void>;
  let mockAddToast: Mock<
    (message: string, type?: 'info' | 'success' | 'error') => void
  >;
  let mockResetWidgetSize: Mock<(id: string) => void>;
  let mockSetSelectedWidgetId: Mock<(id: string | null) => void>;
  let activeElementSpy: MockInstance;

  beforeEach(() => {
    mockUpdateWidget = vi.fn();
    mockRemoveWidget = vi.fn();
    mockDuplicateWidget = vi.fn();
    mockBringToFront = vi.fn();
    mockAddToast = vi.fn();
    mockResetWidgetSize = vi.fn();
    mockSetSelectedWidgetId = vi.fn();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 0;
    });
    vi.clearAllMocks();
    mockGetLocalIsoDate.mockReset();
    mockGetLocalIsoDate.mockImplementation(defaultGetLocalIsoDate.current);
    annotationCanvasSizeProps.length = 0;
    activeElementSpy = vi.spyOn(document, 'activeElement', 'get');
    activeElementSpy.mockReturnValue(null);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const renderComponent = (
    widgetProps: Partial<WidgetData> = {},
    children: React.ReactNode = <div>Content</div>,
    selectedWidgetId: string | null = null
  ) => {
    const widget = { ...mockWidget, ...widgetProps };
    return render(
      <DashboardContext.Provider
        value={
          {
            updateWidget: mockUpdateWidget,
            removeWidget: mockRemoveWidget,
            duplicateWidget: mockDuplicateWidget,
            bringToFront: mockBringToFront,
            addToast: mockAddToast,
            resetWidgetSize: mockResetWidgetSize,
            selectedWidgetId,
            setSelectedWidgetId: mockSetSelectedWidgetId,
            zoom: 1,
            panOffset: { x: 0, y: 0 },
          } as unknown as DashboardContextValue
        }
      >
        <DraggableWindow
          widget={widget}
          title="Test Widget"
          globalStyle={mockGlobalStyle}
        >
          {children}
        </DraggableWindow>
      </DashboardContext.Provider>
    );
  };

  it('exposes a high-contrast focus-visible outline for keyboard users', () => {
    renderComponent();
    const windowEl = screen.getByTestId('draggable-window');
    expect(windowEl.className).toContain('focus-visible:outline-2');
    expect(windowEl.className).toContain('focus-visible:outline-blue-500');
    expect(windowEl.className).toContain('focus-visible:outline-offset-2');
    expect(windowEl.className).not.toContain('ring-blue-400/50');
  });

  it('updates position on pointer drag (using direct DOM manipulation for standard widgets)', async () => {
    renderComponent();

    const dragSurface = screen.getByTestId(
      'drag-surface'
    ) as unknown as HTMLElementWithCapture;
    const windowEl = screen.getByTestId('draggable-window');

    dragSurface.setPointerCapture = vi.fn();
    dragSurface.hasPointerCapture = vi.fn().mockReturnValue(true);
    dragSurface.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(dragSurface, {
      clientX: 110,
      clientY: 110,
      pointerId: 1,
    });

    fireEvent.pointerMove(dragSurface, {
      clientX: 160,
      clientY: 160,
      pointerId: 1,
    });

    expect(mockUpdateWidget).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(windowEl.style.left).toBe('150px');
      expect(windowEl.style.top).toBe('150px');
    });

    fireEvent.pointerUp(dragSurface, { pointerId: 1 });

    await waitFor(() => {
      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'test-widget',
        expect.objectContaining({
          x: 150,
          y: 150,
        })
      );
    });
  });

  it('triggers real-time updates for position-aware widgets (e.g. catalyst)', async () => {
    const catalystWidget = {
      ...mockWidget,
      id: 'catalyst-1',
      type: 'catalyst' as const, // Force type
    };

    renderComponent(catalystWidget);

    const dragSurface = screen.getByTestId(
      'drag-surface'
    ) as unknown as HTMLElementWithCapture;
    dragSurface.setPointerCapture = vi.fn();
    dragSurface.hasPointerCapture = vi.fn().mockReturnValue(true);
    dragSurface.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(dragSurface, {
      clientX: 100,
      clientY: 100,
      pointerId: 1,
    });

    fireEvent.pointerMove(dragSurface, {
      clientX: 110,
      clientY: 110,
      pointerId: 1,
    });

    await waitFor(() => {
      expect(mockUpdateWidget).toHaveBeenCalledWith(
        'catalyst-1',
        expect.objectContaining({ x: 110, y: 110 })
      );
    });
  });

  it('clears global drag-state body class when host unmounts mid-gesture', () => {
    const { unmount } = renderComponent();

    const dragSurface = screen.getByTestId(
      'drag-surface'
    ) as unknown as HTMLElementWithCapture;
    dragSurface.setPointerCapture = vi.fn();
    dragSurface.hasPointerCapture = vi.fn().mockReturnValue(true);
    dragSurface.releasePointerCapture = vi.fn();

    document.body.classList.remove('is-dragging-widget');

    fireEvent.pointerDown(dragSurface, {
      clientX: 110,
      clientY: 110,
      pointerId: 1,
    });
    expect(document.body.classList.contains('is-dragging-widget')).toBe(true);

    unmount();

    expect(document.body.classList.contains('is-dragging-widget')).toBe(false);
  });

  it('cancels the pending long-press screenshot timer when the widget unmounts mid-press', () => {
    vi.useFakeTimers();
    try {
      const { unmount } = renderComponent();
      const windowEl = screen.getByTestId('draggable-window');

      fireEvent.pointerDown(windowEl, {
        clientX: 110,
        clientY: 110,
        pointerId: 1,
        pointerType: 'touch',
      });

      unmount();

      vi.advanceTimersByTime(700);

      expect(mockTakeScreenshot).not.toHaveBeenCalled();
      expect(mockSetSelectedWidgetId).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('still shows the screenshot tip when localStorage writes throw', () => {
    vi.useFakeTimers();
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new DOMException('blocked', 'SecurityError');
      });
    try {
      renderComponent({}, undefined, 'test-widget');
      expect(() =>
        fireEvent.click(screen.getByLabelText(/Take Screenshot/))
      ).not.toThrow();
      vi.advanceTimersByTime(1300);
      expect(mockAddToast).toHaveBeenCalledWith(expect.any(String), 'info');
    } finally {
      setItem.mockRestore();
      vi.useRealTimers();
    }
  });

  it('synthesizes drag teardown when a mouse pointermove arrives with buttons=0', async () => {
    renderComponent();

    const dragSurface = screen.getByTestId(
      'drag-surface'
    ) as unknown as HTMLElementWithCapture;
    const windowEl = screen.getByTestId('draggable-window');

    dragSurface.setPointerCapture = vi.fn();
    dragSurface.hasPointerCapture = vi.fn().mockReturnValue(true);
    dragSurface.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(dragSurface, {
      clientX: 110,
      clientY: 110,
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
    });
    expect(document.body.classList.contains('is-dragging-widget')).toBe(true);

    fireEvent.pointerMove(dragSurface, {
      clientX: 160,
      clientY: 160,
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
    });
    await waitFor(() => {
      expect(windowEl.style.left).toBe('150px');
    });

    const dropEvent = new PointerEvent('pointermove', {
      clientX: 300,
      clientY: 300,
      pointerId: 1,
      pointerType: 'mouse',
    });
    Object.defineProperty(dropEvent, 'buttons', { value: 0 });
    Object.defineProperty(dropEvent, 'pointerType', { value: 'mouse' });
    fireEvent(dragSurface, dropEvent);

    await waitFor(() => {
      expect(document.body.classList.contains('is-dragging-widget')).toBe(
        false
      );
    });

    fireEvent.pointerMove(dragSurface, {
      clientX: 500,
      clientY: 500,
      pointerId: 1,
    });
    expect(windowEl.style.left).toBe('150px');
    expect(windowEl.style.top).toBe('150px');
  });

  it('runs drag teardown when lostpointercapture fires mid-gesture', async () => {
    renderComponent();

    const dragSurface = screen.getByTestId(
      'drag-surface'
    ) as unknown as HTMLElementWithCapture;
    const windowEl = screen.getByTestId('draggable-window');

    dragSurface.setPointerCapture = vi.fn();
    dragSurface.hasPointerCapture = vi.fn().mockReturnValue(false);
    dragSurface.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(dragSurface, {
      clientX: 110,
      clientY: 110,
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
    });
    fireEvent.pointerMove(dragSurface, {
      clientX: 160,
      clientY: 160,
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
    });
    await waitFor(() => {
      expect(windowEl.style.left).toBe('150px');
    });

    fireEvent(
      dragSurface,
      new PointerEvent('lostpointercapture', { pointerId: 1 })
    );

    await waitFor(() => {
      expect(document.body.classList.contains('is-dragging-widget')).toBe(
        false
      );
    });

    fireEvent.pointerMove(dragSurface, {
      clientX: 500,
      clientY: 500,
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
    });
    expect(windowEl.style.left).toBe('150px');
    expect(windowEl.style.top).toBe('150px');
  });

  it('synthesizes resize teardown when a mouse pointermove arrives with buttons=0', async () => {
    renderComponent();

    const seHandleEl = document.querySelector('.cursor-se-resize');
    expect(seHandleEl).not.toBeNull();
    if (!seHandleEl) return;
    const seHandle = seHandleEl as unknown as HTMLElementWithCapture;
    const windowEl = screen.getByTestId('draggable-window');

    seHandle.setPointerCapture = vi.fn();
    seHandle.hasPointerCapture = vi.fn().mockReturnValue(true);
    seHandle.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(seHandle, {
      clientX: 200,
      clientY: 200,
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
    });
    expect(document.body.classList.contains('is-dragging-widget')).toBe(true);

    fireEvent.pointerMove(seHandle, {
      clientX: 250,
      clientY: 250,
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
    });
    await waitFor(() => {
      expect(windowEl.style.width).toBe('250px');
    });

    const dropEvent = new PointerEvent('pointermove', {
      clientX: 400,
      clientY: 400,
      pointerId: 1,
      pointerType: 'mouse',
    });
    Object.defineProperty(dropEvent, 'buttons', { value: 0 });
    Object.defineProperty(dropEvent, 'pointerType', { value: 'mouse' });
    fireEvent(seHandle, dropEvent);

    await waitFor(() => {
      expect(document.body.classList.contains('is-dragging-widget')).toBe(
        false
      );
    });

    fireEvent.pointerMove(seHandle, {
      clientX: 600,
      clientY: 600,
      pointerId: 1,
    });
    expect(windowEl.style.width).toBe('250px');
  });

  it('clamps a stored size below the explicit min-size floor up to the floor on render', () => {
    renderComponent({ type: 'blooms-taxonomy', w: 200, h: 200 });
    const windowEl = screen.getByTestId('draggable-window');

    expect(windowEl.style.width).toBe('280px');
    expect(windowEl.style.height).toBe('300px');
  });

  it('leaves a stored size above the explicit min-size floor untouched on render', () => {
    renderComponent({ type: 'blooms-taxonomy', w: 450, h: 550 });
    const windowEl = screen.getByTestId('draggable-window');

    expect(windowEl.style.width).toBe('450px');
    expect(windowEl.style.height).toBe('550px');
  });

  it('does not clamp a widget type with no explicit min-size floor entry up to the generic default', () => {
    renderComponent({ type: 'traffic', w: 120, h: 80 });
    const windowEl = screen.getByTestId('draggable-window');

    expect(windowEl.style.width).toBe('120px');
    expect(windowEl.style.height).toBe('80px');
  });

  it('grows immediately from the render-clamped size when resizing a below-floor widget', async () => {
    renderComponent({ type: 'blooms-taxonomy', w: 200, h: 200 });

    const seHandleEl = document.querySelector('.cursor-se-resize');
    expect(seHandleEl).not.toBeNull();
    if (!seHandleEl) return;
    const seHandle = seHandleEl as unknown as HTMLElementWithCapture;
    const windowEl = screen.getByTestId('draggable-window');

    seHandle.setPointerCapture = vi.fn();
    seHandle.hasPointerCapture = vi.fn().mockReturnValue(true);
    seHandle.releasePointerCapture = vi.fn();

    expect(windowEl.style.width).toBe('280px');

    fireEvent.pointerDown(seHandle, {
      clientX: 200,
      clientY: 200,
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
    });
    fireEvent.pointerMove(seHandle, {
      clientX: 210,
      clientY: 210,
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
    });

    await waitFor(() => {
      expect(windowEl.style.width).toBe('290px');
    });
  });

  it('does not commit a size change to a below-floor widget on a resize handle click with no movement', () => {
    renderComponent({ type: 'blooms-taxonomy', w: 200, h: 200 });

    const seHandleEl = document.querySelector('.cursor-se-resize');
    expect(seHandleEl).not.toBeNull();
    if (!seHandleEl) return;
    const seHandle = seHandleEl as unknown as HTMLElementWithCapture;

    seHandle.setPointerCapture = vi.fn();
    seHandle.hasPointerCapture = vi.fn().mockReturnValue(true);
    seHandle.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(seHandle, {
      clientX: 200,
      clientY: 200,
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
    });
    fireEvent.pointerUp(seHandle, { pointerId: 1 });

    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });

  it('grows via the west handle from the render-clamped size when resizing a below-floor widget', async () => {
    renderComponent({ type: 'blooms-taxonomy', w: 200, h: 200 });

    const swHandleEl = document.querySelector('.cursor-sw-resize');
    expect(swHandleEl).not.toBeNull();
    if (!swHandleEl) return;
    const swHandle = swHandleEl as unknown as HTMLElementWithCapture;
    const windowEl = screen.getByTestId('draggable-window');

    swHandle.setPointerCapture = vi.fn();
    swHandle.hasPointerCapture = vi.fn().mockReturnValue(true);
    swHandle.releasePointerCapture = vi.fn();

    expect(windowEl.style.width).toBe('280px');

    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      value: () => [swHandle],
    });
    fireEvent.pointerDown(swHandle, {
      clientX: 10,
      clientY: 200,
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
    });
    Reflect.deleteProperty(document, 'elementsFromPoint');
    fireEvent.pointerMove(swHandle, {
      clientX: -10,
      clientY: 200,
      pointerId: 1,
      pointerType: 'mouse',
      buttons: 1,
    });

    await waitFor(() => {
      expect(windowEl.style.width).toBe('300px');
    });
  });

  it('clamps drag position to world bounds using the render-clamped size for a below-floor widget', async () => {
    renderComponent({ type: 'blooms-taxonomy', w: 200, h: 200, x: 1200 });

    const dragSurface = screen.getByTestId(
      'drag-surface'
    ) as unknown as HTMLElementWithCapture;
    const windowEl = screen.getByTestId('draggable-window');

    dragSurface.setPointerCapture = vi.fn();
    dragSurface.hasPointerCapture = vi.fn().mockReturnValue(true);
    dragSurface.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(dragSurface, {
      clientX: 0,
      clientY: 0,
      pointerId: 1,
    });
    fireEvent.pointerMove(dragSurface, {
      clientX: 200,
      clientY: 0,
      pointerId: 1,
    });

    await waitFor(() => {
      expect(windowEl.style.left).toBe('1256px');
    });
  });

  it('sizes the annotation canvas from the render-clamped size for a below-floor widget', () => {
    renderComponent(
      { type: 'blooms-taxonomy', w: 200, h: 200 },
      <div>Content</div>,
      'test-widget'
    );

    fireEvent.click(screen.getByTitle('Annotate (Alt+D)'));

    expect(annotationCanvasSizeProps).toContainEqual({
      canvasWidth: 280,
      canvasHeight: 300,
    });
  });

  it('lets a widget that pins strokes to its pages take over Annotate', () => {
    const host = { undo: vi.fn(), clearAll: vi.fn() };
    const seen: Array<{ isAnnotating: boolean; color: string }> = [];
    const PageHost = () => {
      const ctx = useWidgetPageAnnotation();
      const setHost = ctx?.setHost;
      React.useLayoutEffect(() => {
        setHost?.(host);
        return () => setHost?.(null);
      }, [setHost]);
      if (ctx) seen.push({ isAnnotating: ctx.isAnnotating, color: ctx.color });
      return <div>Pages</div>;
    };
    renderComponent({ w: 600, h: 500 }, <PageHost />, 'test-widget');

    fireEvent.click(screen.getByTitle('Annotate (Alt+D)'));

    expect(screen.queryByTestId('annotation-canvas')).not.toBeInTheDocument();
    expect(seen.at(-1)?.isAnnotating).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(host.undo).toHaveBeenCalledTimes(1);
    expect(mockUpdateWidget).not.toHaveBeenCalledWith(
      'test-widget',
      expect.objectContaining({ annotation: expect.anything() as unknown })
    );
  });

  it('minimizes on Escape key press', () => {
    renderComponent();
    const windowEl = screen.getByTestId('draggable-window');

    fireEvent.keyDown(windowEl, { key: 'Escape' });

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'test-widget',
      expect.objectContaining({ minimized: true })
    );
  });

  it('does not minimize widget when Escape is pressed while a <select> is the event target', () => {
    renderComponent(
      {},
      <select data-testid="widget-select">
        <option value="a">Option A</option>
        <option value="b">Option B</option>
      </select>
    );

    const selectEl = screen.getByTestId('widget-select');

    fireEvent.keyDown(selectEl, { key: 'Escape', bubbles: true });

    expect(mockUpdateWidget).not.toHaveBeenCalledWith(
      'test-widget',
      expect.objectContaining({ minimized: true })
    );
  });

  it('does not trigger delete confirmation when Delete is pressed while a <select> is the event target', () => {
    renderComponent(
      {},
      <select data-testid="widget-select">
        <option value="a">Option A</option>
        <option value="b">Option B</option>
      </select>
    );

    const selectEl = screen.getByTestId('widget-select');

    fireEvent.keyDown(selectEl, { key: 'Delete', bubbles: true });

    expect(mockRemoveWidget).not.toHaveBeenCalled();
    expect(
      screen.queryByText(/Close widget\? Data will be lost\./i)
    ).not.toBeInTheDocument();
  });

  it('ignores Escape and Delete keydowns that bubble from a portaled dialog', () => {
    renderComponent(
      {},
      createPortal(
        <div role="dialog">
          <button data-testid="portal-btn">Row</button>
        </div>,
        document.body
      )
    );
    const btn = screen.getByTestId('portal-btn');

    fireEvent.keyDown(btn, { key: 'Escape' });
    fireEvent.keyDown(btn, { key: 'Delete' });

    expect(mockUpdateWidget).not.toHaveBeenCalled();
    expect(
      screen.queryByText(/Close widget\? Data will be lost\./i)
    ).not.toBeInTheDocument();
  });

  it('leaves Escape from a portaled dialog input to the dialog', () => {
    renderComponent(
      {},
      createPortal(
        <div role="dialog">
          <input data-testid="portal-input" />
        </div>,
        document.body
      )
    );
    const input = screen.getByTestId('portal-input');
    const docEscape = vi.fn();
    document.addEventListener('keydown', docEscape);

    fireEvent.keyDown(input, { key: 'Escape' });
    document.removeEventListener('keydown', docEscape);

    expect(docEscape).toHaveBeenCalledTimes(1);
    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });

  it('shows confirmation on Delete key press', () => {
    renderComponent();
    const windowEl = screen.getByTestId('draggable-window');

    fireEvent.keyDown(windowEl, { key: 'Delete' });

    expect(mockRemoveWidget).not.toHaveBeenCalled();

    expect(
      screen.getByText(/Close widget\? Data will be lost\./i)
    ).toBeInTheDocument();
  });

  it('puts focus on Cancel when the close question opens and back on the window after', () => {
    activeElementSpy.mockRestore();
    renderComponent();
    const windowEl = screen.getByTestId('draggable-window');
    windowEl.focus();
    fireEvent.keyDown(windowEl, { key: 'Delete' });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveFocus();
    fireEvent.click(cancel);
    expect(windowEl).toHaveFocus();
    fireEvent.keyDown(windowEl, { key: 'Delete' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), {
      key: 'Escape',
    });
    expect(windowEl).toHaveFocus();
    expect(mockRemoveWidget).not.toHaveBeenCalled();
  });

  it('names the window and selects it on Enter, but not on Enter from a control inside', () => {
    renderComponent(
      { customTitle: 'Period 2 timer' },
      <button type="button">Inner</button>
    );
    const windowEl = screen.getByTestId('draggable-window');
    expect(windowEl).toHaveAttribute('role', 'group');
    expect(windowEl).toHaveAttribute('aria-label', 'Period 2 timer');
    fireEvent.keyDown(screen.getByText('Inner'), { key: 'Enter' });
    fireEvent.keyDown(windowEl, { key: 'Enter' });
    expect(mockSetSelectedWidgetId).not.toHaveBeenCalled();
    activeElementSpy.mockRestore();
    windowEl.focus();
    fireEvent.keyDown(windowEl, { key: 'Enter' });
    expect(mockSetSelectedWidgetId).toHaveBeenCalledWith('test-widget');
  });

  it('moves focus into the toolbar on Enter', () => {
    activeElementSpy.mockRestore();
    renderComponent({}, <div>Content</div>, 'test-widget');
    const windowEl = screen.getByTestId('draggable-window');
    windowEl.focus();
    fireEvent.keyDown(windowEl, { key: 'Enter' });
    expect(screen.getByTitle('Settings (Alt+S)')).toHaveFocus();
  });

  it('toggles settings on Alt + S', () => {
    renderComponent();
    const windowEl = screen.getByTestId('draggable-window');

    fireEvent.keyDown(windowEl, { key: 's', altKey: true });

    expect(mockUpdateWidget).toHaveBeenCalledWith('test-widget', {
      flipped: true,
    });
  });

  it('toggles maximize on Alt + M', () => {
    renderComponent();
    const windowEl = screen.getByTestId('draggable-window');

    fireEvent.keyDown(windowEl, { key: 'm', altKey: true });

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'test-widget',
      expect.objectContaining({ maximized: true })
    );
  });

  it('resets size on Alt + R', () => {
    renderComponent();
    const windowEl = screen.getByTestId('draggable-window');

    fireEvent.keyDown(windowEl, { key: 'r', altKey: true });

    expect(mockResetWidgetSize).toHaveBeenCalledWith('test-widget');
  });

  it('Alt+P pins the widget and stops event propagation to prevent double-action with DashboardView', () => {
    renderComponent();
    const windowEl = screen.getByTestId('draggable-window');

    const windowKeydownSpy = vi.fn();
    window.addEventListener('keydown', windowKeydownSpy);

    try {
      fireEvent.keyDown(windowEl, { key: 'p', altKey: true });
    } finally {
      window.removeEventListener('keydown', windowKeydownSpy);
    }

    expect(mockUpdateWidget).toHaveBeenCalledWith('test-widget', {
      isPinned: true,
    });

    expect(windowKeydownSpy).not.toHaveBeenCalled();
  });

  it('settings button toggles flipped to true when closed', () => {
    renderComponent({}, <div>Content</div>, 'test-widget');

    const widgetEl = screen.getByText('Content').closest('.widget');
    if (!widgetEl) throw new Error('Widget element not found');

    const settingsBtn = screen.getByTitle('Settings (Alt+S)');
    fireEvent.click(settingsBtn);

    expect(mockUpdateWidget).toHaveBeenCalledWith('test-widget', {
      flipped: true,
    });
  });

  it('minimize closes settings panel', () => {
    renderComponent({ flipped: true }, <div>Content</div>, 'test-widget');

    const widgetEl = screen.getByText('Content').closest('.widget');
    if (!widgetEl) throw new Error('Widget element not found');

    const minimizeBtn = screen.getByTitle('Minimize (Esc)');
    fireEvent.click(minimizeBtn);

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'test-widget',
      expect.objectContaining({ minimized: true, flipped: false })
    );
  });

  it('saves title and resets editing state when clicking outside after editing title', async () => {
    const user = userEvent.setup();
    const { useClickOutside } = await import('@/hooks/useClickOutside');

    renderComponent({}, <div>Content</div>, 'test-widget');

    const titleEl = screen.getByText('Test Widget');
    expect(titleEl).toBeInTheDocument();

    await user.click(titleEl);

    const input = screen.getByDisplayValue('Test Widget');
    expect(input).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'New Saved Title' } });

    const clickOutsideCall = vi.mocked(useClickOutside).mock.calls[0];

    const clickOutsideCallback = clickOutsideCall[1] as (
      event: MouseEvent | TouchEvent
    ) => void;

    act(() => {
      clickOutsideCallback(new MouseEvent('mousedown'));
    });

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'test-widget',

      expect.objectContaining({ customTitle: 'New Saved Title' })
    );

    await waitFor(() => {
      expect(
        screen.queryByDisplayValue('New Saved Title')
      ).not.toBeInTheDocument();
    });
  });

  it('suppresses the floating toolbar while any Modal is open and restores it on close', async () => {
    expect(getOpenModalCount()).toBe(0);

    renderComponent({}, <div>Content</div>, 'test-widget');

    expect(screen.getByTitle('Settings (Alt+S)')).toBeInTheDocument();
    expect(screen.getByTitle('Minimize (Esc)')).toBeInTheDocument();

    act(() => {
      incrementOpenModalCount();
    });

    await waitFor(() => {
      expect(screen.queryByTitle('Settings (Alt+S)')).not.toBeInTheDocument();
      expect(screen.queryByTitle('Minimize (Esc)')).not.toBeInTheDocument();
    });

    act(() => {
      decrementOpenModalCount();
    });

    await waitFor(() => {
      expect(screen.getByTitle('Settings (Alt+S)')).toBeInTheDocument();
      expect(screen.getByTitle('Minimize (Esc)')).toBeInTheDocument();
    });

    expect(getOpenModalCount()).toBe(0);
  });

  it('renders restore FAB when maximized and handles click', () => {
    renderComponent({ maximized: true });

    const restoreFab = screen.getByLabelText('Restore');
    expect(restoreFab).toBeInTheDocument();

    fireEvent.click(restoreFab);

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'test-widget',
      expect.objectContaining({ maximized: false })
    );
  });

  it('reveals the maximized bar from a tap on the top handle', () => {
    renderComponent({ maximized: true });
    const bar = document.querySelector('[data-max-bar]');
    expect(bar?.className).toContain('pointer-events-none');

    fireEvent.click(screen.getByLabelText('Show window controls'));

    expect(bar?.className).toContain('pointer-events-auto');
    expect(
      screen.queryByLabelText('Show window controls')
    ).not.toBeInTheDocument();
  });

  it('keeps the maximized bar out while a live tour runs', () => {
    renderComponent({ maximized: true });
    const bar = document.querySelector('[data-max-bar]');
    expect(bar?.className).toContain('pointer-events-none');

    act(() => setTourRunning(true));
    try {
      expect(bar?.className).toContain('pointer-events-auto');
      expect(bar?.className).not.toContain('opacity-0');
    } finally {
      act(() => setTourRunning(false));
    }
    expect(bar?.className).toContain('pointer-events-none');
  });

  it('does NOT close the FAB kebab menu when Escape comes from a text input inside [data-draggable-window]', () => {
    renderComponent({ maximized: true });

    expect(screen.queryByLabelText('Annotate')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('More actions'));

    expect(screen.getByLabelText('Annotate')).toBeInTheDocument();

    const draggableWindow = document.createElement('div');
    draggableWindow.setAttribute('data-draggable-window', '');
    const input = document.createElement('input');
    draggableWindow.appendChild(input);
    document.body.appendChild(draggableWindow);

    try {
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        })
      );
      expect(screen.getByLabelText('Annotate')).toBeInTheDocument();
    } finally {
      document.body.removeChild(draggableWindow);
    }
  });

  describe('Resize handle priority zone', () => {
    const WIDGET_RECT = {
      x: 100,
      y: 100,
      left: 100,
      top: 100,
      right: 300,
      bottom: 300,
      width: 200,
      height: 200,
      toJSON: () => ({}),
    } as DOMRect;

    type ElementsFromPoint = (x: number, y: number) => Element[];
    type DocWithElementsFromPoint = Omit<Document, 'elementsFromPoint'> & {
      elementsFromPoint?: ElementsFromPoint;
    };

    const getSeHandle = (): HTMLElementWithCapture => {
      const el = document.querySelector('.cursor-se-resize');
      if (!(el instanceof HTMLElement)) {
        throw new Error('SE resize handle not found');
      }
      const handle = el as HTMLElementWithCapture;
      handle.setPointerCapture = vi.fn();
      handle.hasPointerCapture = vi.fn().mockReturnValue(true);
      handle.releasePointerCapture = vi.fn();
      return handle;
    };

    let getBoundingClientRectSpy: MockInstance;
    let elementsFromPointMock: Mock;
    let originalElementsFromPoint: ElementsFromPoint | undefined;

    beforeEach(() => {
      getBoundingClientRectSpy = vi
        .spyOn(Element.prototype, 'getBoundingClientRect')
        .mockReturnValue(WIDGET_RECT);

      const stubButton = document.createElement('button');
      elementsFromPointMock = vi.fn().mockReturnValue([stubButton]);
      const doc = document as DocWithElementsFromPoint;
      originalElementsFromPoint = doc.elementsFromPoint;
      doc.elementsFromPoint = elementsFromPointMock;

      document.body.classList.remove('is-dragging-widget');
    });

    afterEach(() => {
      getBoundingClientRectSpy.mockRestore();
      const doc = document as DocWithElementsFromPoint;
      if (originalElementsFromPoint) {
        doc.elementsFromPoint = originalElementsFromPoint;
      } else {
        Reflect.deleteProperty(doc, 'elementsFromPoint');
      }
      document.body.classList.remove('is-dragging-widget');
    });

    it('starts resize when click is in the corner priority zone, even with a button beneath', () => {
      renderComponent({}, null, 'test-widget');
      const seHandle = getSeHandle();

      fireEvent.pointerDown(seHandle, {
        clientX: 290,
        clientY: 290,
        pointerId: 1,
      });

      expect(document.body.classList.contains('is-dragging-widget')).toBe(true);
      expect(seHandle.setPointerCapture).toHaveBeenCalledWith(1);
      expect(elementsFromPointMock).not.toHaveBeenCalled();

      fireEvent.pointerUp(seHandle, { pointerId: 1 });
    });

    const getHandle = (corner: string): HTMLElementWithCapture => {
      const handle = document.querySelector(`.cursor-${corner}-resize`);
      if (!(handle instanceof HTMLElement)) throw new Error('no handle');
      const withCapture = handle as HTMLElementWithCapture;
      withCapture.setPointerCapture = vi.fn();
      withCapture.hasPointerCapture = vi.fn().mockReturnValue(true);
      withCapture.releasePointerCapture = vi.fn();
      return withCapture;
    };

    const renderWithCoveredButton = (overrides: Partial<WidgetData> = {}) => {
      const onTap = vi.fn();
      renderComponent(
        overrides,
        <button onClick={onTap}>Back</button>,
        'test-widget'
      );
      elementsFromPointMock.mockReturnValue([
        screen.getByRole('button', { name: 'Back' }),
      ]);
      return onTap;
    };

    const press = (
      handle: HTMLElement,
      from: { clientX: number; clientY: number },
      to = from
    ) => {
      fireEvent.pointerDown(handle, { ...from, pointerId: 1 });
      if (to !== from)
        fireEvent.pointerMove(handle, { ...to, pointerId: 1, buttons: 1 });
      fireEvent.pointerUp(handle, { ...to, pointerId: 1 });
      fireEvent.click(handle, to);
    };

    it('presses the button under a handle, once, outside the priority zone', () => {
      const onTap = renderWithCoveredButton();
      const handle = getHandle('nw');

      fireEvent.pointerDown(handle, {
        clientX: 120,
        clientY: 120,
        pointerId: 1,
      });
      fireEvent.pointerUp(handle, { pointerId: 1 });
      fireEvent.click(handle, { clientX: 120, clientY: 120 });

      expect(onTap).toHaveBeenCalledTimes(1);
    });

    it('resizes when a press over a button near the corner turns into a drag', async () => {
      const onTap = renderWithCoveredButton();
      const handle = getHandle('nw');
      const start = { clientX: 120, clientY: 120 };
      fireEvent.pointerDown(handle, { ...start, pointerId: 1 });
      const width = screen.getByTestId('draggable-window').style.width;
      fireEvent.pointerMove(handle, {
        clientX: 60,
        clientY: 60,
        pointerId: 1,
        buttons: 1,
      });
      await waitFor(() =>
        expect(screen.getByTestId('draggable-window').style.width).not.toBe(
          width
        )
      );
      fireEvent.pointerUp(handle, { pointerId: 1 });
      fireEvent.click(handle, { clientX: 60, clientY: 60 });
      expect(onTap).not.toHaveBeenCalled();
    });

    it('presses an SVG control under a handle', () => {
      const onTap = vi.fn();
      renderComponent(
        {},
        <svg>
          <rect role="button" aria-label="Tick" onClick={onTap} />
        </svg>,
        'test-widget'
      );
      elementsFromPointMock.mockReturnValue([
        screen.getByRole('button', { name: 'Tick' }),
      ]);
      press(getHandle('nw'), { clientX: 120, clientY: 120 });
      expect(onTap).toHaveBeenCalledTimes(1);
    });

    it('presses the button under a pinned widget corner', () => {
      const onTap = renderWithCoveredButton({ isPinned: true });
      press(screen.getByTestId('pinned-blocker-nw'), {
        clientX: 112,
        clientY: 112,
      });
      expect(onTap).toHaveBeenCalledTimes(1);
    });

    it('presses the button on a still tap at the very corner', () => {
      const onTap = renderWithCoveredButton();
      press(getHandle('nw'), { clientX: 112, clientY: 112 });
      expect(onTap).toHaveBeenCalledTimes(1);
    });

    it('still presses the button when the finger wobbles', () => {
      const onTap = renderWithCoveredButton();
      press(
        getHandle('nw'),
        { clientX: 112, clientY: 112 },
        { clientX: 114, clientY: 113 }
      );
      expect(onTap).toHaveBeenCalledTimes(1);
    });

    it('resizes without pressing the button when the corner is dragged', () => {
      const onTap = renderWithCoveredButton();
      press(
        getHandle('nw'),
        { clientX: 112, clientY: 112 },
        { clientX: 60, clientY: 60 }
      );
      expect(onTap).not.toHaveBeenCalled();
    });

    it('leaves a tap on the visible resize grip alone', () => {
      const onTap = renderWithCoveredButton();
      press(getHandle('se'), { clientX: 290, clientY: 290 });
      expect(onTap).not.toHaveBeenCalled();
    });

    it('presses the button under a handle on a grouped widget', () => {
      const onTap = renderWithCoveredButton({ groupId: 'g1' });
      press(getHandle('nw'), { clientX: 120, clientY: 120 });
      expect(onTap).toHaveBeenCalledTimes(1);
    });

    it('starts resize from the overhang outside the widget bounds', () => {
      renderComponent({}, null, 'test-widget');
      const seHandle = getSeHandle();

      fireEvent.pointerDown(seHandle, {
        clientX: 305,
        clientY: 305,
        pointerId: 1,
      });

      expect(document.body.classList.contains('is-dragging-widget')).toBe(true);
      expect(elementsFromPointMock).not.toHaveBeenCalled();

      fireEvent.pointerUp(seHandle, { pointerId: 1 });
    });
  });

  it('hands a tap on the inner edge strip to the button under it, once', () => {
    const onTap = vi.fn();
    renderComponent({}, <button onClick={onTap}>More</button>, 'test-widget');
    const button = screen.getByRole('button', { name: 'More' });
    const strip = document.querySelector('[data-inner-edge-strip="top"]');
    if (!strip) throw new Error('no inner edge strip');
    const original = Object.getOwnPropertyDescriptor(
      document,
      'elementsFromPoint'
    );
    Object.defineProperty(document, 'elementsFromPoint', {
      configurable: true,
      value: () => [strip, button],
    });
    try {
      fireEvent.pointerDown(strip, { clientX: 50, clientY: 5, pointerId: 1 });
      expect(document.body.classList.contains('is-dragging-widget')).toBe(
        false
      );
      fireEvent.pointerUp(strip, { clientX: 50, clientY: 5, pointerId: 1 });
      fireEvent.click(strip, { clientX: 50, clientY: 5 });
      expect(onTap).toHaveBeenCalledTimes(1);
    } finally {
      if (original)
        Object.defineProperty(document, 'elementsFromPoint', original);
      else Reflect.deleteProperty(document, 'elementsFromPoint');
    }
  });

  describe('what a press on the inner edge strip reaches', () => {
    const point = { clientX: 50, clientY: 5, pointerId: 1 };
    let stack: (strip: Element) => Element[] = (strip) => [strip];
    let original: PropertyDescriptor | undefined;
    let strays: HTMLElement[] = [];

    const strip = (): Element => {
      const el = document.querySelector('[data-inner-edge-strip="top"]');
      if (!el) throw new Error('no inner edge strip');
      return el;
    };
    const outside = (html: string): HTMLElement => {
      const host = document.createElement('div');
      host.innerHTML = html;
      document.body.appendChild(host);
      strays.push(host);
      return host;
    };
    const press = (pointerType: string) => {
      const el = strip();
      fireEvent.pointerDown(el, { ...point, pointerType, isPrimary: true });
      const dragging = document.body.classList.contains('is-dragging-widget');
      fireEvent.pointerUp(el, { ...point, pointerType, isPrimary: true });
      fireEvent.click(el, point);
      return dragging;
    };

    beforeEach(() => {
      original = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint');
      Object.defineProperty(document, 'elementsFromPoint', {
        configurable: true,
        value: () => stack(strip()),
      });
    });
    afterEach(() => {
      strays.forEach((el) => el.remove());
      strays = [];
      if (original)
        Object.defineProperty(document, 'elementsFromPoint', original);
      else Reflect.deleteProperty(document, 'elementsFromPoint');
      document.body.classList.remove('is-dragging-widget');
    });

    it.each(['mouse', 'pen', 'touch'])(
      'never clicks a control in the widget behind, and still drags and selects, with %s',
      (pointerType) => {
        const behind = vi.fn();
        const other = outside('<button>Task 2</button>');
        other.addEventListener('click', behind);
        renderComponent({}, <p>10:42</p>);
        const text = screen.getByText('10:42');
        const task = other.querySelector('button');
        if (!task) throw new Error('no task');
        stack = (s) => [
          s,
          text,
          screen.getByTestId('draggable-window'),
          task,
          other,
        ];
        expect(press(pointerType)).toBe(true);
        expect(behind).not.toHaveBeenCalled();
        expect(mockSetSelectedWidgetId).toHaveBeenCalledWith('test-widget');
      }
    );

    it('stops at the first thing under the strip when that is not a control', () => {
      const onTap = vi.fn();
      renderComponent(
        {},
        <>
          <button onClick={onTap}>Covered</button>
          <p>On top</p>
        </>
      );
      stack = (s) => [
        s,
        screen.getByText('On top'),
        screen.getByText('Covered'),
      ];
      expect(press('touch')).toBe(true);
      expect(onTap).not.toHaveBeenCalled();
    });

    it('does nothing for a tap on a button that is turned off', () => {
      const onRow = vi.fn();
      renderComponent(
        {},
        <div onClick={onRow}>
          <button disabled>More</button>
        </div>
      );
      stack = (s) => [s, screen.getByText('More')];
      press('touch');
      expect(onRow).not.toHaveBeenCalled();
    });

    it('leaves a button alone when the press began beside it', () => {
      const onTap = vi.fn();
      renderComponent({}, <button onClick={onTap}>More</button>);
      const el = strip();
      stack = (s) => [s];
      fireEvent.pointerDown(el, point);
      fireEvent.pointerUp(el, point);
      stack = (s) => [s, screen.getByText('More')];
      fireEvent.click(el, point);
      expect(onTap).not.toHaveBeenCalled();
    });

    it('does nothing on a disabled button, and does not drag', () => {
      const onTap = vi.fn();
      renderComponent(
        {},
        <button disabled onClick={onTap}>
          Off
        </button>
      );
      stack = (s) => [s, screen.getByText('Off')];
      expect(press('touch')).toBe(false);
      expect(onTap).not.toHaveBeenCalled();
      expect(mockSetSelectedWidgetId).not.toHaveBeenCalled();
    });

    it('focuses a text field, follows a link and opens a select', () => {
      activeElementSpy.mockRestore();
      const onLink = vi.fn((e: React.MouseEvent) => e.preventDefault());
      renderComponent(
        {},
        <>
          <input aria-label="Name" />
          <a href="#go" onClick={onLink}>
            <span>Go</span>
          </a>
          <select aria-label="Class">
            <option>Period 1</option>
            <option>Period 2</option>
          </select>
        </>
      );
      stack = (s) => [s, screen.getByLabelText('Name')];
      press('touch');
      expect(screen.getByLabelText('Name')).toHaveFocus();
      stack = (s) => [s, screen.getByText('Go')];
      press('touch');
      expect(onLink).toHaveBeenCalledTimes(1);
      stack = (s) => [s, screen.getByLabelText('Class')];
      press('touch');
      expect(screen.getByLabelText('Class')).toHaveFocus();
      expect(openSelectMenu).toHaveBeenCalledWith(
        screen.getByLabelText('Class')
      );
    });

    it('leaves a dropdown closed when the app list refuses it', () => {
      vi.mocked(openSelectMenu).mockReturnValueOnce(false);
      const showPicker = vi.fn();
      renderComponent({}, <select aria-label="Class" disabled />);
      const select = screen.getByLabelText<HTMLSelectElement>('Class');
      select.showPicker = showPicker;
      stack = (s) => [s, select];
      press('touch');
      expect(showPicker).not.toHaveBeenCalled();
    });

    it('drags from the strip over a draggable item, as it did before', () => {
      renderComponent({}, <div draggable>Card</div>);
      stack = (s) => [s, screen.getByText('Card')];
      expect(press('mouse')).toBe(true);
    });
  });

  it('does NOT save the typed text when Escape is pressed while editing the widget title', async () => {
    renderComponent({}, <div>Content</div>, 'test-widget');

    const titleEl = screen.getByText('Test Widget');
    fireEvent.click(titleEl);

    const input = screen.getByDisplayValue('Test Widget');
    expect(input).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'Cancelled Title' } });
    expect(screen.getByDisplayValue('Cancelled Title')).toBeInTheDocument();

    act(() => {
      fireEvent.keyDown(input, { key: 'Escape', bubbles: true });
      fireEvent.blur(input);
    });

    await waitFor(() => {
      expect(
        screen.queryByDisplayValue('Cancelled Title')
      ).not.toBeInTheDocument();
    });

    expect(mockUpdateWidget).not.toHaveBeenCalledWith(
      'test-widget',
      expect.objectContaining({ customTitle: 'Cancelled Title' })
    );
  });

  it('saves the next title edit after an Escape-cancel that fired no blur', async () => {
    renderComponent({}, <div>Content</div>, 'test-widget');

    fireEvent.click(screen.getByText('Test Widget'));
    const first = screen.getByDisplayValue('Test Widget');
    fireEvent.change(first, { target: { value: 'Discarded' } });
    fireEvent.keyDown(first, { key: 'Escape', bubbles: true });
    await waitFor(() => {
      expect(screen.queryByDisplayValue('Discarded')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Test Widget'));
    const second = screen.getByDisplayValue('Test Widget');
    fireEvent.change(second, { target: { value: 'Kept Title' } });
    fireEvent.keyDown(second, { key: 'Enter', bubbles: true });

    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'test-widget',
      expect.objectContaining({ customTitle: 'Kept Title' })
    );
  });

  it('calls updateWidget exactly once when Enter commits the widget title edit', async () => {
    renderComponent({}, <div>Content</div>, 'test-widget');

    const titleEl = screen.getByText('Test Widget');
    fireEvent.click(titleEl);

    const input = screen.getByDisplayValue('Test Widget');
    expect(input).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'My New Title' } });
    expect(screen.getByDisplayValue('My New Title')).toBeInTheDocument();

    act(() => {
      fireEvent.keyDown(input, { key: 'Enter', bubbles: true });
      fireEvent.blur(input);
    });

    await waitFor(() => {
      expect(
        screen.queryByDisplayValue('My New Title')
      ).not.toBeInTheDocument();
    });

    expect(mockUpdateWidget).toHaveBeenCalledTimes(1);
    expect(mockUpdateWidget).toHaveBeenCalledWith(
      'test-widget',
      expect.objectContaining({ customTitle: 'My New Title' })
    );
  });

  it('calls nativeEvent.stopImmediatePropagation when Escape is pressed inside a content-area input', () => {
    const ContentWithInput = () => (
      <input data-testid="content-input" defaultValue="hello" />
    );
    renderComponent({}, <ContentWithInput />, 'test-widget');

    const input = screen.getByTestId('content-input');

    let capturedStopImmediatePropagation: ReturnType<typeof vi.fn> | null =
      null;
    const callOrder: string[] = [];

    const originalDispatchEvent = input.dispatchEvent.bind(input);
    vi.spyOn(input, 'dispatchEvent').mockImplementation((event: Event) => {
      capturedStopImmediatePropagation = vi
        .spyOn(event, 'stopImmediatePropagation')
        .mockImplementation(() => {
          callOrder.push('stopImmediatePropagation');
        });
      return originalDispatchEvent(event);
    });
    const originalBlur = input.blur.bind(input);
    vi.spyOn(input, 'blur').mockImplementation(() => {
      callOrder.push('blur');
      originalBlur();
    });

    fireEvent.keyDown(input, { key: 'Escape', bubbles: true });

    expect(capturedStopImmediatePropagation).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(['stopImmediatePropagation', 'blur']);

    expect(mockUpdateWidget).not.toHaveBeenCalledWith(
      'test-widget',
      expect.objectContaining({ minimized: true })
    );
  });

  it('REGRESSION: screenshot filename uses the local date, not the UTC date', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-03-06T02:00:00Z'));
      mockGetLocalIsoDate.mockReturnValue('2026-03-05');

      renderComponent();

      expect(mockUseScreenshot).toHaveBeenCalled();
      const [, fileName] = mockUseScreenshot.mock.calls[0] as [unknown, string];
      expect(fileName).toBe('Classroom-Clock-2026-03-05');
    } finally {
      vi.useRealTimers();
    }
  });
});

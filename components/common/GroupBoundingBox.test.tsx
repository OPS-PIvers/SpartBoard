import { render, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GroupBoundingBox } from './GroupBoundingBox';
import { WidgetData } from '@/types';
import { getWorldBounds } from '@/utils/zoomPanMath';
import {
  DashboardContext,
  DashboardContextValue,
} from '@/context/DashboardContextValue';

const mockUpdateWidgets = vi.fn();

const mockContextValue = {
  updateWidgets: mockUpdateWidgets,
} as unknown as DashboardContextValue;

const makeWidget = (id: string, x: number, y: number): WidgetData => ({
  id,
  type: 'clock',
  x,
  y,
  w: 200,
  h: 200,
  z: 1,
  flipped: false,
  config: {},
});

interface CommittedChange {
  id: string;
  changes: { x: number; y: number; w: number; h: number };
}

function geometricMeanScale(
  bboxW: number,
  bboxH: number,
  dx: number,
  dy: number,
  corner: 'se' | 'sw' | 'ne' | 'nw'
): number {
  let scaleX: number;
  let scaleY: number;
  if (corner === 'se') {
    scaleX = (bboxW + dx) / bboxW;
    scaleY = (bboxH + dy) / bboxH;
  } else if (corner === 'sw') {
    scaleX = (bboxW - dx) / bboxW;
    scaleY = (bboxH + dy) / bboxH;
  } else if (corner === 'ne') {
    scaleX = (bboxW + dx) / bboxW;
    scaleY = (bboxH - dy) / bboxH;
  } else {
    scaleX = (bboxW - dx) / bboxW;
    scaleY = (bboxH - dy) / bboxH;
  }
  return Math.sqrt(scaleX * scaleY);
}

describe('GroupBoundingBox', () => {
  beforeEach(() => {
    mockUpdateWidgets.mockClear();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 0;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('commits the same scale on pointerup that was applied during the final pointermove (geometric mean, SE handle)', () => {
    const widgets = [makeWidget('w1', 0, 0), makeWidget('w2', 200, 0)];

    render(
      <DashboardContext.Provider value={mockContextValue}>
        <GroupBoundingBox groupWidgets={widgets} zoom={1} />
      </DashboardContext.Provider>
    );

    const seHandleEl = document.querySelector<HTMLElement>(
      '[data-testid="group-resize-handle-se"]'
    );
    if (!seHandleEl) throw new Error('SE resize handle not found');

    seHandleEl.setPointerCapture = vi.fn();
    seHandleEl.hasPointerCapture = vi.fn().mockReturnValue(false);
    seHandleEl.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(seHandleEl, {
      clientX: 300,
      clientY: 150,
      pointerId: 1,
    });

    const bboxW = 400;
    const bboxH = 200;

    const dx = 80;
    const dy = 20;

    fireEvent.pointerMove(window, {
      clientX: 300 + dx,
      clientY: 150 + dy,
      pointerId: 1,
    });

    act(() => {
      fireEvent.pointerUp(window, {
        clientX: 300 + dx,
        clientY: 150 + dy,
        pointerId: 1,
      });
    });

    expect(mockUpdateWidgets).toHaveBeenCalledTimes(1);

    const calls = mockUpdateWidgets.mock.calls[0][0] as CommittedChange[];

    const expectedScale = geometricMeanScale(bboxW, bboxH, dx, dy, 'se');
    const anchorX = 0;
    const anchorY = 0;

    for (const call of calls) {
      const widget = widgets.find((w) => w.id === call.id);
      if (!widget) throw new Error(`Widget ${call.id} not found`);
      const relX = widget.x - anchorX;
      const relY = widget.y - anchorY;
      const expectedW = widget.w * expectedScale;
      const expectedH = widget.h * expectedScale;
      const expectedX = anchorX + relX * expectedScale;
      const expectedY = anchorY + relY * expectedScale;

      expect(call.changes.w).toBeCloseTo(expectedW, 3);
      expect(call.changes.h).toBeCloseTo(expectedH, 3);
      expect(call.changes.x).toBeCloseTo(expectedX, 3);
      expect(call.changes.y).toBeCloseTo(expectedY, 3);
    }
  });

  it('produces consistent committed scale for proportional drags (both formulas agree)', () => {
    const widgets = [makeWidget('w1', 0, 0)];

    render(
      <DashboardContext.Provider value={mockContextValue}>
        <GroupBoundingBox groupWidgets={widgets} zoom={1} />
      </DashboardContext.Provider>
    );

    const seHandleEl = document.querySelector<HTMLElement>(
      '[data-testid="group-resize-handle-se"]'
    );
    if (!seHandleEl) throw new Error('SE handle not found');
    seHandleEl.setPointerCapture = vi.fn();
    seHandleEl.hasPointerCapture = vi.fn().mockReturnValue(false);
    seHandleEl.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(seHandleEl, {
      clientX: 200,
      clientY: 200,
      pointerId: 1,
    });

    const dx = 40;
    const dy = 40;

    fireEvent.pointerMove(window, {
      clientX: 200 + dx,
      clientY: 200 + dy,
      pointerId: 1,
    });

    act(() => {
      fireEvent.pointerUp(window, {
        clientX: 200 + dx,
        clientY: 200 + dy,
        pointerId: 1,
      });
    });

    expect(mockUpdateWidgets).toHaveBeenCalledTimes(1);
    const committed = mockUpdateWidgets.mock.calls[0][0] as CommittedChange[];
    const call = committed[0];
    if (!call) throw new Error('No committed changes');
    expect(call.changes.w).toBeCloseTo(200 * 1.2, 3);
    expect(call.changes.h).toBeCloseTo(200 * 1.2, 3);
  });

  it('clamps to minScale floor (not NaN) when drag overshoots past the anchor making a scale factor negative', () => {
    const widgets = [makeWidget('w1', 0, 0)];

    render(
      <DashboardContext.Provider value={mockContextValue}>
        <GroupBoundingBox groupWidgets={widgets} zoom={1} />
      </DashboardContext.Provider>
    );

    const seHandleEl = document.querySelector<HTMLElement>(
      '[data-testid="group-resize-handle-se"]'
    );
    if (!seHandleEl) throw new Error('SE handle not found');
    seHandleEl.setPointerCapture = vi.fn();
    seHandleEl.hasPointerCapture = vi.fn().mockReturnValue(false);
    seHandleEl.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(seHandleEl, {
      clientX: 200,
      clientY: 200,
      pointerId: 1,
    });

    fireEvent.pointerMove(window, {
      clientX: -50,
      clientY: 250,
      pointerId: 1,
    });

    act(() => {
      fireEvent.pointerUp(window, {
        clientX: -50,
        clientY: 250,
        pointerId: 1,
      });
    });

    expect(mockUpdateWidgets).toHaveBeenCalledTimes(1);
    const committed = mockUpdateWidgets.mock.calls[0][0] as CommittedChange[];
    const call = committed[0];
    if (!call) throw new Error('No committed changes');

    expect(Number.isFinite(call.changes.w)).toBe(true);
    expect(Number.isFinite(call.changes.h)).toBe(true);

    expect(call.changes.w).toBeGreaterThanOrEqual(150);
    expect(call.changes.h).toBeGreaterThanOrEqual(100);
  });

  it('clamps the committed size to world bounds on an aggressive corner drag', () => {
    const widgets = [makeWidget('w1', 0, 0)];

    render(
      <DashboardContext.Provider value={mockContextValue}>
        <GroupBoundingBox groupWidgets={widgets} zoom={1} />
      </DashboardContext.Provider>
    );

    const seHandleEl = document.querySelector<HTMLElement>(
      '[data-testid="group-resize-handle-se"]'
    );
    if (!seHandleEl) throw new Error('SE handle not found');
    seHandleEl.setPointerCapture = vi.fn();
    seHandleEl.hasPointerCapture = vi.fn().mockReturnValue(false);
    seHandleEl.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(seHandleEl, {
      clientX: 200,
      clientY: 200,
      pointerId: 1,
    });

    fireEvent.pointerMove(window, {
      clientX: 200 + 100_000,
      clientY: 200 + 100_000,
      pointerId: 1,
    });

    act(() => {
      fireEvent.pointerUp(window, {
        clientX: 200 + 100_000,
        clientY: 200 + 100_000,
        pointerId: 1,
      });
    });

    expect(mockUpdateWidgets).toHaveBeenCalledTimes(1);
    const committed = mockUpdateWidgets.mock.calls[0][0] as CommittedChange[];
    const call = committed[0];
    if (!call) throw new Error('No committed changes');

    const bounds = getWorldBounds(window.innerWidth, window.innerHeight);
    const farX = call.changes.x + call.changes.w;
    const farY = call.changes.y + call.changes.h;

    expect(farX).toBeLessThanOrEqual(bounds.maxX + 0.01);
    expect(farY).toBeLessThanOrEqual(bounds.maxY + 0.01);

    expect(call.changes.h).toBeCloseTo(bounds.maxY, 3);
  });

  it('caps the committed scale to world bounds even when the minScale floor exceeds it', () => {
    const bounds = getWorldBounds(window.innerWidth, window.innerHeight);
    const widget: WidgetData = {
      id: 'w1',
      type: 'clock',
      x: bounds.maxX - 55,
      y: bounds.maxY - 55,
      w: 50,
      h: 50,
      z: 1,
      flipped: false,
      config: {},
    };

    render(
      <DashboardContext.Provider value={mockContextValue}>
        <GroupBoundingBox groupWidgets={[widget]} zoom={1} />
      </DashboardContext.Provider>
    );

    const seHandleEl = document.querySelector<HTMLElement>(
      '[data-testid="group-resize-handle-se"]'
    );
    if (!seHandleEl) throw new Error('SE handle not found');
    seHandleEl.setPointerCapture = vi.fn();
    seHandleEl.hasPointerCapture = vi.fn().mockReturnValue(false);
    seHandleEl.releasePointerCapture = vi.fn();

    fireEvent.pointerDown(seHandleEl, {
      clientX: 200,
      clientY: 200,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, {
      clientX: 201,
      clientY: 201,
      pointerId: 1,
    });

    act(() => {
      fireEvent.pointerUp(window, {
        clientX: 201,
        clientY: 201,
        pointerId: 1,
      });
    });

    expect(mockUpdateWidgets).toHaveBeenCalledTimes(1);
    const committed = mockUpdateWidgets.mock.calls[0][0] as CommittedChange[];
    const call = committed[0];
    if (!call) throw new Error('No committed changes');

    const farX = call.changes.x + call.changes.w;
    const farY = call.changes.y + call.changes.h;
    expect(farX).toBeLessThanOrEqual(bounds.maxX + 0.01);
    expect(farY).toBeLessThanOrEqual(bounds.maxY + 0.01);
  });
});

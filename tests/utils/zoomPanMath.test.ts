import { describe, it, expect } from 'vitest';
import {
  clampPan,
  clampWidgetToWorld,
  computeCursorAnchoredPan,
  getPanRange,
  getWorldBounds,
  viewportToWrapper,
} from '@/utils/zoomPanMath';
import { ZOOM_MIN } from '@/utils/zoomMapping';

const projectToViewport = (
  wx: number,
  wy: number,
  zoom: number,
  pan: { x: number; y: number },
  vw: number,
  vh: number
) => ({
  x: vw / 2 + (wx - vw / 2) * zoom + pan.x,
  y: vh / 2 + (wy - vh / 2) * zoom + pan.y,
});

const projectToWrapper = (
  cx: number,
  cy: number,
  zoom: number,
  pan: { x: number; y: number },
  vw: number,
  vh: number
) => ({
  x: vw / 2 + (cx - vw / 2 - pan.x) / zoom,
  y: vh / 2 + (cy - vh / 2 - pan.y) / zoom,
});

describe('zoomPanMath', () => {
  describe('getWorldBounds', () => {
    it('extends symmetrically around the natural [0, vw] × [0, vh] content area', () => {
      expect(getWorldBounds(1000, 600)).toEqual({
        minX: -500,
        maxX: 1500,
        minY: -300,
        maxY: 900,
      });
    });

    it('matches the area visible at ZOOM_MIN (width = vw / ZOOM_MIN)', () => {
      const { minX, maxX } = getWorldBounds(1000, 600);
      expect(maxX - minX).toBeCloseTo(1000 / ZOOM_MIN, 5);
    });
  });

  describe('getPanRange', () => {
    it('collapses to 0 at zoom = ZOOM_MIN (world fills viewport)', () => {
      const r = getPanRange(0.5, 1000, 600);
      expect(r.minX).toBeCloseTo(0, 10);
      expect(r.maxX).toBeCloseTo(0, 10);
      expect(r.minY).toBeCloseTo(0, 10);
      expect(r.maxY).toBeCloseTo(0, 10);
    });

    it('grows monotonically with zoom (no snap at z = 1)', () => {
      expect(getPanRange(1, 1000, 600)).toEqual({
        minX: -500,
        maxX: 500,
        minY: -300,
        maxY: 300,
      });
    });

    it('opens to ±vw·(z/ZOOM_MIN − 1)/2 above 1', () => {
      expect(getPanRange(2, 1000, 600)).toEqual({
        minX: -1500,
        maxX: 1500,
        minY: -900,
        maxY: 900,
      });
    });

    it('opens to ±vw·(z/ZOOM_MIN − 1)/2 below 1', () => {
      expect(getPanRange(0.75, 1000, 600)).toEqual({
        minX: -250,
        maxX: 250,
        minY: -150,
        maxY: 150,
      });
    });
  });

  describe('clampPan', () => {
    it('passes through values inside the range', () => {
      expect(clampPan({ x: 100, y: -50 }, 2, 1000, 600)).toEqual({
        x: 100,
        y: -50,
      });
    });

    it('pins to the range boundary when outside', () => {
      expect(clampPan({ x: 9999, y: -9999 }, 2, 1000, 600)).toEqual({
        x: 1500,
        y: -900,
      });
    });

    it('does NOT snap to center at zoom = 1 — preserves cursor anchor across the boundary', () => {
      expect(clampPan({ x: 200, y: 100 }, 1, 1000, 600)).toEqual({
        x: 200,
        y: 100,
      });
    });
  });

  describe('clampWidgetToWorld', () => {
    it('passes a widget that already sits inside world bounds through unchanged', () => {
      expect(clampWidgetToWorld(100, 100, 200, 100, 1000, 600)).toEqual({
        x: 100,
        y: 100,
      });
    });

    it('pins a widget pushed past the left/top edges', () => {
      expect(clampWidgetToWorld(-600, -400, 100, 80, 1000, 600)).toEqual({
        x: -500,
        y: -300,
      });
    });

    it('pins a widget pushed past the right/bottom edges', () => {
      expect(clampWidgetToWorld(1450, 850, 100, 80, 1000, 600)).toEqual({
        x: 1400,
        y: 820,
      });
    });

    it('pins to minX/minY when the widget is wider/taller than the world', () => {
      expect(clampWidgetToWorld(123, 0, 5000, 200, 1000, 600)).toEqual({
        x: -500,
        y: 0,
      });
    });
  });

  describe('viewportToWrapper', () => {
    it('is the identity at zoom = 1, pan = {0, 0} (screen coords == wrapper coords)', () => {
      expect(
        viewportToWrapper({ x: 500, y: 500 }, 1, { x: 0, y: 0 }, 1000, 600)
      ).toEqual({ x: 500, y: 500 });
    });

    it('scales a point toward viewport-center as zoom increases (matches the forward transform inverse)', () => {
      const viewportPoint = { x: 900, y: 200 };
      const zoom = 2;
      const pan = { x: 30, y: -10 };
      const vw = 1000;
      const vh = 600;

      const wrapperPoint = viewportToWrapper(viewportPoint, zoom, pan, vw, vh);

      const reprojected = projectToViewport(
        wrapperPoint.x,
        wrapperPoint.y,
        zoom,
        pan,
        vw,
        vh
      );
      expect(reprojected.x).toBeCloseTo(viewportPoint.x, 10);
      expect(reprojected.y).toBeCloseTo(viewportPoint.y, 10);
    });

    it('is exactly the inverse formula documented at the top of this module', () => {
      expect(
        viewportToWrapper({ x: 900, y: 200 }, 2, { x: 100, y: -50 }, 1000, 600)
      ).toEqual({ x: 650, y: 275 });
    });
  });

  describe('computeCursorAnchoredPan', () => {
    it('returns oldPan unchanged when zoom does not change (cap behavior)', () => {
      const oldPan = { x: 42, y: -17 };
      expect(
        computeCursorAnchoredPan(
          { x: 800, y: 400 },
          1.5,
          oldPan,
          1.5,
          1000,
          600
        )
      ).toEqual(oldPan);
    });

    it('keeps the wrapper-coordinate under the cursor stationary across zoom', () => {
      const cursor = { x: 900, y: 500 };
      const oldZoom = 1;
      const oldPan = { x: 0, y: 0 };
      const newZoom = 2;
      const vw = 1000;
      const vh = 600;

      const wrapperBefore = projectToWrapper(
        cursor.x,
        cursor.y,
        oldZoom,
        oldPan,
        vw,
        vh
      );

      const newPan = computeCursorAnchoredPan(
        cursor,
        oldZoom,
        oldPan,
        newZoom,
        vw,
        vh
      );

      const projectedBack = projectToViewport(
        wrapperBefore.x,
        wrapperBefore.y,
        newZoom,
        newPan,
        vw,
        vh
      );

      expect(projectedBack.x).toBeCloseTo(cursor.x, 5);
      expect(projectedBack.y).toBeCloseTo(cursor.y, 5);
    });

    it('clamps the resulting pan to its range when the unclamped result would overshoot', () => {
      const cursor = { x: 0, y: 0 };
      const oldZoom = 1;
      const oldPan = { x: 0, y: 0 };
      const newZoom = 0.55;
      const vw = 1000;
      const vh = 600;

      const range = getPanRange(newZoom, vw, vh);
      expect(-225).toBeLessThan(range.minX);

      const result = computeCursorAnchoredPan(
        cursor,
        oldZoom,
        oldPan,
        newZoom,
        vw,
        vh
      );

      expect(result.x).toBe(range.minX);
      expect(result.y).toBe(range.minY);
    });
  });
});

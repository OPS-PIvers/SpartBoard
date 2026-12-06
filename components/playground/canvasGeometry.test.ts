import { describe, expect, it } from 'vitest';
import {
  pinchView,
  toCanvas,
  MAX_ZOOM,
  MIN_ZOOM,
  fitView,
  stepZoom,
  wheelZoomFactor,
  zoomAt,
  zoomFocus,
} from './canvasGeometry';

describe('stepZoom', () => {
  it('walks to the next stop in each direction', () => {
    expect(stepZoom(0.3, 1)).toBe(0.33);
    expect(stepZoom(0.3, -1)).toBe(0.25);
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
  });

  it('stays inside the zoom limits', () => {
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });
});

describe('wheelZoomFactor', () => {
  it('caps a mouse wheel notch near 10%', () => {
    expect(wheelZoomFactor(-100)).toBeCloseTo(Math.exp(0.1));
    expect(wheelZoomFactor(100)).toBeCloseTo(Math.exp(-0.1));
    expect(wheelZoomFactor(-3, 1)).toBeCloseTo(Math.exp(0.1));
  });

  it('keeps small trackpad deltas continuous', () => {
    expect(wheelZoomFactor(-2)).toBeCloseTo(Math.exp(0.02));
  });

  it('needs dozens of notches to cross the whole range', () => {
    let z = 0.3;
    for (let i = 0; i < 6; i++) z *= wheelZoomFactor(-100);
    expect(z).toBeLessThan(0.6);
  });
});

describe('fitView', () => {
  it('can zoom past 100% when asked', () => {
    const r = { x: 0, y: 0, w: 100, h: 50 };
    expect(fitView(r, 1000, 800).zoom).toBe(1);
    expect(fitView(r, 1000, 800, 48, 2).zoom).toBe(2);
  });
});

describe('zoomAt', () => {
  it('keeps the point under the pointer still', () => {
    const v = zoomAt({ x: 10, y: 20, zoom: 1 }, 2, 100, 100);
    expect((100 - v.x) / v.zoom).toBeCloseTo(90);
    expect((100 - v.y) / v.zoom).toBeCloseTo(80);
  });
});

describe('pinchView', () => {
  const v0 = { x: 100, y: 50, zoom: 1 };
  it('keeps the canvas point under the fingers while spreading them', () => {
    const v = pinchView(v0, { x: 300, y: 200 }, 100, { x: 300, y: 200 }, 200);
    expect(v.zoom).toBe(2);
    expect(toCanvas(v, 300, 200)).toEqual(toCanvas(v0, 300, 200));
  });
  it('pans with the midpoint when the spread holds', () => {
    const v = pinchView(v0, { x: 300, y: 200 }, 100, { x: 340, y: 170 }, 100);
    expect(v).toEqual({ x: 140, y: 20, zoom: 1 });
  });
  it('clamps the zoom', () => {
    expect(pinchView(v0, { x: 0, y: 0 }, 100, { x: 0, y: 0 }, 1).zoom).toBe(
      MIN_ZOOM
    );
  });
});

describe('zoomFocus', () => {
  const v = { x: 0, y: 0, zoom: 1 };
  it('holds the selection centre when it is on screen', () => {
    expect(zoomFocus(v, 800, 600, { x: 100, y: 100, w: 200, h: 100 })).toEqual({
      x: 200,
      y: 150,
    });
  });
  it('falls back to the view centre when the selection is off screen or missing', () => {
    expect(zoomFocus(v, 800, 600, { x: 2000, y: 0, w: 10, h: 10 })).toEqual({
      x: 400,
      y: 300,
    });
    expect(zoomFocus(v, 800, 600, null)).toEqual({ x: 400, y: 300 });
  });
});

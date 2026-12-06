import { describe, expect, it } from 'vitest';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  fitView,
  stepZoom,
  wheelZoomFactor,
  zoomAt,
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

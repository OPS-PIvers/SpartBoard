/**
 * Annotation stroke redraw benchmark: a 500-point pen stroke on a 2x-viewport
 * canvas (the annotation world rect at ZOOM_MIN) must append segments without
 * clearing the bitmap, even when the parent re-renders on every move.
 *
 * Run: pnpm run test:perf
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type React from 'react';
import { useDrawingCanvas } from '@/components/widgets/DrawingWidget/useDrawingCanvas';
import type { DrawableObject, RectObject } from '@/types';

const VIEWPORT = { width: 1280, height: 720 };
const WORLD = { width: VIEWPORT.width * 2, height: VIEWPORT.height * 2 };
const POINTS = 500;

const makeCtx = () => {
  const calls = { clearRect: 0, stroke: 0, ops: [] as string[] };
  const ctx = new Proxy(
    {
      canvas: { width: 0, height: 0 },
      globalCompositeOperation: 'source-over',
    },
    {
      get(target, prop: string) {
        if (prop in target) return target[prop as keyof typeof target];
        return () => {
          if (prop === 'clearRect') calls.clearRect++;
          if (prop === 'stroke') {
            calls.stroke++;
            calls.ops.push(target.globalCompositeOperation);
          }
        };
      },
      set(target, prop: string, value) {
        (target as Record<string, unknown>)[prop] = value;
        return true;
      },
    }
  );
  return { ctx, calls };
};

const scene: DrawableObject[] = Array.from({ length: 40 }, (_, i) => {
  const rect: RectObject = {
    id: `r${i}`,
    kind: 'rect',
    z: i,
    x: (i * 53) % WORLD.width,
    y: (i * 37) % WORLD.height,
    w: 80,
    h: 60,
    stroke: '#000',
    strokeWidth: 3,
  };
  return rect;
});

const pointer = (x: number, y: number) =>
  ({ clientX: x, clientY: y, pointerId: 1 }) as unknown as React.PointerEvent;

const runStroke = (tool: 'pen' | 'eraser') => {
  const { ctx, calls } = makeCtx();
  const canvas = document.createElement('canvas');
  vi.spyOn(canvas, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D
  );
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, WORLD.width, WORLD.height)
  );
  const canvasRef = { current: canvas };
  const { result, rerender } = renderHook(
    ({ objects }: { objects: DrawableObject[] }) =>
      useDrawingCanvas({
        canvasRef,
        color: '#000',
        width: 4,
        objects,
        onObjectComplete: vi.fn(),
        canvasSize: WORLD,
        nextZ: scene.length,
        activeTool: tool,
      }),
    { initialProps: { objects: scene } }
  );
  const afterFirstFrame = calls.clearRect;
  act(() => result.current.handleStart(pointer(10, 10)));
  for (let i = 1; i < POINTS; i++) {
    act(() => result.current.handleMove(pointer(10 + i * 4, 10 + i * 2)));
    // A provider commit elsewhere hands the hook an equal, new objects array.
    rerender({ objects: [...scene] });
  }
  return { calls, afterFirstFrame };
};

describe('annotation stroke redraw', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a 500-point pen stroke issues no clearRect after the first frame', () => {
    const { calls, afterFirstFrame } = runStroke('pen');
    expect(afterFirstFrame).toBeGreaterThan(0);
    expect(calls.clearRect).toBe(afterFirstFrame);
    expect(calls.stroke).toBe(POINTS - 1);
  });

  it('the eraser keeps destination-out on every appended segment', () => {
    const { calls, afterFirstFrame } = runStroke('eraser');
    expect(calls.clearRect).toBe(afterFirstFrame);
    const segmentOps = calls.ops.slice(-(POINTS - 1));
    expect(segmentOps.every((op) => op === 'destination-out')).toBe(true);
  });
});

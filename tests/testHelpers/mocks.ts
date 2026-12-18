// Typed factories for the jsdom/vitest browser-API mocks that several test
// files would otherwise re-create inline with `as any` / `@ts-expect-error`
// casts. Keeping the (genuinely unavoidable) casts in one place means the call
// sites stay suppression-free and the mock shapes only have to be maintained
// once.
//
// Playwright-side mocks (which can't depend on vitest) live in `./e2eMocks`.

import { vi } from 'vitest';

class MockPointerEvent extends Event {
  clientX: number;
  clientY: number;
  pointerId: number;
  pointerType: string;
  button: number;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  detail: number;
  isPrimary: boolean;

  constructor(type: string, props: PointerEventInit = {}) {
    super(type, { bubbles: true, ...props });
    this.clientX = props.clientX ?? 0;
    this.clientY = props.clientY ?? 0;
    this.pointerId = props.pointerId ?? 1;
    this.pointerType = props.pointerType ?? 'mouse';
    this.button = props.button ?? 0;
    this.altKey = props.altKey ?? false;
    this.ctrlKey = props.ctrlKey ?? false;
    this.metaKey = props.metaKey ?? false;
    this.shiftKey = props.shiftKey ?? false;
    this.detail = props.detail ?? 0;
    this.isPrimary = props.isPrimary ?? true;
  }
}

export function mockPointerEvent(): typeof PointerEvent {
  return MockPointerEvent as unknown as typeof PointerEvent;
}

function mock2dContext() {
  return {
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    clearRect: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    strokeRect: vi.fn(),
    fillRect: vi.fn(),
    ellipse: vi.fn(),
    fillText: vi.fn(),
    setLineDash: vi.fn(),
    closePath: vi.fn(),
    drawImage: vi.fn(),
    setTransform: vi.fn(),
    rect: vi.fn(),
    scale: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    clip: vi.fn(),
    globalAlpha: 1,
    canvas: {
      width: 800,
      height: 600,
    },
  };
}

export function mockCanvasGetContext(): typeof HTMLCanvasElement.prototype.getContext {
  const getContext = vi.fn((contextId: string) =>
    contextId === '2d' ? mock2dContext() : null
  );
  return getContext as unknown as typeof HTMLCanvasElement.prototype.getContext;
}

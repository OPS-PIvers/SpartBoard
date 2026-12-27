import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';
import { mockPointerEvent, mockCanvasGetContext } from './testHelpers/mocks';

window.PointerEvent = mockPointerEvent();

Element.prototype.setPointerCapture = vi.fn();
Element.prototype.releasePointerCapture = vi.fn();
Element.prototype.hasPointerCapture = vi.fn();

global.ResizeObserver = class ResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
};

delete (window as { matchMedia?: unknown }).matchMedia;

HTMLCanvasElement.prototype.getContext = mockCanvasGetContext();

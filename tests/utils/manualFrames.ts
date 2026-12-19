import { act } from '@testing-library/react';
import { vi } from 'vitest';

export function manualFrames() {
  let queue = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  const requestSpy = vi
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((cb: FrameRequestCallback) => {
      const id = nextId++;
      queue.set(id, cb);
      return id;
    });
  const cancelSpy = vi
    .spyOn(window, 'cancelAnimationFrame')
    .mockImplementation((id: number) => {
      queue.delete(id);
    });
  return {
    pending: () => queue.size,
    step() {
      const due = queue;
      queue = new Map();
      act(() => {
        for (const cb of due.values()) cb(performance.now());
      });
    },
    restore() {
      requestSpy.mockRestore();
      cancelSpy.mockRestore();
    },
  };
}

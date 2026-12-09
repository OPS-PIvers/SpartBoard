import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpeechEngine, SpeechEngineCallbacks } from './types';

const callbacks = (): SpeechEngineCallbacks => ({
  onInterim: vi.fn(),
  onFinal: vi.fn(),
  onError: vi.fn(),
  onEnd: vi.fn(),
});

const fakeBase = (): SpeechEngine => ({
  punctuates: false,
  start: vi.fn(),
  stop: vi.fn(),
  abort: vi.fn(),
});

const opts = { assignmentId: 'a1' };
const start = { locale: 'en-US', language: 'en' };

// A fresh module per test, so each one starts with the chunk not yet loaded.
const freshEngine = async (base: SpeechEngine) => {
  const { createLazyHybridEngine } = await import('./lazyHybridEngine');
  return createLazyHybridEngine(base, opts);
};

describe('createLazyHybridEngine', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('waits for the chunk, then starts the engine once', async () => {
    const base = fakeBase();
    const engine = await freshEngine(base);
    engine.start(start, callbacks());
    expect(base.start).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(base.start).toHaveBeenCalledTimes(1));
  });

  it('drops a start that stop or abort cancelled while the chunk loaded', async () => {
    const base = fakeBase();
    const engine = await freshEngine(base);
    const first = callbacks();
    engine.start(start, first);
    engine.stop();
    expect(first.onEnd).toHaveBeenCalledTimes(1);
    engine.start(start, callbacks());
    engine.abort();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(base.start).not.toHaveBeenCalled();
    expect(base.stop).not.toHaveBeenCalled();
  });

  it('starts at once when the chunk is already loaded', async () => {
    const base = fakeBase();
    const engine = await freshEngine(base);
    engine.start(start, callbacks());
    await vi.waitFor(() => expect(base.start).toHaveBeenCalledTimes(1));
    engine.start(start, callbacks());
    expect(base.start).toHaveBeenCalledTimes(2);
  });

  it('falls back to the free engine when the chunk fails to load', async () => {
    vi.doMock('./hybridEngine', () => {
      throw new Error('chunk failed');
    });
    const base = fakeBase();
    const engine = await freshEngine(base);
    engine.start(start, callbacks());
    await vi.waitFor(() => expect(base.start).toHaveBeenCalledTimes(1));
    vi.doUnmock('./hybridEngine');
  });
});

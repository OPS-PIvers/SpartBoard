import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';

const h = vi.hoisted(() => ({
  order: [] as string[],
  dock: [] as unknown[],
  applied: [] as unknown[],
  setDoc: vi.fn((..._args: unknown[]) => Promise.resolve()),
  readProfile: vi.fn(
    (): Promise<{ data: () => Record<string, unknown> | undefined }> =>
      Promise.resolve({ data: () => undefined })
  ),
}));

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('@/utils/viewAsTab', () => ({ viewAsBlocksWrite: () => false }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  getDocFromServer: () => h.readProfile(),
  setDoc: (...args: unknown[]) => {
    h.order.push('write');
    return h.setDoc(...args);
  },
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'u1' },
    canAccessWidget: (type: string) => type !== 'weather',
    completeSetup: () => {
      h.order.push('complete');
      return Promise.resolve();
    },
  }),
}));
vi.mock('@/context/useToolVisibility', () => ({
  useToolVisibility: () => ({
    dockItems: h.dock,
    reorderDockItems: () => h.order.push('dock'),
    applySavedDock: (items: unknown) => {
      h.applied.push(items);
      h.order.push('dock');
    },
  }),
}));

const { FirstRunSetup } = await import('./FirstRunSetup');

describe('FirstRunSetup', () => {
  beforeEach(() => {
    h.order.length = 0;
    h.applied.length = 0;
    h.setDoc.mockClear();
    h.readProfile.mockReset();
    h.readProfile.mockResolvedValue({ data: () => undefined });
    h.dock = [];
    vi.useRealTimers();
  });

  it('saves the default dock with setup done, then finishes setup, behind the loader', async () => {
    render(<FirstRunSetup fallback={<p>Loading</p>} />);
    expect(screen.getByText('Loading')).toBeInTheDocument();
    await waitFor(() => expect(h.order).toContain('complete'));
    expect(h.order.slice(0, 3)).toEqual(['write', 'dock', 'complete']);
    const written = h.setDoc.mock.calls[0]?.[1] as {
      dockItems: { toolType: string }[];
      setupCompleted: boolean;
      dockInitialized: boolean;
    };
    expect(written.setupCompleted).toBe(true);
    expect(written.dockInitialized).toBe(true);
    expect(written.dockItems.map((i) => i.toolType)).not.toContain('weather');
    expect(written.dockItems.map((i) => i.toolType)).toContain('clock');
  });

  it('applies a saved dock found on the server without writing it', async () => {
    const saved = [{ type: 'tool', toolType: 'dice' }];
    h.readProfile.mockResolvedValueOnce({
      data: () => ({ dockItems: saved }),
    });
    render(<FirstRunSetup fallback={<p>Loading</p>} />);
    await waitFor(() => expect(h.order).toContain('complete'));
    expect(h.order).toEqual(['dock', 'complete']);
    expect(h.applied).toEqual([saved]);
    expect(h.setDoc).not.toHaveBeenCalled();
  });

  it('leaves a dock emptied on purpose alone and still finishes setup', async () => {
    h.readProfile.mockResolvedValueOnce({
      data: () => ({ dockItems: [], dockInitialized: true }),
    });
    render(<FirstRunSetup fallback={<p>Loading</p>} />);
    await waitFor(() => expect(h.order).toContain('complete'));
    expect(h.order).toEqual(['complete']);
    expect(h.setDoc).not.toHaveBeenCalled();
  });

  const failWith = (code: string) => Object.assign(new Error(code), { code });

  const renderUnreadable = async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<FirstRunSetup fallback={<p>Loading</p>} />);
    await act(() => vi.advanceTimersByTimeAsync(0));
  };
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  it('saves nothing and stays unfinished until the profile can be read', async () => {
    h.readProfile.mockRejectedValueOnce(failWith('unavailable'));
    await renderUnreadable();
    expect(h.order).toEqual([]);
    expect(h.setDoc).not.toHaveBeenCalled();
    await wait(3000);
    expect(h.order).toEqual(['write', 'dock', 'complete']);
  });

  it('finishes setup on a refused read without retrying or writing', async () => {
    h.readProfile.mockRejectedValue(failWith('permission-denied'));
    await renderUnreadable();
    expect(h.order).toEqual(['dock', 'complete']);
    await wait(120000);
    expect(h.readProfile).toHaveBeenCalledTimes(1);
    expect(h.setDoc).not.toHaveBeenCalled();
  });

  it('gives up on an unavailable server after five attempts, backing off', async () => {
    h.readProfile.mockRejectedValue(failWith('unavailable'));
    await renderUnreadable();
    for (const [index, delay] of [3000, 6000, 12000, 30000].entries()) {
      await wait(delay - 1);
      expect(h.readProfile).toHaveBeenCalledTimes(index + 1);
      await wait(1);
      expect(h.readProfile).toHaveBeenCalledTimes(index + 2);
    }
    expect(h.order).toEqual(['dock', 'complete']);
    expect(h.setDoc).not.toHaveBeenCalled();
    await wait(120000);
    expect(h.readProfile).toHaveBeenCalledTimes(5);
  });

  it('keeps retrying while the device is offline', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    h.readProfile.mockRejectedValue(failWith('unavailable'));
    await renderUnreadable();
    await wait(300000);
    expect(h.order).toEqual([]);
    expect(h.readProfile.mock.calls.length).toBeGreaterThan(5);
    onLine.mockRestore();
  });

  it('leaves an already loaded dock alone when it gives up', async () => {
    h.dock = [{ type: 'tool', toolType: 'dice' }];
    h.readProfile.mockRejectedValue(failWith('permission-denied'));
    await renderUnreadable();
    expect(h.order).toEqual(['complete']);
    expect(h.setDoc).not.toHaveBeenCalled();
  });
});

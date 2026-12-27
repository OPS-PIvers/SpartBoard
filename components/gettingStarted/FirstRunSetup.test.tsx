import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';

const h = vi.hoisted(() => ({
  order: [] as string[],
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
    reorderDockItems: () => h.order.push('dock'),
  }),
}));

const { FirstRunSetup } = await import('./FirstRunSetup');

describe('FirstRunSetup', () => {
  beforeEach(() => {
    h.order.length = 0;
    h.setDoc.mockClear();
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

  it.each([
    [
      'a customized dock',
      () =>
        Promise.resolve({
          data: () => ({ dockItems: [{ type: 'tool', toolType: 'dice' }] }),
        }),
    ],
    [
      'a dock emptied on purpose',
      () =>
        Promise.resolve({
          data: () => ({ dockItems: [], dockInitialized: true }),
        }),
    ],
  ])('leaves %s alone and still finishes setup', async (_name, read) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.readProfile.mockImplementationOnce(read);
    render(<FirstRunSetup fallback={<p>Loading</p>} />);
    await waitFor(() => expect(h.order).toContain('complete'));
    expect(h.order).toEqual(['complete']);
    expect(h.setDoc).not.toHaveBeenCalled();
  });

  it('saves nothing and stays unfinished until the profile can be read', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.readProfile.mockRejectedValueOnce(new Error('client is offline'));
    render(<FirstRunSetup fallback={<p>Loading</p>} />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(h.order).toEqual([]);
    expect(h.setDoc).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(h.order).toEqual(['write', 'dock', 'complete']);
    vi.useRealTimers();
  });
});

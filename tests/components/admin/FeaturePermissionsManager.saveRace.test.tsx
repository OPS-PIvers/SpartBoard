import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  render,
  screen,
  cleanup,
  fireEvent,
  act,
  waitFor,
} from '@testing-library/react';

const setDocMock = vi.hoisted(() => vi.fn());
const addToast = vi.hoisted(() => vi.fn());
const stored = vi.hoisted(() => ({
  doc: undefined as Record<string, unknown> | undefined,
}));

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'col'),
  doc: vi.fn(() => ({})),
  runTransaction: (_db: unknown, run: (tx: unknown) => Promise<unknown>) => {
    let write: unknown[] = [];
    return run({
      get: () => Promise.resolve({ data: () => stored.doc }),
      set: (...args: unknown[]) => {
        write = args;
      },
    }).then(async (result) => {
      await setDocMock(...write);
      return result;
    });
  },
  getDocs: () => {
    const loaded = stored.doc;
    return Promise.resolve({
      forEach: (cb: (d: unknown) => void) => {
        if (loaded) cb({ data: () => ({ ...loaded }) });
      },
    });
  },
  getDoc: vi.fn().mockResolvedValue({ exists: () => false }),
  addDoc: vi.fn(),
  serverTimestamp: vi.fn(),
}));

vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => [],
  useAdminBuildingsState: () => ({ buildings: [], isLoading: false }),
}));
vi.mock('@/hooks/useStorage', () => ({
  useStorage: () => ({ uploadWeatherImage: vi.fn() }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { email: 'admin@test.com' } }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn().mockResolvedValue(true) }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast }),
}));

import { FeaturePermissionsManager } from '@/components/admin/FeaturePermissionsManager';

afterEach(cleanup);

describe('FeaturePermissionsManager — edit during an in-flight save', () => {
  it(
    'keeps an edit made while a save is in flight marked unsaved',
    { timeout: 30000 },
    async () => {
      let finish: () => void = () => undefined;
      setDocMock.mockReturnValue(
        new Promise<void>((resolve) => {
          finish = resolve;
        })
      );
      render(<FeaturePermissionsManager />);

      const toggle = await screen.findByRole('switch', {
        name: 'Clock enabled',
      });
      fireEvent.click(toggle);
      const save = screen.getByRole('button', { name: 'Save Clock' });
      expect(save).toBeEnabled();

      fireEvent.click(save);
      fireEvent.click(screen.getByRole('switch', { name: 'Clock enabled' }));
      await act(async () => {
        finish();
        await Promise.resolve();
      });

      expect(screen.getByRole('button', { name: 'Save Clock' })).toBeEnabled();
    }
  );
});

describe('FeaturePermissionsManager — settings saved elsewhere', () => {
  it(
    "keeps a widget's own settings that were saved after the page loaded",
    { timeout: 30000 },
    async () => {
      setDocMock.mockReset();
      setDocMock.mockResolvedValue(undefined);
      const clock = {
        widgetType: 'clock',
        accessLevel: 'public',
        betaUsers: [],
        enabled: true,
        config: { blockedDates: [] },
      };
      stored.doc = clock;
      render(<FeaturePermissionsManager />);
      const toggle = await screen.findByRole('switch', {
        name: 'Clock enabled',
      });
      stored.doc = { ...clock, config: { blockedDates: ['2026-12-25'] } };

      fireEvent.click(toggle);
      fireEvent.click(screen.getByRole('button', { name: 'Save Clock' }));
      await waitFor(() => expect(setDocMock).toHaveBeenCalledTimes(1));

      expect(setDocMock.mock.calls[0][1]).toMatchObject({
        enabled: false,
        config: { blockedDates: ['2026-12-25'] },
      });
    }
  );

  it(
    'keeps them after an edit made while a save is in flight',
    { timeout: 30000 },
    async () => {
      setDocMock.mockReset();
      let finish: () => void = () => undefined;
      setDocMock.mockReturnValueOnce(
        new Promise<void>((resolve) => {
          finish = resolve;
        })
      );
      setDocMock.mockResolvedValue(undefined);
      const clock = {
        widgetType: 'clock',
        accessLevel: 'public',
        betaUsers: [],
        enabled: true,
        config: { blockedDates: [] },
      };
      stored.doc = clock;
      render(<FeaturePermissionsManager />);
      const toggle = await screen.findByRole('switch', {
        name: 'Clock enabled',
      });
      stored.doc = { ...clock, config: { blockedDates: ['2026-12-25'] } };

      fireEvent.click(toggle);
      fireEvent.click(screen.getByRole('button', { name: 'Save Clock' }));
      await waitFor(() => expect(setDocMock).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByRole('switch', { name: 'Clock enabled' }));
      await act(async () => {
        finish();
        await Promise.resolve();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save Clock' }));
      await waitFor(() => expect(setDocMock).toHaveBeenCalledTimes(2));

      expect(setDocMock.mock.calls[1][1]).toMatchObject({
        config: { blockedDates: ['2026-12-25'] },
      });
    }
  );
});

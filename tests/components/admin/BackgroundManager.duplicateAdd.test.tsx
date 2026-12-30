import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { BackgroundManager } from '@/components/admin/BackgroundManager';

const store = vi.hoisted(() => ({
  emit: (_rows: { id: string }[]): void => undefined,
  dashboard: { addToast: vi.fn(), removeToast: vi.fn() },
  showConfirm: vi.fn((_message: string) => Promise.resolve(false)),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => store.dashboard,
}));
vi.mock(
  '@/components/admin/BackgroundManager/BoardBackgroundDefaultsPanel',
  () => ({ BoardBackgroundDefaultsPanel: () => null })
);
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: store.showConfirm }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'a' }, canAccessFeature: () => false }),
}));
vi.mock('@/hooks/useStorage', () => ({
  useStorage: () => ({ uploadAdminBackground: vi.fn() }),
}));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: null, isConnected: false }),
}));
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => [],
}));
vi.mock('@/config/firebase', () => ({ db: {}, storage: {} }));
vi.mock('firebase/storage', () => ({ ref: vi.fn(), deleteObject: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  query: vi.fn(),
  orderBy: vi.fn(),
  where: vi.fn(),
  doc: vi.fn(),
  getDocs: vi.fn(),
  deleteDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteField: vi.fn(),
  setDoc: vi.fn((_ref: unknown, data: { id: string }) => {
    store.emit([data]);
    return Promise.resolve();
  }),
  onSnapshot: vi.fn(
    (
      _q: unknown,
      onNext: (snap: { docs: { data: () => unknown }[] }) => void
    ) => {
      store.emit = (rows) =>
        onNext({ docs: rows.map((row) => ({ data: () => row })) });
      store.emit([]);
      return vi.fn();
    }
  ),
}));

describe('BackgroundManager adding a background', () => {
  it('lists it once when the live listener already delivered it', async () => {
    render(<BackgroundManager />);

    fireEvent.change(await screen.findByPlaceholderText(/^YouTube URL/), {
      target: { value: 'https://youtu.be/abc12345678' },
    });
    fireEvent.change(screen.getByPlaceholderText(/^Label/), {
      target: { value: 'Rain Cafe' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add Video/ }));

    await waitFor(() => expect(store.dashboard.addToast).toHaveBeenCalled());
    expect(screen.getAllByText('Rain Cafe')).toHaveLength(1);
  });
});

describe('BackgroundManager restoring defaults', () => {
  it('says how many stock images can be added', async () => {
    render(<BackgroundManager />);

    fireEvent.click(
      await screen.findByRole('button', { name: /Restore Defaults/ })
    );

    expect(store.showConfirm.mock.calls[0][0]).toBe(
      'This will add any of the 11 stock images missing from your managed list. Continue?'
    );
  });
});

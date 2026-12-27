import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import { setDoc } from 'firebase/firestore';
import { MusicManager } from '@/components/admin/MusicManager';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'a' }, canAccessFeature: () => false }),
}));
const mocks = vi.hoisted(() => ({
  addToast: vi.fn(),
  emit: (_extra: unknown[]): void => undefined,
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: mocks.addToast }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => [],
}));
vi.mock('@/config/firebase', () => ({ db: {}, storage: {} }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  setDoc: vi.fn().mockRejectedValue(new Error('permission-denied')),
  onSnapshot: vi.fn(
    (
      _ref: unknown,
      onNext: (snap: { exists: () => boolean; data: () => unknown }) => void
    ) => {
      mocks.emit = (extra) =>
        onNext({
          exists: () => true,
          data: () => ({
            stations: [
              {
                id: 's1',
                title: 'Station',
                channel: 'C',
                url: 'https://youtu.be/abc12345678',
                thumbnail:
                  'https://img.youtube.com/vi/abc12345678/hqdefault.jpg',
                isActive: true,
                order: 0,
              },
              ...extra,
            ],
          }),
        });
      mocks.emit([]);
      return vi.fn();
    }
  ),
}));

const setDocMock = setDoc as unknown as Mock;

const holdSave = () => {
  let fail: () => void = () => undefined;
  setDocMock.mockImplementationOnce(
    (_ref: unknown, data: { stations: unknown[] }) => {
      mocks.emit(data.stations.slice(1));
      return new Promise((_resolve, reject) => {
        fail = () => reject(new Error('permission-denied'));
      });
    }
  );
  return () =>
    act(async () => {
      mocks.emit([]);
      fail();
      await Promise.resolve();
    });
};

const addStation = () => {
  fireEvent.click(screen.getByRole('button', { name: /Add Station/i }));
  fireEvent.change(screen.getByPlaceholderText('YouTube or Spotify URL'), {
    target: { value: 'https://youtu.be/abc12345678' },
  });
};

const failed = () =>
  waitFor(() =>
    expect(mocks.addToast).toHaveBeenCalledWith('Save failed', 'error')
  );

describe('MusicManager save failure', () => {
  beforeEach(() => {
    mocks.addToast.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('reopens the editor with a message', async () => {
    render(<MusicManager />);
    fireEvent.click(await screen.findByTitle('Edit station'));
    fireEvent.click(screen.getByText('Save Station'));

    await failed();
    expect(screen.getByText('Save Station')).toBeTruthy();
  });

  it('keeps a new station listed through the rollback snapshot', async () => {
    render(<MusicManager />);
    addStation();
    const rollBack = holdSave();
    fireEvent.click(screen.getByText('Save Station'));
    await rollBack();

    await failed();
    expect(screen.getByDisplayValue('New Station')).toBeTruthy();
    expect(screen.getByText('Save Station')).toBeTruthy();
  });

  it('still reports the failure when another station is being edited', async () => {
    render(<MusicManager />);
    addStation();
    const rollBack = holdSave();
    fireEvent.click(screen.getByText('Save Station'));
    fireEvent.click(screen.getAllByTitle('Edit station')[0]);
    await rollBack();

    await failed();
    expect(screen.getByDisplayValue('Station')).toBeTruthy();
    expect(screen.queryByDisplayValue('New Station')).toBeNull();
  });
});

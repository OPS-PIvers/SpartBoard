import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MusicManager } from '@/components/admin/MusicManager';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'a' }, canAccessFeature: () => false }),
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
      onNext({
        exists: () => true,
        data: () => ({
          stations: [
            {
              id: 's1',
              title: 'Station',
              channel: 'C',
              url: 'https://youtu.be/abc12345678',
              thumbnail: 'https://img.youtube.com/vi/abc12345678/hqdefault.jpg',
              isActive: true,
              order: 0,
            },
          ],
        }),
      });
      return vi.fn();
    }
  ),
}));

describe('MusicManager save failure', () => {
  it('reopens the editor with a message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<MusicManager />);
    fireEvent.click(await screen.findByTitle('Edit station'));
    fireEvent.click(screen.getByText('Save Station'));

    expect(await screen.findByText('Save failed')).toBeTruthy();
    expect(screen.getByText('Save Station')).toBeTruthy();
  });

  it('keeps a new station in the editor so it can be saved again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<MusicManager />);
    fireEvent.click(screen.getByRole('button', { name: /Add Station/i }));
    fireEvent.change(screen.getByPlaceholderText('YouTube or Spotify URL'), {
      target: { value: 'https://youtu.be/abc12345678' },
    });
    fireEvent.click(screen.getByText('Save Station'));

    expect(await screen.findByText('Save failed')).toBeTruthy();
    expect(screen.getByDisplayValue('New Station')).toBeTruthy();
  });
});

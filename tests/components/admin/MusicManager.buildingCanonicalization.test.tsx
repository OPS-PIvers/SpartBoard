import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const mockUser = { email: 'admin@example.com', uid: 'admin-uid' };
const mockBuildings = [
  { id: 'high', name: 'Orono High School', gradeLabel: '9-12' },
];

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: mockUser, canAccessFeature: () => false }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockBuildings,
}));

vi.mock('@/config/firebase', () => ({ db: {}, storage: {} }));

const legacyStation = {
  id: 'station1',
  title: 'Legacy Assigned Station',
  channel: 'Some Channel',
  url: 'https://youtu.be/abc12345678',
  thumbnail: 'https://img.youtube.com/vi/abc12345678/hqdefault.jpg',
  color: '#fff',
  isActive: true,
  order: 0,
  buildingIds: ['orono-high-school'],
};

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({})),
  setDoc: vi.fn().mockResolvedValue(undefined),
  onSnapshot: vi.fn(
    (
      _docRef: unknown,
      onNext: (snap: { exists: () => boolean; data: () => unknown }) => void
    ) => {
      onNext({
        exists: () => true,
        data: () => ({ stations: [legacyStation] }),
      });
      return vi.fn();
    }
  ),
}));

import { setDoc } from 'firebase/firestore';
import { MusicManager } from '@/components/admin/MusicManager';

const setDocMock = setDoc as unknown as Mock;

describe('MusicManager — building id canonicalization', () => {
  beforeEach(() => {
    setDocMock.mockClear();
  });

  it('shows a legacy-id-assigned building as checked in the editor', async () => {
    render(<MusicManager />);

    fireEvent.click(await screen.findByTitle('Edit station'));

    const highSchoolButton = await screen.findByRole('button', {
      name: /Orono High School/,
    });
    expect(highSchoolButton.className).toContain('bg-indigo-50');
  });

  it('fully unassigns a legacy-id building on toggle instead of adding a duplicate canonical id', async () => {
    render(<MusicManager />);

    fireEvent.click(await screen.findByTitle('Edit station'));

    const highSchoolButton = await screen.findByRole('button', {
      name: /Orono High School/,
    });
    fireEvent.click(highSchoolButton);

    fireEvent.click(screen.getByText('Save Station'));

    await waitFor(() => expect(setDocMock).toHaveBeenCalled());
    const [, writtenData] = setDocMock.mock.calls[0] as [
      unknown,
      { stations: { buildingIds?: string[] }[] },
    ];
    expect(writtenData.stations[0].buildingIds).toEqual([]);
  });

  it('does not save an unfinished new station when another station is edited instead', async () => {
    render(<MusicManager />);
    await screen.findByTitle('Edit station');
    fireEvent.click(screen.getByRole('button', { name: /Add Station/i }));
    fireEvent.click(screen.getByTitle('Edit station'));
    fireEvent.click(screen.getByText('Save Station'));

    await waitFor(() => expect(setDocMock).toHaveBeenCalled());
    const [, saved] = setDocMock.mock.calls[0] as [
      unknown,
      { stations: { id: string }[] },
    ];
    expect(saved.stations.map((s) => s.id)).toEqual(['station1']);
  });

  it('keeps a saved station when editing it is cancelled after starting a new one', async () => {
    render(<MusicManager />);
    await screen.findByTitle('Edit station');
    fireEvent.click(screen.getByRole('button', { name: /Add Station/i }));
    fireEvent.click(screen.getByTitle('Edit station'));
    fireEvent.click(screen.getByText('Cancel'));

    expect(screen.getByText('Legacy Assigned Station')).toBeInTheDocument();
  });
});

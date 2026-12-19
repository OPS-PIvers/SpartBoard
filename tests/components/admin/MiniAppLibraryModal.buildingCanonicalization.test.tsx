import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const mockShowConfirm = vi.fn().mockResolvedValue(true);
const mockAddToast = vi.fn();
const mockBuildings = [
  { id: 'high', name: 'Orono High School', gradeLabel: '9-12' },
];

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: mockShowConfirm }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: mockAddToast }),
}));

vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockBuildings,
}));

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));

const legacyApp = {
  id: 'app1',
  title: 'Legacy Assigned App',
  html: '<div>hi</div>',
  buildings: ['orono-high-school'],
  order: 0,
  createdAt: 1,
};

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  orderBy: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  setDoc: vi.fn().mockResolvedValue(undefined),
  deleteDoc: vi.fn().mockResolvedValue(undefined),
  writeBatch: vi.fn(() => ({
    update: vi.fn(),
    commit: vi.fn().mockResolvedValue(undefined),
  })),
  onSnapshot: vi.fn(
    (
      _q: unknown,
      onNext: (snap: { docs: { id: string; data: () => unknown }[] }) => void
    ) => {
      onNext({ docs: [{ id: legacyApp.id, data: () => legacyApp }] });
      return vi.fn();
    }
  ),
}));

import { setDoc } from 'firebase/firestore';
import { MiniAppLibraryModal } from '@/components/admin/MiniAppLibraryModal';

const setDocMock = setDoc as unknown as Mock;

describe('MiniAppLibraryModal — building id canonicalization', () => {
  beforeEach(() => {
    setDocMock.mockClear();
  });

  it('shows a legacy-id-assigned building as selected in the editor', async () => {
    render(<MiniAppLibraryModal onClose={vi.fn()} />);

    fireEvent.click(await screen.findByTitle('Edit'));

    const highSchoolButton = await screen.findByRole('button', {
      name: /Orono High School/,
    });
    expect(highSchoolButton.className).toContain('bg-violet-600');
  });

  it('fully unassigns a legacy-id building on toggle instead of adding a duplicate canonical id', async () => {
    render(<MiniAppLibraryModal onClose={vi.fn()} />);

    fireEvent.click(await screen.findByTitle('Edit'));

    const highSchoolButton = await screen.findByRole('button', {
      name: /Orono High School/,
    });
    fireEvent.click(highSchoolButton);

    fireEvent.click(screen.getByText('Update App'));

    await waitFor(() => expect(setDocMock).toHaveBeenCalled());
    const [, writtenData] = setDocMock.mock.calls[0] as [
      unknown,
      { buildings: string[] },
    ];
    expect(writtenData.buildings).toEqual([]);
  });
});

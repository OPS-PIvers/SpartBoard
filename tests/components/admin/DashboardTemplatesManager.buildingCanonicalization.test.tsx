import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const mockUser = { email: 'admin@example.com' };
const mockShowConfirm = vi.fn().mockResolvedValue(true);
const mockAddToast = vi.fn();
const mockBuildings = [
  { id: 'high', name: 'Orono High School', gradeLabel: '9-12' },
];

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: mockUser, canAccessFeature: () => true }),
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: mockShowConfirm }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: mockAddToast }),
}));

vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockBuildings,
}));

vi.mock('@/hooks/useTemplateStore', () => ({
  mockTemplateStore: {
    save: vi.fn(),
    remove: vi.fn(),
    getAll: vi.fn(() => []),
  },
}));

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));

const legacyTemplate = {
  id: 'tpl1',
  type: 'board',
  name: 'Legacy Assigned Template',
  description: '',
  widgets: [],
  tags: [],
  targetGradeLevels: [],
  targetBuildings: ['orono-high-school'],
  enabled: true,
  accessLevel: 'public',
  createdAt: 1,
  updatedAt: 1,
  createdBy: 'admin@example.com',
};

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  orderBy: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  setDoc: vi.fn().mockResolvedValue(undefined),
  deleteDoc: vi.fn().mockResolvedValue(undefined),
  addDoc: vi.fn().mockResolvedValue({ id: 'new-id' }),
  onSnapshot: vi.fn(
    (
      _q: unknown,
      onNext: (snap: { docs: { id: string; data: () => unknown }[] }) => void
    ) => {
      onNext({ docs: [{ id: legacyTemplate.id, data: () => legacyTemplate }] });
      return vi.fn();
    }
  ),
}));

import { setDoc } from 'firebase/firestore';
import { DashboardTemplatesManager } from '@/components/admin/DashboardTemplatesManager';

const setDocMock = setDoc as unknown as Mock;

describe('DashboardTemplatesManager — building id canonicalization', () => {
  beforeEach(() => {
    setDocMock.mockClear();
  });

  it('shows a legacy-id-assigned building as selected', async () => {
    render(<DashboardTemplatesManager />);

    const highSchoolButton = await screen.findByTitle('Orono High School');
    expect(highSchoolButton.className).toContain('bg-brand-blue-primary');
  });

  it('fully unassigns a legacy-id building on toggle instead of adding a duplicate canonical id', async () => {
    render(<DashboardTemplatesManager />);

    const highSchoolButton = await screen.findByTitle('Orono High School');
    fireEvent.click(highSchoolButton);

    fireEvent.click(screen.getByTitle('Save changes'));

    await waitFor(() => expect(setDocMock).toHaveBeenCalled());
    const [, writtenData] = setDocMock.mock.calls[0] as [
      unknown,
      { targetBuildings: string[] },
    ];
    expect(writtenData.targetBuildings).toEqual([]);
  });
});

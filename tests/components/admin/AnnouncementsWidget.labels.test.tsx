import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: true }));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'col'),
  onSnapshot: vi.fn((_q: unknown, onNext: (snap: unknown) => void) => {
    onNext({ forEach: vi.fn() });
    return vi.fn();
  }),
  doc: vi.fn(() => ({})),
  setDoc: vi.fn().mockResolvedValue(undefined),
  deleteDoc: vi.fn().mockResolvedValue(undefined),
  deleteField: vi.fn(),
  updateDoc: vi.fn().mockResolvedValue(undefined),
  query: vi.fn(() => 'query'),
  where: vi.fn(() => 'where'),
}));

const mockUser = { email: 'admin@example.com', uid: 'admin-uid' };
const mockBuildings = [
  { id: 'b1', name: 'North Elementary', gradeLabel: 'K-5' },
];

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: mockUser,
    orgId: 'orono',
    roleId: 'super_admin',
  }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));

vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockBuildings,
}));

vi.mock('@/components/widgets/WidgetRegistry', () => ({
  WIDGET_COMPONENTS: {},
}));

import { AnnouncementsManager } from '@/components/admin/Announcements/Widget';

afterEach(cleanup);

describe('AnnouncementsManager (create form) — label associations', () => {
  it('leaves no switch without an accessible name', async () => {
    render(<AnnouncementsManager />);

    fireEvent.click(
      await screen.findByRole('button', { name: /New Announcement/i })
    );

    expect(
      screen.getByRole('switch', { name: 'Maximize (full screen)' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('switch', {
        name: 'Auto-deactivate at end date/time',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('switch', { name: 'Target North Elementary' })
    ).toBeInTheDocument();

    for (const el of screen.getAllByRole('switch')) {
      expect(el).toHaveAttribute('aria-label');
    }
  });
});

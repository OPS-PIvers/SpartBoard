import { describe, it, expect, vi, type Mock } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

const mockUser = { email: 'admin@example.com', uid: 'admin-uid' };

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
  useAdminBuildings: () => [],
}));

vi.mock('@/components/widgets/WidgetRegistry', () => ({
  WIDGET_COMPONENTS: {},
}));

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));

const announcement = {
  id: 'ann1',
  name: 'Duration Announcement',
  widgetType: 'text',
  widgetConfig: {},
  widgetSize: { w: 400, h: 300 },
  maximized: false,
  activationType: 'manual',
  isActive: false,
  activatedAt: null,
  dismissalType: 'user',
  dismissalDurationSeconds: 60,
  scheduledEndDate: '2026-01-01',
  scheduledEndTime: '08:00',
  targetBuildings: [],
  targetUsers: [],
  createdAt: 1,
  updatedAt: 1,
  createdBy: 'admin@example.com',
};

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => 'col'),
  query: vi.fn(() => 'query'),
  where: vi.fn(() => 'where'),
  doc: vi.fn(() => ({})),
  setDoc: vi.fn().mockResolvedValue(undefined),
  deleteDoc: vi.fn().mockResolvedValue(undefined),
  deleteField: vi.fn(() => 'cleared'),
  updateDoc: vi.fn().mockResolvedValue(undefined),
  onSnapshot: vi.fn(
    (
      _q: unknown,
      onNext: (snap: { forEach: (cb: (d: unknown) => void) => void }) => void
    ) => {
      onNext({
        forEach: (cb) => {
          cb({ id: announcement.id, data: () => announcement });
        },
      });
      return vi.fn();
    }
  ),
}));

import { updateDoc } from 'firebase/firestore';
import { AnnouncementsManager } from '@/components/admin/Announcements/Widget';

const updateDocMock = updateDoc as unknown as Mock;

describe('AnnouncementsManager when a time is switched off', () => {
  it('removes the saved end and dismissal times instead of leaving them behind', async () => {
    render(<AnnouncementsManager />);
    fireEvent.click(await screen.findByRole('button', { name: /Edit/i }));
    const toggle = await waitFor(() => {
      const el = document.querySelector(
        '[data-tour="admin.announcements.auto-deactivate"]'
      );
      if (!el) throw new Error('no end switch');
      return el;
    });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(updateDocMock).toHaveBeenCalled());
    const saved = (
      updateDocMock.mock.calls[0] as [unknown, Record<string, unknown>]
    )[1];
    expect(saved).toMatchObject({
      dismissalDurationSeconds: 'cleared',
      scheduledEndDate: 'cleared',
      scheduledEndTime: 'cleared',
    });
    expect(Object.values(saved)).not.toContain(undefined);
  });
});

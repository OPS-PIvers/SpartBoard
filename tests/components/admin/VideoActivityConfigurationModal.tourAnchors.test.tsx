import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { VideoActivityConfigurationModal } from '@/components/admin/VideoActivityConfigurationModal';

const mocks = vi.hoisted(() => ({
  dashboard: { addToast: vi.fn() },
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => mocks.dashboard,
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => [
    { id: 'high', name: 'Orono High School', gradeLabel: '9-12' },
  ],
}));
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  query: vi.fn(),
  orderBy: vi.fn(),
  doc: vi.fn(),
  setDoc: vi.fn(),
  deleteDoc: vi.fn(),
  onSnapshot: vi.fn(
    (
      _q: unknown,
      onNext: (snap: { forEach: (cb: (d: unknown) => void) => void }) => void
    ) => {
      onNext({
        forEach: (cb) =>
          cb({ id: 'a1', data: () => ({ title: 'A', buildings: [] }) }),
      });
      return vi.fn();
    }
  ),
}));

describe('VideoActivityConfigurationModal tour anchors', () => {
  it('keeps both the listed anchors and the settings anchors', () => {
    render(
      <VideoActivityConfigurationModal
        onClose={vi.fn()}
        permission={{
          widgetType: 'video-activity',
          accessLevel: 'public',
          betaUsers: [],
          enabled: true,
        }}
        onSave={vi.fn()}
      />
    );

    for (const [own, alias] of [
      ['video-activity.admin-tab', 'view-list'],
      ['video-activity.admin-tab', 'view-settings'],
      ['video-activity.admin-building-all', 'buildings-all-a1'],
      ['video-activity.admin-building', 'building-a1-high'],
      ['video-activity.admin-delete', 'remove-a1'],
    ]) {
      const el = document.querySelector(
        `[data-tour-alias="admin.widget-config.field#${alias}"]`
      );
      expect(el?.getAttribute('data-tour')).toBe(own);
      expect(el?.getAttribute('data-tour-widget-type')).toBe('video-activity');
    }
  });
});

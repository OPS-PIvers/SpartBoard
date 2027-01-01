import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Sidebar } from '@/components/layout/sidebar/Sidebar';
import type { Dashboard } from '@/types';

vi.mock('@/components/layout/sidebar/SidebarClasses', () => ({
  SidebarClasses: () => <div data-testid="sidebar-classes-stub" />,
}));

let rosters: { id: string }[] = [];
let plcs: { id: string }[] = [];
let quickAccessWidgets: string[] = [];

const emptyDashboard: Dashboard = {
  id: 'd1',
  name: 'Board 1',
  background: 'bg-slate-900',
  widgets: [],
  createdAt: 0,
};

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1', email: 'teacher@example.com' },
    signOut: vi.fn(),
    isAdmin: false,
    appSettings: {},
    isExternalUser: false,
    canAccessFeature: () => false,
    canAccessWidget: () => true,
    selectedBuildings: [],
  }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    dashboards: [emptyDashboard],
    activeDashboard: { ...emptyDashboard, settings: { quickAccessWidgets } },
    isSaving: false,
    clearAllWidgets: vi.fn(),
    rosters,
    annotationActive: false,
    openAnnotation: vi.fn(),
    closeAnnotation: vi.fn(),
    isActiveBoardReadOnly: false,
  }),
}));

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ isConnected: false }),
}));

vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: () => ({
    plcs,
    loading: false,
    createPlc: vi.fn(),
    leavePlc: vi.fn(),
    deletePlc: vi.fn(),
  }),
}));

vi.mock('@/hooks/usePlcInvitations', () => ({
  usePlcInvitations: () => ({
    pendingInvites: [],
    sentInvites: [],
    loading: false,
    sendInvite: vi.fn(),
    acceptInvite: vi.fn(),
    declineInvite: vi.fn(),
    revokeInvite: vi.fn(),
  }),
}));

vi.mock('@/hooks/useChangelog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useChangelog')>();
  return {
    ...actual,
    useChangelog: () => ({
      entries: [],
      loading: false,
      error: null,
      latestVersion: null,
      entriesSinceCurrent: [],
    }),
  };
});

vi.mock('@/hooks/useAppVersion', () => ({
  useAppVersion: () => ({ updateAvailable: false, reloadApp: vi.fn() }),
}));

const openMenu = async () => {
  render(<Sidebar />);
  await userEvent.click(
    await screen.findByRole('button', { name: 'Open Menu' })
  );
  await screen.findByRole('button', { name: 'Close Menu' });
};

describe('Sidebar counts', () => {
  beforeEach(() => {
    rosters = [];
    plcs = [];
    quickAccessWidgets = [];
  });

  it('leaves out every count that is zero', async () => {
    await openMenu();
    expect(screen.getByRole('button', { name: 'My Classes' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'My Teams' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Quick Access' })).toBeVisible();
  });

  it('still shows a count above zero', async () => {
    rosters = [{ id: 'r1' }, { id: 'r2' }];
    plcs = [{ id: 'p1' }];
    quickAccessWidgets = ['clock'];
    await openMenu();
    expect(
      screen.getByRole('button', { name: /My Classes\s*2/ })
    ).toBeVisible();
    expect(screen.getByRole('button', { name: /My Teams\s*1/ })).toBeVisible();
    expect(
      screen.getByRole('button', { name: /Quick Access\s*1\/2/ })
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: /Boards & Folders\s*1/ })
    ).toBeVisible();
  });
});

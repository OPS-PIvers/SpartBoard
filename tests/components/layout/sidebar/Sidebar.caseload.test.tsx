import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Sidebar } from '@/components/layout/sidebar/Sidebar';
import { clearHasCaseloadCache } from '@/hooks/supportStaff/useCaseload';
import type { Dashboard } from '@/types';

vi.mock('@/components/layout/sidebar/SidebarClasses', () => ({
  SidebarClasses: () => <div data-testid="sidebar-classes-stub" />,
}));

const hasCaseload = vi.fn<() => Promise<boolean>>();
vi.mock('@/utils/supportStaff/caseload', () => ({
  getHasCaseload: () => hasCaseload(),
}));

let supportStaffOn = true;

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
    canAccessFeature: (id: string) => id === 'support-staff' && supportStaffOn,
    canAccessWidget: () => true,
    selectedBuildings: [],
  }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    dashboards: [emptyDashboard],
    activeDashboard: emptyDashboard,
    isSaving: false,
    clearAllWidgets: vi.fn(),
    rosters: [],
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
    plcs: [],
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
    inviteCount: 0,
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

describe('Sidebar Caseload entry', () => {
  beforeEach(() => {
    supportStaffOn = true;
    hasCaseload.mockReset();
    clearHasCaseloadCache();
  });

  it('shows Caseload to someone added as Support staff', async () => {
    hasCaseload.mockResolvedValue(true);
    await openMenu();
    expect(
      await screen.findByRole('button', { name: 'Caseload' })
    ).toBeInTheDocument();
  });

  it('hides Caseload from a flagged user with no caseload', async () => {
    hasCaseload.mockResolvedValue(false);
    await openMenu();
    await waitFor(() => expect(hasCaseload).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Caseload' })).toBeNull();
  });

  it('hides Caseload when the server refuses the check', async () => {
    hasCaseload.mockRejectedValue(
      Object.assign(new Error('no'), { code: 'functions/permission-denied' })
    );
    await openMenu();
    await waitFor(() => expect(hasCaseload).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Caseload' })).toBeNull();
  });

  it('asks again on the next menu open after a failed check', async () => {
    hasCaseload
      .mockRejectedValueOnce(
        Object.assign(new Error('down'), { code: 'functions/unavailable' })
      )
      .mockResolvedValue(true);
    render(<Sidebar />);
    await waitFor(() => expect(hasCaseload).toHaveBeenCalledTimes(1));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Open Menu' })
    );
    expect(
      await screen.findByRole('button', { name: 'Caseload' })
    ).toBeInTheDocument();
  });

  it('never asks the server when the flag is off', async () => {
    supportStaffOn = false;
    await openMenu();
    expect(hasCaseload).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Caseload' })).toBeNull();
  });
});

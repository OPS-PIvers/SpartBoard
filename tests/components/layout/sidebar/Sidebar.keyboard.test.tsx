import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Sidebar } from '@/components/layout/sidebar/Sidebar';
import type { Dashboard } from '@/types';

vi.mock('@/components/layout/sidebar/SidebarClasses', async () => {
  const { useState } = await import('react');
  const { Modal } = await import('@/components/common/Modal');
  return {
    SidebarClasses: ({ isVisible }: { isVisible: boolean }) => {
      const [open, setOpen] = useState(false);
      return (
        <>
          {isVisible && (
            <button type="button" onClick={() => setOpen(true)}>
              Open class box
            </button>
          )}
          <Modal isOpen={open} onClose={() => setOpen(false)} title="Class box">
            x
          </Modal>
        </>
      );
    },
  };
});

vi.mock('@/components/backgroundsModal/BackgroundsModal', async () => {
  const { Modal } = await import('@/components/common/Modal');
  return {
    BackgroundsModal: (props: { isOpen: boolean; onClose: () => void }) => (
      <Modal {...props} title="Backgrounds box">
        <button type="button">Sky</button>
      </Modal>
    ),
  };
});
vi.mock('@/components/boardsModal/BoardsModal', async () => {
  const { Modal } = await import('@/components/common/Modal');
  return {
    BoardsModal: ({ onClose }: { onClose: () => void }) => (
      <Modal isOpen onClose={onClose} title="Boards box">
        x
      </Modal>
    ),
  };
});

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
  const user = userEvent.setup();
  render(<Sidebar />);
  const opener = screen.getByRole('button', { name: 'Open Menu' });
  opener.focus();
  await user.keyboard('{Enter}');
  return { user, opener };
};
const menu = () =>
  screen.queryByRole('dialog', { name: /^(SpartBoard|My Classes)$/ });

describe('Sidebar from the keyboard', () => {
  it('takes focus, keeps Tab inside, closes on Escape and gives focus back', async () => {
    const { user, opener } = await openMenu();
    expect(menu()).toHaveFocus();
    await user.tab({ shift: true });
    expect(menu()).toContainElement(document.activeElement as HTMLElement);
    await user.tab();
    expect(menu()).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard('{Escape}');
    expect(menu()).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('stays open when Escape closes a dialog opened over it', async () => {
    const { user } = await openMenu();
    await user.click(screen.getByRole('button', { name: /My Classes/ }));
    const row = screen.getByRole('button', { name: 'Open class box' });
    await user.click(row);
    expect(screen.getByRole('dialog', { name: 'Class box' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Class box' })).toBeNull();
    expect(menu()).not.toBeNull();
    expect(row).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(menu()).toBeNull();
  });

  it.each([
    [/Boards/, 'Boards box'],
    ['Backgrounds', 'Backgrounds box'],
  ])(
    'closes for %s and gives focus back to the menu button',
    async (rowName, dialogName) => {
      const { user, opener } = await openMenu();
      await user.click(screen.getByRole('button', { name: rowName }));
      expect(menu()).toBeNull();
      expect(screen.getByRole('dialog', { name: dialogName })).toHaveFocus();
      await user.keyboard('{Escape}');
      expect(opener).toHaveFocus();
    }
  );
});

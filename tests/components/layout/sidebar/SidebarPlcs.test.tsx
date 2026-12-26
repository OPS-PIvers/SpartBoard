import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SidebarPlcs } from '@/components/layout/sidebar/SidebarPlcs';
import type { Plc } from '@/types';

const addToast = vi.fn();
let leadUid = 'me';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: { defaultValue?: string }) =>
      opts?.defaultValue ?? key,
  }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'me' } }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn().mockResolvedValue(true) }),
}));
vi.mock('@/hooks/usePlcUnread', () => ({
  usePlcUnread: () => ({ unreadCount: 0 }),
}));
vi.mock('@/utils/plc', () => ({
  getPlcMembers: () => [],
  getPlcRole: () => (leadUid === 'me' ? 'lead' : 'member'),
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/components/plc/teams/teamRollout', () => ({
  layoutForNewTeam: vi.fn(),
}));
vi.mock('@/components/layout/sidebar/PlcEditModal', () => ({
  PlcEditModal: ({ plc }: { plc: Plc | null }) => (
    <div data-testid="edit-modal">{plc ? plc.name : 'create'}</div>
  ),
}));
vi.mock('@/components/layout/sidebar/PlcInvitesModal', () => ({
  PlcInvitesModal: () => null,
}));

const plc = { id: 'p1', name: 'Math' } as Plc;

const props = {
  isVisible: true,
  plcs: [plc],
  plcsLoading: false,
  createPlc: vi.fn(),
  leavePlc: vi.fn(),
  deletePlc: vi.fn(),
  pendingInvites: [],
  onOpenDashboard: vi.fn(),
};

const choose = (item: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'PLC actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};

describe('SidebarPlcs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    leadUid = 'me';
  });

  it('toasts when deleting a team fails', async () => {
    props.deletePlc.mockRejectedValue(new Error('offline'));
    render(<SidebarPlcs {...props} />);
    choose('Delete PLC');
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        "Couldn't delete the team. Try again.",
        'error'
      )
    );
  });

  it('toasts when leaving a team fails', async () => {
    leadUid = 'other';
    props.leavePlc.mockRejectedValue(new Error('offline'));
    render(<SidebarPlcs {...props} />);
    choose('Leave PLC');
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        "Couldn't leave the team. Try again.",
        'error'
      )
    );
  });

  it('closes the edit dialog instead of turning it into New team when the team goes away', () => {
    const { rerender } = render(<SidebarPlcs {...props} />);
    choose('Edit PLC');
    expect(screen.getByTestId('edit-modal')).toHaveTextContent('Math');
    rerender(<SidebarPlcs {...props} plcs={[]} />);
    expect(screen.queryByTestId('edit-modal')).toBeNull();
    rerender(<SidebarPlcs {...props} />);
    expect(screen.queryByTestId('edit-modal')).toBeNull();
  });
});

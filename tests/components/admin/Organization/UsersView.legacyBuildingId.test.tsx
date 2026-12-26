import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { UsersView } from '@/components/admin/Organization/views/UsersView';
import type {
  BuildingRecord,
  RoleRecord,
  UserRecord,
} from '@/types/organization';

vi.mock('@/utils/csvImport', () => ({
  parseInvitesCsv: vi.fn(() => ({ valid: [], errors: [] })),
}));

const TEACHER_ROLE: RoleRecord = {
  id: 'teacher',
  name: 'Teacher',
  blurb: 'Classroom teacher',
  color: 'emerald',
  system: true,
  perms: {} as RoleRecord['perms'],
};

const HIGH_SCHOOL: BuildingRecord = {
  id: 'high',
  orgId: 'org1',
  name: 'Orono High School',
  type: 'high',
  address: '',
  grades: '9-12',
  users: 0,
  adminEmails: [],
};

const legacyUser: UserRecord = {
  id: 'u1',
  orgId: 'org1',
  name: 'Legacy Teacher',
  email: 'legacy@example.com',
  role: 'teacher',
  buildingIds: ['orono-high-school'],
  status: 'active',
  lastActive: null,
};

const baseProps = {
  users: [legacyUser],
  roles: [TEACHER_ROLE],
  buildings: [HIGH_SCHOOL],
  activityPartial: false,
  onUpdate: vi.fn(),
  onBulkUpdate: vi.fn(),
  onRemove: vi.fn(),
  onDeleteAccount: vi.fn(),
  onInvite: vi.fn(),
  onBulkInvite: vi.fn(),
  onResendInvite: vi.fn(),
  onResetPassword: vi.fn(),
};

describe('UsersView — legacy buildingId canonicalization', () => {
  it('renders the building badge for a member with a legacy long-form buildingId', () => {
    render(
      <UsersView
        {...baseProps}
        actorRole="domain_admin"
        actorBuildingIds={['high']}
      />
    );
    const badges = screen
      .getAllByText('Orono High School')
      .filter((el) => el.tagName !== 'OPTION');
    expect(badges.length).toBeGreaterThan(0);
    expect(screen.queryByText('No buildings')).not.toBeInTheDocument();
  });

  it('keeps a legacy-ID member in scope for a building_admin scoped to the canonical building', () => {
    render(
      <UsersView
        {...baseProps}
        actorRole="building_admin"
        actorBuildingIds={['high']}
      />
    );
    const checkbox = screen.getByRole('checkbox', {
      name: /select legacy teacher/i,
    });
    expect(checkbox).not.toBeDisabled();
  });
});

describe('UsersView: editing the same person twice', () => {
  const nameBox = () =>
    document.querySelector<HTMLInputElement>(
      '[data-tour="admin.org.edit-user-name"]'
    );
  const openEdit = () => {
    fireEvent.click(screen.getByRole('button', { name: /actions|more/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^edit/i }));
  };

  it('drops cancelled changes when the window opens again', () => {
    render(
      <UsersView
        {...baseProps}
        actorRole="domain_admin"
        actorBuildingIds={['high']}
      />
    );
    openEdit();
    fireEvent.change(nameBox() as HTMLInputElement, {
      target: { value: 'Wrong Name' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    openEdit();
    expect(nameBox()?.value).toBe('Legacy Teacher');
  });
});

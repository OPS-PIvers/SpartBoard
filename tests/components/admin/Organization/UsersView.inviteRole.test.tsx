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
  roles: [
    { ...TEACHER_ROLE, id: 'building_admin', name: 'Building admin' },
    TEACHER_ROLE,
  ],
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

describe('UsersView — invite default role', () => {
  it('invites as Teacher when the role is left alone', () => {
    render(
      <UsersView
        {...baseProps}
        actorRole="domain_admin"
        actorBuildingIds={['high']}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /invite users/i }));
    fireEvent.change(screen.getByLabelText(/emails/i), {
      target: { value: 'new@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send 1 invite/i }));
    expect(baseProps.onInvite.mock.calls[0].slice(0, 2)).toEqual([
      ['new@example.com'],
      'teacher',
    ]);
  });
});

describe('UsersView — reopening Invite users', () => {
  it('starts empty after invites were sent', () => {
    render(
      <UsersView
        {...baseProps}
        actorRole="domain_admin"
        actorBuildingIds={['high']}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /invite users/i }));
    fireEvent.change(screen.getByLabelText(/emails/i), {
      target: { value: 'new@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/custom message/i), {
      target: { value: 'Welcome' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send 1 invite/i }));
    fireEvent.click(screen.getByRole('button', { name: /invite users/i }));
    expect(screen.getByLabelText(/emails/i)).toHaveValue('');
    expect(screen.getByLabelText(/custom message/i)).toHaveValue('');
    expect(
      screen.getByRole('button', { name: /send .*invite/i })
    ).toBeDisabled();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { UsersView } from '@/components/admin/Organization/views/UsersView';
import type { CheckboxProps } from '@/components/common/Checkbox';
import type {
  BuildingRecord,
  RoleRecord,
  UserRecord,
} from '@/types/organization';

const counter = vi.hoisted(() => ({ rows: 0 }));

vi.mock('@/components/common/Checkbox', () => ({
  Checkbox: ({ checked, onChange, ariaLabel }: CheckboxProps) => {
    if (ariaLabel !== 'Select all') counter.rows += 1;
    return (
      <input
        type="checkbox"
        aria-label={ariaLabel}
        checked={checked}
        onChange={(e) => onChange(e.target.checked, e)}
      />
    );
  },
}));

const USER_COUNT = 1000;

const roles: RoleRecord[] = [
  {
    id: 'teacher',
    name: 'Teacher',
    blurb: 'Classroom teacher',
    color: 'emerald',
    system: true,
    perms: {} as RoleRecord['perms'],
  },
  {
    id: 'building_admin',
    name: 'Building Admin',
    blurb: 'Building lead',
    color: 'violet',
    system: true,
    perms: {} as RoleRecord['perms'],
  },
];

const buildings: BuildingRecord[] = [
  {
    id: 'b1',
    orgId: 'org1',
    name: 'Main Building',
    type: 'high',
    address: '',
    grades: '9-12',
    users: USER_COUNT,
    adminEmails: [],
  },
  {
    id: 'b2',
    orgId: 'org1',
    name: 'Second Building',
    type: 'middle',
    address: '',
    grades: '6-8',
    users: 0,
    adminEmails: [],
  },
];

const users: UserRecord[] = Array.from({ length: USER_COUNT }, (_, i) => {
  const n = String(i).padStart(4, '0');
  return {
    id: `u${n}@example.com`,
    orgId: 'org1',
    name: `User ${n}`,
    email: `u${n}@example.com`,
    role: 'teacher',
    buildingIds: ['b1'],
    status: 'active',
    lastActive: null,
  };
});

const actorBuildingIds: string[] = [];

const props = (
  overrides: Partial<Parameters<typeof UsersView>[0]> = {}
): Parameters<typeof UsersView>[0] => ({
  users,
  roles,
  buildings,
  actorRole: 'super_admin',
  actorBuildingIds,
  activityPartial: false,
  onUpdate: vi.fn(),
  onBulkUpdate: vi.fn(),
  onRemove: vi.fn(),
  onDeleteAccount: vi.fn(),
  onInvite: vi.fn(),
  onBulkInvite: vi.fn(),
  onResendInvite: vi.fn(),
  onResetPassword: vi.fn(),
  ...overrides,
});

const mount = () => {
  const view = render(<UsersView {...props()} />);
  counter.rows = 0;
  return view;
};

describe('UsersView row renders with 1,000 users', () => {
  beforeEach(() => {
    counter.rows = 0;
  });

  it('renders only the ticked row', () => {
    mount();
    fireEvent.click(screen.getByLabelText('Select User 0007'));
    expect(counter.rows).toBe(1);
    expect(screen.getByText('1 selected')).toBeInTheDocument();
  });

  it('renders no kept row when the search narrows the list', () => {
    mount();
    fireEvent.change(screen.getByPlaceholderText('Search by name or email'), {
      target: { value: 'user 00' },
    });
    expect(counter.rows).toBe(0);
    expect(screen.getAllByRole('checkbox')).toHaveLength(101);
  });

  it('renders no row when the panel renders again with new handlers', () => {
    const view = mount();
    const onResetPassword = vi.fn();
    view.rerender(<UsersView {...props({ onResetPassword })} />);
    expect(counter.rows).toBe(0);

    const row = screen
      .getByText('User 0007')
      .closest('[class*="grid"]') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Row actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reset password' }));
    expect(onResetPassword).toHaveBeenCalledWith(users[7]);
  });

  it('renders only the row of a changed user', () => {
    const view = mount();
    const changed: UserRecord = {
      ...users[7],
      name: 'User 0007 Renamed',
      role: 'building_admin',
      buildingIds: ['b2'],
      status: 'inactive',
    };
    view.rerender(
      <UsersView
        {...props({
          users: users.map((u, i) => (i === 7 ? changed : u)),
        })}
      />
    );
    expect(counter.rows).toBe(1);
    const row = within(
      screen
        .getByText('User 0007 Renamed')
        .closest('[class*="grid"]') as HTMLElement
    );
    expect(row.getByText('Building Admin')).toBeInTheDocument();
    expect(row.getByText('Second Building')).toBeInTheDocument();
    expect(row.getByText('Inactive')).toBeInTheDocument();
  });
});

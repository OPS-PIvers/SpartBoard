import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { UsersView } from '@/components/admin/Organization/views/UsersView';
import type { CheckboxProps } from '@/components/common/Checkbox';
import { useOrgMembers } from '@/hooks/useOrgMembers';
import type { MemberRecord, RoleRecord } from '@/types/organization';

const counter = vi.hoisted(() => ({ rows: 0 }));
const firestore = vi.hoisted(() => ({
  emit: null as null | ((snapshot: unknown) => void),
}));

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
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  onSnapshot: (_ref: unknown, next: (snapshot: unknown) => void) => {
    firestore.emit = next;
    return () => undefined;
  },
}));
vi.mock('firebase/functions', () => ({
  httpsCallable: () => () => new Promise(() => undefined),
}));
vi.mock('@/config/firebase', () => ({
  db: {},
  functions: {},
  isAuthBypass: false,
}));
vi.mock('@/context/useAuth', () => {
  const auth = { user: { uid: 'u' } };
  return { useAuth: () => auth };
});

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
];
const buildings: never[] = [];
const actorBuildingIds: string[] = [];
const noop = () => undefined;

const members = (renamed?: number) =>
  Array.from({ length: USER_COUNT }, (_, i) => {
    const id = `user${String(i).padStart(4, '0')}@school.test`;
    const data: Omit<MemberRecord, 'email'> = {
      orgId: 'org1',
      name:
        i === renamed ? `Renamed ${i}` : `User ${String(i).padStart(4, '0')}`,
      roleId: 'teacher',
      buildingIds: [],
      status: 'active',
    };
    return { id, data: () => ({ ...data, buildingIds: [] }) };
  });

const Harness = () => {
  const { users } = useOrgMembers('org1');
  return (
    <UsersView
      users={users}
      roles={roles}
      buildings={buildings}
      actorRole="super_admin"
      actorBuildingIds={actorBuildingIds}
      activityPartial={false}
      onUpdate={noop}
      onBulkUpdate={noop}
      onRemove={noop}
      onDeleteAccount={noop}
      onInvite={noop}
      onBulkInvite={noop}
      onResendInvite={noop}
      onResetPassword={noop}
    />
  );
};

describe(
  'UsersView row renders after a member write with 1,000 users',
  { timeout: 60_000 },
  () => {
    beforeEach(() => {
      counter.rows = 0;
    });

    it('renders only the written row', () => {
      render(<Harness />);
      act(() => firestore.emit?.({ docs: members() }));
      counter.rows = 0;

      act(() => firestore.emit?.({ docs: members(7) }));

      expect(screen.getByText('Renamed 7')).toBeInTheDocument();
      expect(counter.rows).toBe(1);
    });
  }
);

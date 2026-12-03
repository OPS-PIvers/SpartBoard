import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Plc, PlcMember } from '@/types';
import { MembersBody } from './MembersBody';

let myUid = 'lead';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, o?: { defaultValue?: string }) => o?.defaultValue ?? '',
  }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: myUid }, orgId: 'org' }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: () => ({
    removeMember: vi.fn(),
    setMemberRole: vi.fn(),
    transferLead: vi.fn(),
    leavePlc: vi.fn(),
  }),
}));
vi.mock('@/hooks/usePlcInvitations', () => ({
  usePlcInvitations: () => ({
    sentInvites: [],
    sendInvite: vi.fn(),
    revokeInvite: vi.fn(),
  }),
}));
vi.mock('@/components/common/StaffEmailInput', () => ({
  StaffEmailInput: () => null,
}));

const member = (uid: string, role: PlcMember['role']): PlcMember => ({
  uid,
  email: `${uid}@x.org`,
  displayName: uid,
  role,
  joinedAt: 0,
  status: 'active',
});

const plc = {
  id: 'p',
  leadUid: 'lead',
  memberUids: ['lead', 'co', 'mem'],
  members: {
    lead: member('lead', 'lead'),
    co: member('co', 'coLead'),
    mem: member('mem', 'member'),
  },
} as unknown as Plc;

describe('MembersBody remove button', () => {
  it('shows Remove to the lead', () => {
    myUid = 'lead';
    render(<MembersBody plc={plc} />);
    expect(screen.getAllByRole('button', { name: /^Remove / }).length).toBe(2);
  });

  it('hides Remove from a co-lead, who can still change roles', () => {
    myUid = 'co';
    render(<MembersBody plc={plc} />);
    expect(screen.queryAllByRole('button', { name: /^Remove / }).length).toBe(
      0
    );
    expect(screen.getAllByRole('button', { name: /^Make / }).length).toBe(1);
  });
});

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SubsAuthGate } from './SubsAuthGate';

const auth = vi.hoisted(() => ({
  user: { uid: 'sub-uid', email: 'sub@orono.k12.mn.us' },
  loading: false,
  roleResolved: true,
  globalPermissionsLoaded: true,
  canAccessFeature: vi.fn(() => true),
  signInWithGoogle: vi.fn(),
  signOut: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/context/useAuth', () => ({ useAuth: () => auth }));

describe('SubsAuthGate substitute-sharing switch', () => {
  beforeEach(() => {
    auth.globalPermissionsLoaded = true;
    auth.canAccessFeature.mockReturnValue(true);
  });

  it('renders the portal when substitute sharing is on', () => {
    render(<SubsAuthGate>portal</SubsAuthGate>);
    expect(screen.getByText('portal')).toBeTruthy();
    expect(auth.canAccessFeature).toHaveBeenCalledWith('substitute-sharing');
  });

  it('shows the closed screen when substitute sharing is off', () => {
    auth.canAccessFeature.mockReturnValue(false);
    render(<SubsAuthGate>portal</SubsAuthGate>);
    expect(screen.queryByText('portal')).toBeNull();
    expect(screen.getByText('The Substitute Portal is off')).toBeTruthy();
  });

  it('waits for permissions before deciding', () => {
    auth.globalPermissionsLoaded = false;
    auth.canAccessFeature.mockReturnValue(false);
    render(<SubsAuthGate>portal</SubsAuthGate>);
    expect(screen.queryByText('portal')).toBeNull();
    expect(screen.queryByText('The Substitute Portal is off')).toBeNull();
  });
});

describe('SubsAuthGate for another district', () => {
  const other = auth as typeof auth & { orgId?: string | null };
  beforeEach(() => {
    other.user = { uid: 'sub-2', email: 'sub@other.example' };
    other.orgId = 'other-district';
    auth.globalPermissionsLoaded = true;
    auth.roleResolved = true;
    auth.signOut.mockClear();
  });

  it("lets another district's staff in once the District admins preview is on for them", () => {
    auth.canAccessFeature.mockImplementation(() => true);
    render(<SubsAuthGate>portal</SubsAuthGate>);
    expect(screen.getByText('portal')).toBeTruthy();
    expect(auth.canAccessFeature).toHaveBeenCalledWith('district-admins');
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('signs them out while the preview is off', () => {
    auth.canAccessFeature.mockImplementation(
      (id?: string) => id !== 'district-admins'
    );
    render(<SubsAuthGate>portal</SubsAuthGate>);
    expect(screen.queryByText('portal')).toBeNull();
    expect(auth.signOut).toHaveBeenCalled();
  });

  it('waits for membership before deciding, without signing out', () => {
    auth.roleResolved = false;
    render(<SubsAuthGate>portal</SubsAuthGate>);
    expect(screen.queryByText('portal')).toBeNull();
    expect(auth.signOut).not.toHaveBeenCalled();
  });

  it('ZERO CHANGE: a non-Orono address in Orono stays out', () => {
    other.orgId = 'orono';
    auth.canAccessFeature.mockImplementation(() => true);
    render(<SubsAuthGate>portal</SubsAuthGate>);
    expect(screen.queryByText('portal')).toBeNull();
    expect(auth.signOut).toHaveBeenCalled();
  });
});

describe('SubsAuthGate for an unlicensed district', () => {
  const u = auth as typeof auth & {
    orgId?: string | null;
    signInUnlicensed?: boolean;
  };
  beforeEach(() => {
    u.user = { uid: 'sub-3', email: 'sub@unlicensed.example' };
    u.orgId = null;
    u.signInUnlicensed = true;
    auth.signOut.mockClear();
  });

  it('shows the not-licensed screen and keeps the account signed in until Sign out', () => {
    render(<SubsAuthGate>portal</SubsAuthGate>);
    expect(screen.queryByText('portal')).toBeNull();
    expect(screen.getByText(/doesn’t have a .* license/)).toBeTruthy();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});

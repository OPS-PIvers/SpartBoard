import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));

const auth = vi.hoisted(() => ({
  isAdmin: false,
  roleId: 'domain_admin',
  orgId: 'other-district',
  flagOn: true,
  libraryOn: false,
  widgetsOff: new Set<string>(),
  listsLoaded: true,
}));
const callOrgAdmin = vi.hoisted(() => vi.fn(() => Promise.resolve()));

vi.mock('@/utils/orgAdminClient', () => ({ callOrgAdmin }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    isAdmin: auth.isAdmin,
    user: { uid: 'u1', email: 'admin@other.example' },
    roleId: auth.roleId,
    orgId: auth.orgId,
    canAccessFeature: (id: string) =>
      (id === 'district-admins' && auth.flagOn) ||
      (id === 'district-library' && auth.libraryOn),
    districtOffLists: auth.listsLoaded
      ? { widgetsOff: auth.widgetsOff, featuresOff: new Set() }
      : undefined,
    districtOffers: {
      widget: (t: string) => t === 'clock' || t === 'dice',
      feature: (id: string) => id === 'magic-layout',
    },
  }),
}));
vi.mock('@/components/admin/Organization/OrganizationPanel', () => ({
  OrganizationPanel: () => <div data-testid="org-panel" />,
}));
vi.mock('@/components/admin/FeaturePermissionsManager', () => ({
  FeaturePermissionsManager: () => <div data-testid="feature-perms" />,
}));
vi.mock('@/components/admin/DistrictLibrary/DistrictLibraryPanel', () => ({
  DistrictLibraryPanel: () => <div data-testid="library-panel" />,
}));

import { AdminSettings } from '@/components/admin/AdminSettings';

beforeEach(() => {
  Object.assign(auth, {
    isAdmin: false,
    roleId: 'domain_admin',
    orgId: 'other-district',
    flagOn: true,
    libraryOn: false,
    widgetsOff: new Set<string>(),
    listsLoaded: true,
  });
  callOrgAdmin.mockClear();
  window.localStorage.removeItem('spart.adminSettings.lastTab');
});

const tabNames = () =>
  screen.getAllByRole('tab').map((t) => t.textContent?.trim());

describe('District page', () => {
  it("gives another district's admin Organization, Widgets and Features only", () => {
    render(<AdminSettings onClose={vi.fn()} />);
    expect(tabNames()).toEqual(['Organization', 'Widgets', 'Features']);
    expect(screen.getByTestId('org-panel')).toBeInTheDocument();
  });

  it('adds the District library when the district has it', () => {
    auth.libraryOn = true;
    const { unmount } = render(<AdminSettings onClose={vi.fn()} />);
    expect(tabNames()).toEqual([
      'Organization',
      'Widgets',
      'Features',
      'District library',
    ]);
    fireEvent.click(screen.getByRole('tab', { name: 'District library' }));
    expect(screen.getByTestId('library-panel')).toBeInTheDocument();
    unmount();
    auth.roleId = 'building_admin';
    render(<AdminSettings onClose={vi.fn()} />);
    expect(tabNames()).toEqual(['Organization']);
  });

  it('lists only what the package offers and saves a switch', async () => {
    render(<AdminSettings onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('tab', { name: /widgets/i }));
    expect(screen.getByTestId('district-row-clock')).toBeInTheDocument();
    expect(screen.getByTestId('district-row-dice')).toBeInTheDocument();
    expect(screen.queryByTestId('district-row-quiz')).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('switch', { name: /clock for your teachers/i })
    );
    await waitFor(() =>
      expect(callOrgAdmin).toHaveBeenCalledWith({
        action: 'setDistrictSwitch',
        orgId: 'other-district',
        kind: 'widget',
        id: 'clock',
        on: false,
      })
    );
  });

  it('keeps switches off-limits until the saved lists load', () => {
    auth.listsLoaded = false;
    render(<AdminSettings onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('tab', { name: /widgets/i }));
    const clock = screen.getByRole('switch', {
      name: /clock for your teachers/i,
    });
    expect(clock).toBeDisabled();
    fireEvent.click(clock);
    expect(callOrgAdmin).not.toHaveBeenCalled();
  });

  it('shows a saved off widget as off', () => {
    auth.widgetsOff = new Set(['dice']);
    render(<AdminSettings onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('tab', { name: /widgets/i }));
    expect(
      screen.getByRole('switch', { name: /dice for your teachers/i })
    ).toHaveAttribute('aria-checked', 'false');
  });

  it('keeps the Organization-only view while the preview is off, and for building admins', () => {
    auth.flagOn = false;
    const { unmount } = render(<AdminSettings onClose={vi.fn()} />);
    expect(tabNames()).toEqual(['Organization']);
    unmount();
    auth.flagOn = true;
    auth.roleId = 'building_admin';
    render(<AdminSettings onClose={vi.fn()} />);
    expect(tabNames()).toEqual(['Organization']);
  });

  it('ZERO CHANGE: an Orono admin never sees the District tabs', () => {
    Object.assign(auth, { isAdmin: true, orgId: 'orono' });
    render(<AdminSettings onClose={vi.fn()} />);
    expect(screen.queryByTestId('district-row-clock')).not.toBeInTheDocument();
    expect(tabNames().filter((n) => n === 'Widgets')).toHaveLength(1);
    expect(tabNames().filter((n) => n === 'Features')).toHaveLength(1);
    expect(tabNames().length).toBeGreaterThan(3);
  });
});

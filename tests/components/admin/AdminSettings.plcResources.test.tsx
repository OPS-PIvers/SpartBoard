import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

import { PlcResourcesManager } from '@/components/admin/PlcResourcesManager/PlcResourcesManager';

describe('PlcResourcesManager — module shape', () => {
  it('is a function component', () => {
    expect(typeof PlcResourcesManager).toBe('function');
  });
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));

const auth = vi.hoisted(() => ({
  isAdmin: true,
  roleId: 'super_admin',
  orgId: 'orono',
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    isAdmin: auth.isAdmin,
    user: { uid: 'admin-1', email: 'admin@s.edu' },
    roleId: auth.roleId,
    orgId: auth.orgId,
    canAccessFeature: () => false,
  }),
}));

vi.mock('@/components/admin/FeaturePermissionsManager', () => ({
  FeaturePermissionsManager: () => <div data-testid="feature-perms" />,
}));
vi.mock('@/components/admin/BackgroundManager', () => ({
  BackgroundManager: () => <div data-testid="bg-manager" />,
}));
vi.mock('@/components/admin/GlobalPermissionsManager', () => ({
  GlobalPermissionsManager: () => <div data-testid="global-perms" />,
}));
vi.mock('@/components/admin/Announcements', () => ({
  AnnouncementsManager: () => <div data-testid="announcements" />,
}));
vi.mock('@/components/admin/Organization/OrganizationPanel', () => ({
  OrganizationPanel: () => <div data-testid="org-panel" />,
}));
vi.mock('@/components/admin/Analytics/AnalyticsManager', () => ({
  AnalyticsManager: () => <div data-testid="analytics" />,
}));
vi.mock('@/components/admin/DashboardTemplatesManager', () => ({
  DashboardTemplatesManager: () => <div data-testid="templates" />,
}));
vi.mock('@/components/admin/LinkShortenerManager', () => ({
  LinkShortenerManager: () => <div data-testid="links" />,
}));
vi.mock('@/components/admin/PresetSubEmailsManager', () => ({
  PresetSubEmailsManager: () => <div data-testid="sub-presets" />,
}));
vi.mock('@/components/admin/PlcResourcesManager/PlcResourcesManager', () => ({
  PlcResourcesManager: () => <div data-testid="plc-resources-manager" />,
}));
vi.mock('@/components/admin/HelpCenter/HelpCenterManager', () => ({
  HelpCenterManager: () => <div data-testid="help-center-manager" />,
}));

import { AdminSettings } from '@/components/admin/AdminSettings';

describe('AdminSettings focus', () => {
  it('takes focus when it opens and gives it back', () => {
    const page = (open: boolean) => (
      <>
        <button type="button">Opener</button>
        {open && <AdminSettings onClose={vi.fn()} />}
      </>
    );
    const { rerender } = render(page(false));
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();
    rerender(page(true));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(dialog).not.toHaveFocus();
    rerender(page(false));
    expect(opener).toHaveFocus();
  });
});

describe('AdminSettings — PLC Resources tab wiring', () => {
  it('renders a "PLC Resources" tab in the vertical rail', () => {
    render(<AdminSettings onClose={vi.fn()} />);
    expect(
      screen.getByRole('tab', { name: /plc resources/i })
    ).toBeInTheDocument();
  });

  it('renders PlcResourcesManager when the PLC Resources tab is clicked', () => {
    render(<AdminSettings onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('tab', { name: /plc resources/i }));
    expect(screen.getByTestId('plc-resources-manager')).toBeInTheDocument();
  });

  it('hides the tab from an admin who is not a super admin', () => {
    auth.roleId = 'domain_admin';
    window.localStorage.setItem('spart.adminSettings.lastTab', 'plc-resources');
    try {
      render(<AdminSettings onClose={vi.fn()} />);
      expect(
        screen.queryByRole('tab', { name: /plc resources/i })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('plc-resources-manager')
      ).not.toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /widgets/i })).toHaveAttribute(
        'aria-selected',
        'true'
      );
    } finally {
      auth.roleId = 'super_admin';
      window.localStorage.removeItem('spart.adminSettings.lastTab');
    }
  });

  it('shows an admin of another org only the Organization tab', () => {
    Object.assign(auth, {
      isAdmin: false,
      roleId: 'domain_admin',
      orgId: 'other-org',
    });
    try {
      render(<AdminSettings onClose={vi.fn()} />);
      expect(
        screen.getAllByRole('tab', { name: /organization/i })[0]
      ).toHaveAttribute('aria-selected', 'true');
      expect(
        screen.queryByRole('tab', { name: /widgets/i })
      ).not.toBeInTheDocument();
      expect(screen.getByTestId('org-panel')).toBeInTheDocument();
    } finally {
      Object.assign(auth, {
        isAdmin: true,
        roleId: 'super_admin',
        orgId: 'orono',
      });
    }
  });

  it('renders nothing for a teacher', () => {
    Object.assign(auth, {
      isAdmin: false,
      roleId: 'teacher',
      orgId: 'other-org',
    });
    try {
      const { container } = render(<AdminSettings onClose={vi.fn()} />);
      expect(container).toBeEmptyDOMElement();
    } finally {
      Object.assign(auth, {
        isAdmin: true,
        roleId: 'super_admin',
        orgId: 'orono',
      });
    }
  });
});

describe('AdminSettings — tab requests (Help Center round trip)', () => {
  it('opens on the requested tab and remembers it for a reload', () => {
    window.localStorage.setItem('spart.adminSettings.lastTab', 'widgets');
    try {
      render(
        <AdminSettings onClose={vi.fn()} tabRequest={{ tab: 'help-center' }} />
      );
      expect(screen.getByTestId('help-center-manager')).toBeInTheDocument();
      expect(window.localStorage.getItem('spart.adminSettings.lastTab')).toBe(
        'help-center'
      );
    } finally {
      window.localStorage.removeItem('spart.adminSettings.lastTab');
    }
  });

  it('switches an open Admin Settings to a new request', () => {
    const { rerender } = render(<AdminSettings onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('tab', { name: /plc resources/i }));
    expect(screen.getByTestId('plc-resources-manager')).toBeInTheDocument();
    rerender(
      <AdminSettings onClose={vi.fn()} tabRequest={{ tab: 'help-center' }} />
    );
    expect(screen.getByTestId('help-center-manager')).toBeInTheDocument();
    window.localStorage.removeItem('spart.adminSettings.lastTab');
  });
});

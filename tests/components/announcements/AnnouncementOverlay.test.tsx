import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AnnouncementOverlay } from '@/components/announcements/AnnouncementOverlay';
import { Announcement } from '@/types';
import { where } from 'firebase/firestore';

let firestoreCallback:
  ((snap: { forEach: (fn: (d: unknown) => void) => void }) => void) | null =
  null;

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  query: vi.fn((_col: unknown, ..._constraints: unknown[]) => _col),
  where: vi.fn(),
  onSnapshot: vi.fn((_ref: unknown, cb: typeof firestoreCallback) => {
    firestoreCallback = cb;
    return vi.fn();
  }),
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  isAuthBypass: false,
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: vi.fn(),
}));

vi.mock('@/components/widgets/WidgetRegistry', () => ({
  WIDGET_COMPONENTS: {},
}));

import { useAuth } from '@/context/useAuth';

const MOCK_USER = { uid: 'user-1', email: 'test@example.com' };

function mockAuth(
  selectedBuildings: string[] = [],
  opts: {
    userTier?: 'internal' | 'org' | 'free';
    orgId?: string | null;
    roleResolved?: boolean;
  } = {}
) {
  vi.mocked(useAuth).mockReturnValue({
    user: MOCK_USER,
    selectedBuildings,
    isAdmin: false,
    loading: false,
    userTier: opts.userTier ?? 'internal',
    orgId: opts.orgId ?? null,
    roleResolved: opts.roleResolved ?? true,
  } as ReturnType<typeof useAuth>);
}

const BASE_ANNOUNCEMENT: Announcement = {
  id: 'ann-1',
  name: 'Test Announcement',
  widgetType: 'clock',
  widgetConfig: {},
  widgetSize: { w: 300, h: 200 },
  maximized: false,
  activationType: 'manual',
  isActive: true,
  activatedAt: 1000000,
  dismissalType: 'admin',
  targetBuildings: [],
  targetUsers: [],
  createdAt: 900000,
  updatedAt: 900000,
  createdBy: 'admin@example.com',
};

function emitAnnouncements(announcements: Announcement[]) {
  act(() => {
    firestoreCallback?.({
      forEach: (fn) =>
        announcements.forEach((a) => fn({ id: a.id, data: () => ({ ...a }) })),
    });
  });
}

const DISMISSALS_KEY = 'spart_announcement_dismissals';

function clearDismissals() {
  localStorage.removeItem(DISMISSALS_KEY);
}

function storeDismissal(id: string, activatedAt: number | null) {
  const key = `${id}_${activatedAt}`;
  const record: Record<string, number> = {};
  record[key] = Date.now();
  localStorage.setItem(DISMISSALS_KEY, JSON.stringify(record));
}

describe('AnnouncementOverlay', () => {
  beforeEach(() => {
    clearDismissals();
    firestoreCallback = null;
    mockAuth();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders nothing when there are no announcements', () => {
    const { container } = render(<AnnouncementOverlay />);
    emitAnnouncements([]);
    expect(container.firstChild).toBeNull();
  });

  it('renders an active manual announcement', () => {
    render(<AnnouncementOverlay />);
    emitAnnouncements([BASE_ANNOUNCEMENT]);
    expect(screen.getByText('Test Announcement')).toBeInTheDocument();
  });

  it('shows a text message on a light background', () => {
    render(<AnnouncementOverlay />);
    emitAnnouncements([{ ...BASE_ANNOUNCEMENT, widgetType: 'text' }]);
    expect(screen.getByTestId('announcement-content')).toHaveClass('bg-white');
  });

  it('holds a next-open message until the page is opened again', () => {
    render(<AnnouncementOverlay />);
    emitAnnouncements([
      {
        ...BASE_ANNOUNCEMENT,
        showOnNextOpen: true,
        activatedAt: Date.now() + 60_000,
      },
    ]);
    expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
    emitAnnouncements([{ ...BASE_ANNOUNCEMENT, showOnNextOpen: true }]);
    expect(screen.getByText('Test Announcement')).toBeInTheDocument();
  });

  it('renders nothing when isActive is false (manual activation)', () => {
    render(<AnnouncementOverlay />);
    emitAnnouncements([{ ...BASE_ANNOUNCEMENT, isActive: false }]);
    expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
  });

  it('hides an announcement that has already been dismissed in this epoch', () => {
    storeDismissal(BASE_ANNOUNCEMENT.id, BASE_ANNOUNCEMENT.activatedAt);
    render(<AnnouncementOverlay />);
    emitAnnouncements([BASE_ANNOUNCEMENT]);
    expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
  });

  it('shows an announcement again when activatedAt changes (new push epoch)', () => {
    storeDismissal(BASE_ANNOUNCEMENT.id, BASE_ANNOUNCEMENT.activatedAt);
    render(<AnnouncementOverlay />);
    emitAnnouncements([{ ...BASE_ANNOUNCEMENT, activatedAt: 2000000 }]);
    expect(screen.getByText('Test Announcement')).toBeInTheDocument();
  });

  it('hides announcement after user clicks Dismiss', async () => {
    const user = userEvent.setup();
    render(<AnnouncementOverlay />);
    emitAnnouncements([{ ...BASE_ANNOUNCEMENT, dismissalType: 'user' }]);
    const btn = screen.getByRole('button', { name: /Dismiss announcement/i });
    await user.click(btn);
    expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
  });

  it('persists dismissal to localStorage after clicking Dismiss', async () => {
    const user = userEvent.setup();
    render(<AnnouncementOverlay />);
    emitAnnouncements([{ ...BASE_ANNOUNCEMENT, dismissalType: 'user' }]);
    await user.click(
      screen.getByRole('button', { name: /Dismiss announcement/i })
    );
    const stored = JSON.parse(
      localStorage.getItem(DISMISSALS_KEY) ?? '{}'
    ) as Record<string, number>;
    const expectedKey = `${BASE_ANNOUNCEMENT.id}_${BASE_ANNOUNCEMENT.activatedAt}`;
    expect(stored[expectedKey]).toBeDefined();
  });

  describe('scheduled activation', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('hides a scheduled announcement whose activation time has not yet passed', () => {
      vi.setSystemTime(new Date('2024-01-01T08:00:00'));
      render(<AnnouncementOverlay />);
      emitAnnouncements([
        {
          ...BASE_ANNOUNCEMENT,
          activationType: 'scheduled',
          scheduledActivationTime: '09:00',
          isActive: true,
        },
      ]);
      expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
    });

    it('shows a scheduled announcement whose activation time has passed', () => {
      vi.setSystemTime(new Date('2024-01-01T10:00:00'));
      render(<AnnouncementOverlay />);
      emitAnnouncements([
        {
          ...BASE_ANNOUNCEMENT,
          activationType: 'scheduled',
          scheduledActivationTime: '09:00',
          isActive: true,
        },
      ]);
      expect(screen.getByText('Test Announcement')).toBeInTheDocument();
    });
  });

  describe('date window (auto-deactivate)', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('hides a scheduled announcement before its start date+time', () => {
      vi.setSystemTime(new Date(2026, 4, 5, 7, 30));
      render(<AnnouncementOverlay />);
      emitAnnouncements([
        {
          ...BASE_ANNOUNCEMENT,
          activationType: 'scheduled',
          scheduledActivationDate: '2026-05-05',
          scheduledActivationTime: '08:00',
          isActive: true,
        },
      ]);
      expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
    });

    it('shows a scheduled announcement during its window', () => {
      vi.setSystemTime(new Date(2026, 4, 5, 9, 0));
      render(<AnnouncementOverlay />);
      emitAnnouncements([
        {
          ...BASE_ANNOUNCEMENT,
          activationType: 'scheduled',
          scheduledActivationDate: '2026-05-05',
          scheduledActivationTime: '08:00',
          scheduledEndDate: '2026-05-05',
          scheduledEndTime: '17:00',
          isActive: true,
        },
      ]);
      expect(screen.getByText('Test Announcement')).toBeInTheDocument();
    });

    it('hides a scheduled announcement after its end date+time', () => {
      vi.setSystemTime(new Date(2026, 4, 5, 18, 0));
      render(<AnnouncementOverlay />);
      emitAnnouncements([
        {
          ...BASE_ANNOUNCEMENT,
          activationType: 'scheduled',
          scheduledActivationDate: '2026-05-05',
          scheduledActivationTime: '08:00',
          scheduledEndDate: '2026-05-05',
          scheduledEndTime: '17:00',
          isActive: true,
        },
      ]);
      expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
    });

    it('shows a manual announcement with end window before the end moment', () => {
      vi.setSystemTime(new Date(2026, 4, 5, 14, 0));
      render(<AnnouncementOverlay />);
      emitAnnouncements([
        {
          ...BASE_ANNOUNCEMENT,
          activationType: 'manual',
          scheduledEndDate: '2026-05-05',
          scheduledEndTime: '17:00',
          isActive: true,
        },
      ]);
      expect(screen.getByText('Test Announcement')).toBeInTheDocument();
    });

    it('hides a manual announcement after its end window', () => {
      vi.setSystemTime(new Date(2026, 4, 5, 18, 0));
      render(<AnnouncementOverlay />);
      emitAnnouncements([
        {
          ...BASE_ANNOUNCEMENT,
          activationType: 'manual',
          scheduledEndDate: '2026-05-05',
          scheduledEndTime: '17:00',
          isActive: true,
        },
      ]);
      expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
    });

    it('shows a multi-day windowed announcement after midnight crossing', () => {
      vi.setSystemTime(new Date(2026, 4, 6, 2, 0));
      render(<AnnouncementOverlay />);
      emitAnnouncements([
        {
          ...BASE_ANNOUNCEMENT,
          activationType: 'scheduled',
          scheduledActivationDate: '2026-05-05',
          scheduledActivationTime: '14:00',
          scheduledEndDate: '2026-05-06',
          scheduledEndTime: '08:00',
          isActive: true,
        },
      ]);
      expect(screen.getByText('Test Announcement')).toBeInTheDocument();
    });

    it('hides a multi-day windowed announcement after the next morning end', () => {
      vi.setSystemTime(new Date(2026, 4, 6, 9, 0));
      render(<AnnouncementOverlay />);
      emitAnnouncements([
        {
          ...BASE_ANNOUNCEMENT,
          activationType: 'scheduled',
          scheduledActivationDate: '2026-05-05',
          scheduledActivationTime: '14:00',
          scheduledEndDate: '2026-05-06',
          scheduledEndTime: '08:00',
          isActive: true,
        },
      ]);
      expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
    });

    it('falls back to time-only comparison for legacy announcements without a start date', () => {
      vi.setSystemTime(new Date(2026, 4, 5, 10, 0));
      render(<AnnouncementOverlay />);
      emitAnnouncements([
        {
          ...BASE_ANNOUNCEMENT,
          activationType: 'scheduled',
          scheduledActivationTime: '09:00',
          isActive: true,
        },
      ]);
      expect(screen.getByText('Test Announcement')).toBeInTheDocument();
    });
  });

  it('shows an announcement with no building targeting to any user', () => {
    mockAuth(['BuildingA']);
    render(<AnnouncementOverlay />);
    emitAnnouncements([{ ...BASE_ANNOUNCEMENT, targetBuildings: [] }]);
    expect(screen.getByText('Test Announcement')).toBeInTheDocument();
  });

  it('shows a targeted announcement to a user in the target building', () => {
    mockAuth(['BuildingA']);
    render(<AnnouncementOverlay />);
    emitAnnouncements([
      { ...BASE_ANNOUNCEMENT, targetBuildings: ['BuildingA'] },
    ]);
    expect(screen.getByText('Test Announcement')).toBeInTheDocument();
  });

  it('hides a targeted announcement from a user in a different building', () => {
    mockAuth(['BuildingB']);
    render(<AnnouncementOverlay />);
    emitAnnouncements([
      { ...BASE_ANNOUNCEMENT, targetBuildings: ['BuildingA'] },
    ]);
    expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
  });

  it('shows only untargeted announcements to a user with no building set', () => {
    mockAuth([]);
    render(<AnnouncementOverlay />);
    const targeted: Announcement = {
      ...BASE_ANNOUNCEMENT,
      id: 'ann-targeted',
      targetBuildings: ['BuildingA'],
    };
    const untargeted: Announcement = {
      ...BASE_ANNOUNCEMENT,
      id: 'ann-untargeted',
      name: 'Untargeted',
      targetBuildings: [],
    };
    emitAnnouncements([targeted, untargeted]);
    expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
    expect(screen.getByText('Untargeted')).toBeInTheDocument();
  });

  it('shows an announcement targeted to the current user email', () => {
    mockAuth([]);
    render(<AnnouncementOverlay />);
    emitAnnouncements([
      { ...BASE_ANNOUNCEMENT, targetUsers: ['test@example.com'] },
    ]);
    expect(screen.getByText('Test Announcement')).toBeInTheDocument();
  });

  it('hides an announcement targeted to a different email', () => {
    mockAuth([]);
    render(<AnnouncementOverlay />);
    emitAnnouncements([
      { ...BASE_ANNOUNCEMENT, targetUsers: ['other@example.com'] },
    ]);
    expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
  });

  it('email targeting is case-insensitive', () => {
    mockAuth([]);
    render(<AnnouncementOverlay />);
    emitAnnouncements([
      { ...BASE_ANNOUNCEMENT, targetUsers: ['TEST@EXAMPLE.COM'] },
    ]);
    expect(screen.getByText('Test Announcement')).toBeInTheDocument();
  });

  it('shows announcement when user matches email but not building (OR logic)', () => {
    mockAuth(['BuildingB']);
    render(<AnnouncementOverlay />);
    emitAnnouncements([
      {
        ...BASE_ANNOUNCEMENT,
        targetBuildings: ['BuildingA'], // user not in BuildingA
        targetUsers: ['test@example.com'], // but user email matches
      },
    ]);
    expect(screen.getByText('Test Announcement')).toBeInTheDocument();
  });

  it('shows announcement when user matches building but not email (OR logic)', () => {
    mockAuth(['BuildingA']);
    render(<AnnouncementOverlay />);
    emitAnnouncements([
      {
        ...BASE_ANNOUNCEMENT,
        targetBuildings: ['BuildingA'],
        targetUsers: ['other@example.com'],
      },
    ]);
    expect(screen.getByText('Test Announcement')).toBeInTheDocument();
  });

  it('hides announcement when user matches neither building nor email', () => {
    mockAuth(['BuildingB']);
    render(<AnnouncementOverlay />);
    emitAnnouncements([
      {
        ...BASE_ANNOUNCEMENT,
        targetBuildings: ['BuildingA'],
        targetUsers: ['other@example.com'],
      },
    ]);
    expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
  });

  it('renders windowed announcement as a dialog', () => {
    render(<AnnouncementOverlay />);
    emitAnnouncements([BASE_ANNOUNCEMENT]);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
  });

  it('renders maximized announcement with aria-modal', () => {
    render(<AnnouncementOverlay />);
    emitAnnouncements([{ ...BASE_ANNOUNCEMENT, maximized: true }]);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  it('dismiss button has a descriptive aria-label', () => {
    render(<AnnouncementOverlay />);
    emitAnnouncements([{ ...BASE_ANNOUNCEMENT, dismissalType: 'user' }]);
    expect(
      screen.getByRole('button', {
        name: /Dismiss announcement: Test Announcement/i,
      })
    ).toBeInTheDocument();
  });

  it('shows countdown chip for duration dismissal', () => {
    render(<AnnouncementOverlay />);
    emitAnnouncements([
      {
        ...BASE_ANNOUNCEMENT,
        dismissalType: 'duration',
        dismissalDurationSeconds: 30,
      },
    ]);
    expect(screen.getByLabelText(/Closes in 30 seconds/i)).toBeInTheDocument();
  });

  it('shows "Admin only" badge for admin dismissal type', () => {
    render(<AnnouncementOverlay />);
    emitAnnouncements([{ ...BASE_ANNOUNCEMENT, dismissalType: 'admin' }]);
    expect(screen.getByText(/Admin only/i)).toBeInTheDocument();
  });

  describe('org isolation', () => {
    it('never subscribes to the announcements collection for free-tier users', () => {
      mockAuth([], { userTier: 'free', orgId: null });
      const { container } = render(<AnnouncementOverlay />);
      expect(firestoreCallback).toBeNull();
      expect(container.firstChild).toBeNull();
    });

    it('subscribes for org/internal users (Orono path unchanged)', () => {
      mockAuth([], { userTier: 'internal', orgId: 'orono' });
      render(<AnnouncementOverlay />);
      emitAnnouncements([BASE_ANNOUNCEMENT]);
      expect(screen.getByText('Test Announcement')).toBeInTheDocument();
    });

    it('shows a legacy (no orgId) announcement to an org user — Orono zero-change', () => {
      mockAuth([], { userTier: 'internal', orgId: 'orono' });
      render(<AnnouncementOverlay />);
      emitAnnouncements([BASE_ANNOUNCEMENT]);
      expect(screen.getByText('Test Announcement')).toBeInTheDocument();
    });

    it('shows an announcement whose orgId matches the user org', () => {
      mockAuth([], { userTier: 'internal', orgId: 'orono' });
      render(<AnnouncementOverlay />);
      emitAnnouncements([{ ...BASE_ANNOUNCEMENT, orgId: 'orono' }]);
      expect(screen.getByText('Test Announcement')).toBeInTheDocument();
    });

    it('does NOT hide an org-stamped announcement while orgId is still resolving (Orono no-flicker)', () => {
      mockAuth([], { userTier: 'internal', orgId: null });
      render(<AnnouncementOverlay />);
      emitAnnouncements([{ ...BASE_ANNOUNCEMENT, orgId: 'orono' }]);
      expect(screen.getByText('Test Announcement')).toBeInTheDocument();
    });

    it('hides an announcement whose orgId belongs to a different org', () => {
      mockAuth([], { userTier: 'org', orgId: 'orono' });
      render(<AnnouncementOverlay />);
      emitAnnouncements([{ ...BASE_ANNOUNCEMENT, orgId: 'other-district' }]);
      expect(screen.queryByText('Test Announcement')).not.toBeInTheDocument();
    });

    it('shows legacy docs but hides foreign-org docs in the same snapshot', () => {
      mockAuth([], { userTier: 'internal', orgId: 'orono' });
      render(<AnnouncementOverlay />);
      const legacy: Announcement = {
        ...BASE_ANNOUNCEMENT,
        id: 'ann-legacy',
        name: 'Legacy Broadcast',
      };
      const foreign: Announcement = {
        ...BASE_ANNOUNCEMENT,
        id: 'ann-foreign',
        name: 'Foreign Org',
        orgId: 'other-district',
      };
      emitAnnouncements([legacy, foreign]);
      expect(screen.getByText('Legacy Broadcast')).toBeInTheDocument();
      expect(screen.queryByText('Foreign Org')).not.toBeInTheDocument();
    });
  });

  describe('server-side org query scoping', () => {
    beforeEach(() => {
      vi.mocked(where).mockClear();
    });

    it('PATH A: builds where("orgId","==",orgId) when orgId is set', () => {
      mockAuth([], { userTier: 'internal', orgId: 'orono' });
      render(<AnnouncementOverlay />);
      expect(vi.mocked(where)).toHaveBeenCalledWith('orgId', '==', 'orono');
    });

    it('PATH A: does NOT use where("isActive",...) as a server constraint when orgId is set', () => {
      mockAuth([], { userTier: 'internal', orgId: 'orono' });
      render(<AnnouncementOverlay />);
      const isActiveCalls = vi
        .mocked(where)
        .mock.calls.filter((args) => args[0] === 'isActive');
      expect(isActiveCalls).toHaveLength(0);
    });

    it('PATH A: filters out inactive docs client-side when orgId is set', () => {
      mockAuth([], { userTier: 'internal', orgId: 'orono' });
      render(<AnnouncementOverlay />);
      emitAnnouncements([
        { ...BASE_ANNOUNCEMENT, orgId: 'orono', isActive: true },
        {
          ...BASE_ANNOUNCEMENT,
          id: 'ann-inactive',
          name: 'Inactive',
          orgId: 'orono',
          isActive: false,
        },
      ]);
      expect(screen.getByText('Test Announcement')).toBeInTheDocument();
      expect(screen.queryByText('Inactive')).not.toBeInTheDocument();
    });

    it('PATH B: builds where("orgId","==",null) when orgId is null', () => {
      mockAuth([], { userTier: 'internal', orgId: null });
      render(<AnnouncementOverlay />);
      expect(vi.mocked(where)).toHaveBeenCalledWith('orgId', '==', null);
    });

    it('PATH B: does NOT use where("isActive",...) as a server constraint when orgId is null', () => {
      mockAuth([], { userTier: 'internal', orgId: null });
      render(<AnnouncementOverlay />);
      const isActiveCalls = vi
        .mocked(where)
        .mock.calls.filter((args) => args[0] === 'isActive');
      expect(isActiveCalls).toHaveLength(0);
    });

    it('does not subscribe while membership resolution is still pending (roleResolved=false)', () => {
      mockAuth([], { userTier: 'internal', orgId: null, roleResolved: false });
      render(<AnnouncementOverlay />);
      expect(firestoreCallback).toBeNull();
      expect(vi.mocked(where)).not.toHaveBeenCalled();
    });

    it('re-subscribes with org-scoped query when orgId resolves from null to a string', () => {
      const { rerender } = render(<AnnouncementOverlay />);

      mockAuth([], { userTier: 'internal', orgId: null });
      rerender(<AnnouncementOverlay />);
      expect(vi.mocked(where)).toHaveBeenCalledWith('orgId', '==', null);
      expect(vi.mocked(where)).not.toHaveBeenCalledWith('orgId', '==', 'orono');

      vi.mocked(where).mockClear();

      mockAuth([], { userTier: 'internal', orgId: 'orono' });
      rerender(<AnnouncementOverlay />);
      expect(vi.mocked(where)).toHaveBeenCalledWith('orgId', '==', 'orono');
    });

    it("PATH A: an org user cannot see another org's announcement (cross-org isolation)", () => {
      mockAuth([], { userTier: 'org', orgId: 'orono' });
      render(<AnnouncementOverlay />);
      emitAnnouncements([
        { ...BASE_ANNOUNCEMENT, orgId: 'orono' },
        {
          ...BASE_ANNOUNCEMENT,
          id: 'ann-other',
          name: 'Other Org Announcement',
          orgId: 'rival-district',
        },
      ]);
      expect(screen.getByText('Test Announcement')).toBeInTheDocument();
      expect(
        screen.queryByText('Other Org Announcement')
      ).not.toBeInTheDocument();
    });
  });
});

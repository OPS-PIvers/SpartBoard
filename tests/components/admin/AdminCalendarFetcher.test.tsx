import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import type { CalendarGlobalConfig, FeaturePermission } from '@/types';

const ensureGoogleScopeMock = vi.fn(() => Promise.resolve('tok-initial'));

const authValue: {
  user: { email: string };
  isAdmin: boolean;
  featurePermissions: FeaturePermission[];
  ensureGoogleScope: (scope: string) => Promise<string | null>;
} = {
  user: { email: 'admin@orono.k12.mn.us' },
  isAdmin: true,
  featurePermissions: [],
  ensureGoogleScope: ensureGoogleScopeMock,
};

vi.mock('@/context/useAuth', () => ({
  useAuth: () => authValue,
}));

const STABLE_BUILDINGS = [{ id: 'b1', name: 'Building One' }];
let currentBuildings: { id: string; name: string }[] = STABLE_BUILDINGS;
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => currentBuildings,
}));

vi.mock('@/config/firebase', () => ({ db: {} }));

const setDocMock = vi.fn<(...args: unknown[]) => Promise<void>>(() =>
  Promise.resolve()
);
const DELETE_SENTINEL = { __delete: true };
const liveDocMock = vi.fn<() => unknown>();
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({})),
  deleteField: () => DELETE_SENTINEL,
  runTransaction: (_db: unknown, fn: (tx: unknown) => Promise<void>) =>
    fn({
      get: () => Promise.resolve({ data: () => liveDocMock() }),
      set: (...args: unknown[]) => setDocMock(...args),
    }),
}));

const getEventsMock = vi.fn<(...args: unknown[]) => Promise<unknown[]>>(() =>
  Promise.resolve([])
);
vi.mock('@/utils/googleCalendarService', async () => ({
  isSyncableCalendarId: (
    await vi.importActual<typeof import('@/utils/googleCalendarService')>(
      '@/utils/googleCalendarService'
    )
  ).isSyncableCalendarId,
  GoogleCalendarService: class {
    getEvents = (...args: unknown[]) => getEventsMock(...args);
  },
}));

import { AdminCalendarFetcher } from '@/components/admin/AdminCalendarFetcher';

const calendarConfig: CalendarGlobalConfig = {
  blockedDates: [],
  updateFrequencyHours: 4,
  buildingDefaults: {
    b1: { buildingId: 'b1', events: [], googleCalendarIds: [] },
  },
};

const calendarPermission: FeaturePermission = {
  widgetType: 'calendar',
  accessLevel: 'public',
  betaUsers: [],
  enabled: true,
  config: calendarConfig as unknown as FeaturePermission['config'],
};

beforeEach(() => {
  vi.useFakeTimers();
  ensureGoogleScopeMock.mockClear();
  ensureGoogleScopeMock.mockImplementation(() =>
    Promise.resolve('tok-initial')
  );
  authValue.isAdmin = true;
  authValue.featurePermissions = [calendarPermission];
  authValue.ensureGoogleScope = ensureGoogleScopeMock;
  currentBuildings = STABLE_BUILDINGS;
  setDocMock.mockClear();
  liveDocMock.mockReset();
  liveDocMock.mockImplementation(() => ({
    config: authValue.featurePermissions.find(
      (p) => p.widgetType === 'calendar'
    )?.config,
  }));
  getEventsMock.mockClear();
  getEventsMock.mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AdminCalendarFetcher — stable hourly interval', () => {
  it('does NOT tear down the interval when ensureGoogleScope identity changes (token value stable)', async () => {
    const clearIntervalSpy = vi.spyOn(global, 'clearInterval');

    const { rerender } = render(<AdminCalendarFetcher />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const clearsAfterMount = clearIntervalSpy.mock.calls.length;

    const refreshedSameToken = vi.fn(() => Promise.resolve('tok-initial'));
    authValue.ensureGoogleScope = refreshedSameToken;
    rerender(<AdminCalendarFetcher />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(clearIntervalSpy.mock.calls.length).toBe(clearsAfterMount);

    clearIntervalSpy.mockRestore();
  });

  it('uses the freshest ensureGoogleScope (via ref) when the interval fires', async () => {
    const { rerender } = render(<AdminCalendarFetcher />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const refreshed = vi.fn(() => Promise.resolve('tok-initial'));
    authValue.ensureGoogleScope = refreshed;
    rerender(<AdminCalendarFetcher />);
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      vi.advanceTimersByTime(60 * 60 * 1000);
      await Promise.resolve();
    });

    expect(refreshed).toHaveBeenCalledWith('calendar.readonly');
  });
});

describe('AdminCalendarFetcher — legacy building id canonicalization', () => {
  it('reads and writes buildingDefaults under the canonical building id, not a legacy raw id', async () => {
    currentBuildings = [
      { id: 'schumann-elementary', name: 'Schumann Elementary' },
    ];

    const legacyConfig: CalendarGlobalConfig = {
      blockedDates: [],
      updateFrequencyHours: 4,
      buildingDefaults: {
        schumann: {
          buildingId: 'schumann',
          events: [],
          googleCalendarIds: ['cal-1@group.calendar.google.com'],
        },
      },
    };
    authValue.featurePermissions = [
      {
        ...calendarPermission,
        config: legacyConfig as unknown as FeaturePermission['config'],
      },
    ];

    render(<AdminCalendarFetcher />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(getEventsMock).toHaveBeenCalledWith(
      'cal-1@group.calendar.google.com',
      expect.any(String),
      expect.any(String)
    );
    expect(setDocMock).toHaveBeenCalled();
    const [, payload] = setDocMock.mock.calls[0] as [
      unknown,
      { config: CalendarGlobalConfig },
    ];
    expect(payload.config.buildingDefaults?.schumann?.cachedEvents).toEqual([]);
    expect(
      payload.config.buildingDefaults?.['schumann-elementary']
    ).toBeUndefined();
  });
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });

describe('AdminCalendarFetcher — transactional write', () => {
  const entry = (extra: Record<string, unknown> = {}) => ({
    buildingId: 'b1',
    events: [],
    googleCalendarIds: ['cal-1@group.calendar.google.com'],
    ...extra,
  });
  const stale = {
    blockedDates: [],
    updateFrequencyHours: 4,
    buildingDefaults: { b1: entry() },
  };

  it('writes the full live entry under the canonical key so the widget and modal both read it', async () => {
    authValue.featurePermissions = [
      {
        ...calendarPermission,
        config: stale,
      },
    ];
    render(<AdminCalendarFetcher />);
    await settle();
    const [, payload, opts] = setDocMock.mock.calls[0] as [
      unknown,
      { config: { buildingDefaults: Record<string, Record<string, unknown>> } },
      unknown,
    ];
    expect(opts).toEqual({ merge: true });
    expect(Object.keys(payload.config)).toEqual(['buildingDefaults']);
    expect(Object.keys(payload.config.buildingDefaults)).toEqual(['b1']);
    expect(payload.config.buildingDefaults.b1).toMatchObject({
      buildingId: 'b1',
      events: [],
      googleCalendarIds: ['cal-1@group.calendar.google.com'],
      cachedEvents: [],
    });
  });

  it('takes building fields from the live doc, not the pre-await snapshot', async () => {
    authValue.featurePermissions = [
      {
        ...calendarPermission,
        config: stale,
      },
    ];
    liveDocMock.mockImplementation(() => ({
      config: {
        ...stale,
        buildingDefaults: {
          b1: entry({
            googleCalendarIds: [
              'cal-1@group.calendar.google.com',
              'cal-2@group.calendar.google.com',
            ],
          }),
        },
      },
    }));
    render(<AdminCalendarFetcher />);
    await settle();
    const [, payload] = setDocMock.mock.calls[0] as [
      unknown,
      { config: { buildingDefaults: Record<string, Record<string, unknown>> } },
    ];
    expect(payload.config.buildingDefaults.b1.googleCalendarIds).toEqual([
      'cal-1@group.calendar.google.com',
      'cal-2@group.calendar.google.com',
    ]);
  });

  it('does not recreate a building entry removed while the sync was running', async () => {
    authValue.featurePermissions = [
      {
        ...calendarPermission,
        config: stale,
      },
    ];
    liveDocMock.mockImplementation(() => ({
      config: { ...stale, buildingDefaults: {} },
    }));
    render(<AdminCalendarFetcher />);
    await settle();
    expect(getEventsMock).toHaveBeenCalled();
    expect(setDocMock).not.toHaveBeenCalled();
  });

  it('writes under the canonical key when the stored entry has a legacy key', async () => {
    currentBuildings = [
      { id: 'schumann-elementary', name: 'Schumann Elementary' },
    ];
    authValue.featurePermissions = [
      {
        ...calendarPermission,
        config: {
          blockedDates: [],
          updateFrequencyHours: 4,
          buildingDefaults: {
            'schumann-elementary': {
              buildingId: 'schumann',
              events: [],
              googleCalendarIds: ['cal-1@group.calendar.google.com'],
            },
          },
        },
      },
    ];
    render(<AdminCalendarFetcher />);
    await settle();
    const [, payload] = setDocMock.mock.calls[0] as [
      unknown,
      { config: { buildingDefaults: Record<string, Record<string, unknown>> } },
    ];
    expect(Object.keys(payload.config.buildingDefaults)).toEqual([
      'schumann',
      'schumann-elementary',
    ]);
    expect(payload.config.buildingDefaults['schumann-elementary']).toBe(
      DELETE_SENTINEL
    );
    expect(payload.config.buildingDefaults.schumann.googleCalendarIds).toEqual([
      'cal-1@group.calendar.google.com',
    ]);
  });

  it('keeps the canonical entry over a stale legacy alias and removes the alias', async () => {
    currentBuildings = [{ id: 'schumann', name: 'Schumann Elementary' }];
    authValue.featurePermissions = [
      {
        ...calendarPermission,
        config: {
          blockedDates: [],
          updateFrequencyHours: 4,
          buildingDefaults: {
            schumann: {
              buildingId: 'schumann',
              events: [],
              googleCalendarIds: ['cal-new@group.calendar.google.com'],
            },
            'schumann-elementary': {
              buildingId: 'schumann',
              events: [],
              googleCalendarIds: ['cal-old'],
            },
          },
        },
      },
    ];
    render(<AdminCalendarFetcher />);
    await settle();
    const [, payload] = setDocMock.mock.calls[0] as [
      unknown,
      { config: { buildingDefaults: Record<string, Record<string, unknown>> } },
    ];
    expect(payload.config.buildingDefaults.schumann.googleCalendarIds).toEqual([
      'cal-new@group.calendar.google.com',
    ]);
    expect(getEventsMock).toHaveBeenCalledWith(
      'cal-new@group.calendar.google.com',
      expect.any(String),
      expect.any(String)
    );
    expect(getEventsMock).not.toHaveBeenCalledWith(
      'cal-old',
      expect.any(String),
      expect.any(String)
    );
    expect(payload.config.buildingDefaults['schumann-elementary']).toBe(
      DELETE_SENTINEL
    );
  });
});

describe('AdminCalendarFetcher personal calendars', () => {
  it('never fetches primary or the syncing admin’s own calendar', async () => {
    const { isSyncableCalendarId } = await vi.importActual<
      typeof import('@/utils/googleCalendarService')
    >('@/utils/googleCalendarService');
    const admin = 'Admin@orono.k12.mn.us';
    expect(isSyncableCalendarId('primary', admin)).toBe(false);
    expect(isSyncableCalendarId('admin@orono.k12.mn.us ', admin)).toBe(false);
    expect(isSyncableCalendarId('omssocial@orono.k12.mn.us', admin)).toBe(true);
    expect(
      isSyncableCalendarId('c_abc123@group.calendar.google.com', admin)
    ).toBe(true);
    expect(
      isSyncableCalendarId('en.usa#holiday@group.v.calendar.google.com', admin)
    ).toBe(true);
    expect(
      isSyncableCalendarId('room1@resource.calendar.google.com', admin)
    ).toBe(true);
  });

  it('clears events an earlier sync read from the admin’s own calendar', async () => {
    const personal = {
      blockedDates: [],
      updateFrequencyHours: 4,
      buildingDefaults: {
        b1: {
          buildingId: 'b1',
          events: [],
          googleCalendarIds: ['admin@orono.k12.mn.us'],
          cachedEvents: [{ title: 'Doctor', date: '2026-12-03' }],
          lastProxySync: Date.now(),
        },
      },
    };
    authValue.featurePermissions = [
      {
        ...calendarPermission,
        config: personal,
      },
    ];
    render(<AdminCalendarFetcher />);
    await settle();
    expect(getEventsMock).not.toHaveBeenCalled();
    const [, payload] = setDocMock.mock.calls[0] as [
      unknown,
      { config: { buildingDefaults: Record<string, Record<string, unknown>> } },
    ];
    expect(payload.config.buildingDefaults.b1.cachedEvents).toEqual([]);
  });
});

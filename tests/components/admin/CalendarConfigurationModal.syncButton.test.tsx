import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';

let resolveProbe: (token: string | null) => void = () => undefined;
const ensureGoogleScopeMock = vi.fn(
  () =>
    new Promise<string | null>((resolve) => {
      resolveProbe = resolve;
    })
);

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ ensureGoogleScope: ensureGoogleScopeMock }),
}));

const mockAddToast = vi.fn();
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: mockAddToast }),
}));

const STABLE_BUILDINGS = [{ id: 'b1', name: 'Building One' }];
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => STABLE_BUILDINGS,
}));

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({})),
  getDoc: vi.fn().mockResolvedValue({ exists: () => false, data: () => ({}) }),
  setDoc: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/utils/googleCalendarService', () => ({
  GoogleCalendarService: class {
    getEvents = vi.fn().mockResolvedValue([]);
  },
}));

import { CalendarConfigurationModal } from '@/components/admin/CalendarConfigurationModal';

function getSyncButton(): HTMLButtonElement {
  return screen
    .getByText(/Sync All Now/i)
    .closest('button') as HTMLButtonElement;
}

beforeEach(() => {
  ensureGoogleScopeMock.mockClear();
  mockAddToast.mockClear();
  resolveProbe = () => undefined;
});

describe('CalendarConfigurationModal — Sync All Now gating', () => {
  it('is disabled while the connection probe is pending (null)', async () => {
    render(<CalendarConfigurationModal isOpen onClose={() => undefined} />);
    await waitFor(() => expect(getSyncButton()).toBeInTheDocument());
    expect(getSyncButton()).toBeDisabled();
  });

  it('stays disabled when the probe resolves to NOT connected (false)', async () => {
    render(<CalendarConfigurationModal isOpen onClose={() => undefined} />);
    await waitFor(() => expect(getSyncButton()).toBeInTheDocument());

    await act(async () => {
      resolveProbe(null);
      await Promise.resolve();
    });

    expect(getSyncButton()).toBeDisabled();
    expect(screen.getByText(/Reconnect Google/i)).toBeInTheDocument();
  });

  it('is enabled once the probe resolves to a real connection (true)', async () => {
    render(<CalendarConfigurationModal isOpen onClose={() => undefined} />);
    await waitFor(() => expect(getSyncButton()).toBeInTheDocument());

    await act(async () => {
      resolveProbe('tok');
      await Promise.resolve();
    });

    await waitFor(() => expect(getSyncButton()).toBeEnabled());
    expect(screen.queryByText(/Reconnect Google/i)).not.toBeInTheDocument();
  });
});

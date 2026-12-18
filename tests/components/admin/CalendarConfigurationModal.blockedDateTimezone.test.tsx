import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  render,
  screen,
  waitFor,
  fireEvent,
  act,
} from '@testing-library/react';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ ensureGoogleScope: vi.fn().mockResolvedValue(null) }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));

const STABLE_BUILDINGS = [{ id: 'b1', name: 'Building One' }];
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => STABLE_BUILDINGS,
}));

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: true }));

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

async function waitForLoaded(): Promise<void> {
  await waitFor(() => expect(screen.getByText('Add Date')).toBeInTheDocument());
}

describe('CalendarConfigurationModal — blocked-date timezone', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('"Add Date" uses the local date, not the UTC date', async () => {
    vi.setSystemTime(new Date('2026-06-14T12:00:00.000Z'));
    vi.spyOn(Date.prototype, 'getFullYear').mockReturnValue(2026);
    vi.spyOn(Date.prototype, 'getMonth').mockReturnValue(5);
    vi.spyOn(Date.prototype, 'getDate').mockReturnValue(15);

    render(<CalendarConfigurationModal isOpen onClose={() => undefined} />);
    await waitForLoaded();

    act(() => {
      fireEvent.click(screen.getByText('Add Date'));
    });

    const dateInput =
      document.querySelector<HTMLInputElement>('input[type="date"]');
    expect(dateInput).toBeTruthy();
    expect(dateInput?.value).toBe('2026-06-15');
  });

  it('"Add Event" default-dates a new building event to the local date', async () => {
    vi.setSystemTime(new Date('2026-06-14T12:00:00.000Z'));
    vi.spyOn(Date.prototype, 'getFullYear').mockReturnValue(2026);
    vi.spyOn(Date.prototype, 'getMonth').mockReturnValue(5);
    vi.spyOn(Date.prototype, 'getDate').mockReturnValue(15);

    render(<CalendarConfigurationModal isOpen onClose={() => undefined} />);
    await waitForLoaded();

    act(() => {
      fireEvent.click(screen.getByText('Add Event'));
    });

    const dateInputs = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[type="date"]')
    );
    expect(dateInputs.some((el) => el.value === '2026-06-15')).toBe(true);
    expect(dateInputs.some((el) => el.value === '2026-06-14')).toBe(false);
  });
});

import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { setDoc } from 'firebase/firestore';
import { CalendarConfigurationModal } from '@/components/admin/CalendarConfigurationModal';

const mocks = vi.hoisted(() => ({
  addToast: vi.fn(),
  ensureGoogleScope: vi.fn().mockResolvedValue('token'),
  buildings: [
    { id: 'b1', name: 'Building One' },
    { id: 'b2', name: 'Building Two' },
  ],
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ ensureGoogleScope: mocks.ensureGoogleScope }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: mocks.addToast }),
}));
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mocks.buildings,
}));
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: vi.fn().mockResolvedValue({
    exists: () => true,
    data: () => ({
      config: {
        blockedDates: [],
        buildingDefaults: {
          b1: { events: [], googleCalendarIds: ['good@group.example'] },
          b2: { events: [], googleCalendarIds: ['bad@group.example'] },
        },
      },
    }),
  }),
  setDoc: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/utils/googleCalendarService', () => ({
  isSyncableCalendarId: () => true,
  GoogleCalendarService: class {
    getEvents = (id: string) =>
      id.startsWith('bad')
        ? Promise.reject(new Error('nope'))
        : Promise.resolve([]);
  },
}));

describe('CalendarConfigurationModal Sync All with a failing school', () => {
  it('saves the others and does not report that all synced', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<CalendarConfigurationModal onClose={() => undefined} />);
    const button = () =>
      screen.getByText(/Sync All Now/i).closest('button') as HTMLButtonElement;
    await waitFor(() => expect(button().disabled).toBe(false));

    fireEvent.click(button());

    await waitFor(() => expect(mocks.addToast).toHaveBeenCalled());
    expect(setDoc).toHaveBeenCalled();
    expect(mocks.addToast.mock.calls).toEqual([
      ['Failed to sync all calendars.', 'error'],
    ]);
  });
});

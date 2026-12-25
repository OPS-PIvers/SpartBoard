import { describe, it, expect, vi, type Mock } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';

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

import { getDoc, setDoc } from 'firebase/firestore';
import { CalendarConfigurationModal } from '@/components/admin/CalendarConfigurationModal';

const getDocMock = getDoc as unknown as Mock;
const setDocMock = setDoc as unknown as Mock;

describe('CalendarConfigurationModal number fields', () => {
  it('lets the sync-frequency field be cleared and retyped', async () => {
    const user = userEvent.setup();
    render(<CalendarConfigurationModal isOpen onClose={() => undefined} />);
    const input = await waitFor(() => {
      const el = document.querySelector<HTMLInputElement>(
        'input[type="number"][max="24"]'
      );
      expect(el).not.toBeNull();
      return el as HTMLInputElement;
    });
    await user.clear(input);
    expect(input).toHaveValue(null);
    await user.type(input, '12');
    expect(input).toHaveValue(12);
  });

  it('lets the days-visible field be cleared and retyped', async () => {
    const user = userEvent.setup();
    render(<CalendarConfigurationModal isOpen onClose={() => undefined} />);
    const input = await waitFor(() => {
      const el = document.querySelector<HTMLInputElement>(
        'input[type="number"][max="30"]'
      );
      expect(el).not.toBeNull();
      return el as HTMLInputElement;
    });
    await user.clear(input);
    expect(input).toHaveValue(null);
    await user.type(input, '14');
    expect(input).toHaveValue(14);
  });

  it('replaces the saved calendar settings, so a font set back to default is gone', async () => {
    const user = userEvent.setup();
    getDocMock.mockResolvedValue({
      exists: () => true,
      data: () => ({
        widgetType: 'calendar',
        config: {
          blockedDates: [],
          updateFrequencyHours: 4,
          buildingDefaults: {
            b1: { buildingId: 'b1', events: [], fontFamily: 'serif' },
          },
        },
      }),
    });
    render(<CalendarConfigurationModal isOpen onClose={() => undefined} />);
    await waitFor(() =>
      expect(document.querySelector('#cal-font-b1')).not.toBeNull()
    );
    await user.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(setDocMock).toHaveBeenCalled());
    const [, saved, options] = setDocMock.mock.calls[0] as [
      unknown,
      Record<string, unknown>,
      { merge?: boolean; mergeFields?: string[] },
    ];
    expect(options.merge).toBeUndefined();
    expect(options.mergeFields).toEqual(Object.keys(saved));
    expect(options.mergeFields).toContain('config');
  });
});

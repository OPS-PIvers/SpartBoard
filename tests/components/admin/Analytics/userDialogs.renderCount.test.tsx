import { render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KpiUserModal } from '@/components/admin/Analytics/AnalyticsManager';
import { WidgetUsersModal } from '@/components/admin/Analytics/WidgetUsersModal';

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/hooks/useAdminBuildings', () => {
  const buildings: never[] = [];
  return { useAdminBuildings: () => buildings };
});

const USER_COUNT = 1000;
const emails = Array.from(
  { length: USER_COUNT },
  (_, i) => `user${String(i).padStart(4, '0')}@school.test`
);
const START_MS = 1_700_000_000_000;
const noop = () => undefined;

const search = (value: string) =>
  fireEvent.change(screen.getByPlaceholderText('Search by email…'), {
    target: { value },
  });

const countRowRenders = () => vi.spyOn(Date.prototype, 'toLocaleString');

describe('Analytics user dialogs with 1,000 users', { timeout: 60_000 }, () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('WidgetUsersModal renders no kept row on a search', () => {
    render(
      <WidgetUsersModal
        row={{
          name: 'Clock',
          total: 1,
          users: USER_COUNT,
          usage: {
            daily: 0,
            monthly: 0,
            dailyPrev: null,
            monthlyPrev: null,
            buildings: {},
            users: emails.map((email, i) => ({
              email,
              lastUsedMs: START_MS + i,
            })),
          },
        }}
        buildingsByEmail={new Map()}
        onClose={noop}
      />
    );
    const rows = countRowRenders();

    search('user00');

    expect(screen.getAllByRole('row')).toHaveLength(101);
    expect(rows).not.toHaveBeenCalled();
  });

  it('KpiUserModal renders no kept row on a search', () => {
    const users = emails.map((email, i) => ({
      email,
      buildings: [],
      lastSignInMs: START_MS + i,
      lastEditMs: 0,
      hasDashboard: true,
      isMonthlyActive: true,
      isWeeklyActive: true,
      isDailyActive: true,
    }));
    render(<KpiUserModal category="registered" users={users} onClose={noop} />);
    const rows = countRowRenders();

    search('user00');

    expect(screen.getAllByRole('row')).toHaveLength(101);
    expect(rows).not.toHaveBeenCalled();
  });
});

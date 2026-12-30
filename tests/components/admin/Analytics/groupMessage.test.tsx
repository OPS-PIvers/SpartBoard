import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDoc } from 'firebase/firestore';
import { PeopleModal } from '@/components/admin/Analytics/PeopleModal';
import {
  buildGroupMessage,
  defaultShowUntil,
} from '@/components/admin/Analytics/groupMessage';
import type { KpiUser } from '@/components/admin/Analytics/analyticsData';
import type { Announcement } from '@/types';
import { isWithinActiveWindow } from '@/utils/announcementWindow';

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, ...path: string[]) => path.join('/')),
  setDoc: vi.fn(),
}));
vi.mock('@/hooks/useAdminBuildings', () => {
  const buildings: never[] = [];
  return { useAdminBuildings: () => buildings };
});
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { email: 'admin@school.test' }, orgId: 'org-1' }),
}));

const person = (email: string): KpiUser => ({
  email,
  buildings: [],
  lastSignInMs: 0,
  lastEditMs: 0,
  hasDashboard: false,
  isMonthlyActive: false,
  isWeeklyActive: false,
  isDailyActive: false,
});

const NOW = new Date(2027, 0, 25, 9).getTime();
const draft = {
  title: ' Hello ',
  message: 'Line <b>one</b>\n\nTwo',
  showUntil: '2027-02-08',
  emails: ['A@school.test', 'a@school.test', 'b@school.test'],
};
const sender = { email: 'admin@school.test', orgId: 'org-1' };

describe('buildGroupMessage', () => {
  it('targets each person once, never a building', () => {
    const built = buildGroupMessage(draft, sender, 'x', NOW);
    expect(built.targetUsers).toEqual(['a@school.test', 'b@school.test']);
    expect(built.targetBuildings).toEqual([]);
    expect(built.orgId).toBe('org-1');
  });

  it('shows typed markup as text and keeps line breaks', () => {
    expect(
      buildGroupMessage(draft, sender, 'x', NOW).widgetConfig.content
    ).toBe(
      '<div>Line &lt;b&gt;one&lt;/b&gt;</div><div><br></div><div>Two</div>'
    );
  });

  it('shows from now through the end of the last day', () => {
    const built = buildGroupMessage(draft, sender, 'x', NOW) as Announcement;
    expect(isWithinActiveWindow(built, NOW)).toBe(true);
    expect(
      isWithinActiveWindow(built, new Date(2027, 1, 8, 20).getTime())
    ).toBe(true);
    expect(isWithinActiveWindow(built, new Date(2027, 1, 9).getTime())).toBe(
      false
    );
  });

  it('defaults to two weeks', () => {
    expect(defaultShowUntil(new Date(2027, 0, 25))).toBe('2027-02-08');
  });
});

describe('Message group in a name list', () => {
  beforeEach(() => {
    vi.mocked(setDoc).mockReset();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const compose = () => {
    render(
      <PeopleModal
        title="Not active"
        users={[person('ann@school.test'), person('bo@school.test')]}
        onClose={() => undefined}
      />
    );
    fireEvent.change(screen.getByPlaceholderText('Search by email'), {
      target: { value: 'ann' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Message group' }));
    const send = screen.getByRole('button', { name: 'Send to 1 staff' });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Hi' },
    });
    fireEvent.change(screen.getByLabelText('Message'), {
      target: { value: 'Need a hand?' },
    });
    fireEvent.click(send);
  };

  it('sends only to the people shown', async () => {
    vi.mocked(setDoc).mockResolvedValue(undefined);
    compose();
    expect(await screen.findByText('Message sent to 1 staff')).toBeVisible();
    expect(vi.mocked(setDoc).mock.calls[0][1]).toMatchObject({
      targetUsers: ['ann@school.test'],
    });
  });

  it('keeps the draft when sending fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(setDoc).mockRejectedValue(new Error('denied'));
    compose();
    await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
    expect(screen.getByLabelText('Message')).toHaveValue('Need a hand?');
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import {
  fireEvent,
  render as rtlRender,
  screen,
  waitFor,
} from '@testing-library/react';
import { AuthContext } from '@/context/AuthContextValue';
import { LicensureCard } from '@/components/professionalLearning/learn/LicensureCard';
import { parseRecord } from '@/config/professionalLearningRecords';

const mocks = vi.hoisted(() => ({ save: vi.fn(), remove: vi.fn() }));
vi.mock('@/components/professionalLearning/data/licensure', () => ({
  saveMyLicensure: mocks.save,
  removeMyLicensure: mocks.remove,
}));

const render = (ui: ReactElement) =>
  rtlRender(
    <AuthContext.Provider
      value={{ user: { uid: 'u1', email: 'Pat@x.org' } } as never}
    >
      {ui}
    </AuthContext.Provider>
  );

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();
const record = parseRecord('r1', {
  moduleId: 'm1',
  completedAt: at(2026, 10, 1),
  hours: 3,
  topics: ['suicide'],
});

describe('LicensureCard', () => {
  it('offers to add license details when there are none', async () => {
    mocks.save.mockResolvedValue(undefined);
    render(<LicensureCard profile={null} records={[]} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Add license details' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Select your renewal date.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Renewal date'), {
      target: { value: '2028-06-30' },
    });
    fireEvent.change(screen.getByLabelText('Approved hours'), {
      target: { value: '12.5' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalled());
    const [uid, email, saved] = mocks.save.mock.calls[0] as [
      string,
      string,
      { tier: number; renewalDate: string; approvedHours: number },
    ];
    expect([uid, email]).toEqual(['u1', 'Pat@x.org']);
    expect(saved).toMatchObject({
      tier: 3,
      renewalDate: '2028-06-30',
      approvedHours: 12.5,
      topicsDone: [],
    });
    expect(
      await screen.findByRole('button', { name: 'Add license details' })
    ).toBeTruthy();
  });

  it('shows hours and topics still needed, with pending SpartBoard work', () => {
    render(
      <LicensureCard
        profile={{
          tier: 3,
          renewalDate: '2028-06-30',
          approvedHours: 40,
          hoursUpdatedAt: at(2026, 9, 1),
          topicsDone: ['pbis'],
        }}
        records={record ? [record] : []}
      />
    );
    expect(
      screen.getByText(/Tier 3 · Renews .* · 75 hours needed/)
    ).toBeTruthy();
    expect(screen.getByText('32')).toBeTruthy();
    expect(screen.getByText('Suicide prevention')).toBeTruthy();
    expect(screen.getByText(/Reading preparation/)).toBeTruthy();
  });
});

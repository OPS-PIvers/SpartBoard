import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ClassRoster } from '@/types';
import { SupportStaffModal } from './SupportStaffModal';

const api = vi.hoisted(() => ({
  release: vi.fn<(list: unknown) => void>(),
  add: vi.fn(() => Promise.resolve({ skipped: [] })),
  remove: vi.fn(() => Promise.resolve()),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ orgId: 'orono', user: { email: 'me@x.edu' } }),
}));
const load = vi.fn();
vi.mock('@/hooks/useStaffDirectory', () => ({
  useStaffDirectory: () => ({ staff: [], load }),
}));
vi.mock('@/components/common/StaffEmailInput', () => ({
  StaffEmailInput: ({ onPick }: { onPick: (e: string) => void }) => (
    <button type="button" onClick={() => onPick('aide@x.edu')}>
      pick aide
    </button>
  ),
}));
vi.mock('@/utils/supportStaff/api', () => ({
  listSupportStaff: () =>
    new Promise((resolve) => {
      api.release.mockImplementation(resolve);
    }),
  listSupportStaffLog: () => Promise.resolve([]),
  suggestSupportStaffStudents: () => Promise.resolve(['k2']),
  supportStaffStudentKey: (s: { classLinkSourcedId?: string }) =>
    s.classLinkSourcedId,
  addSupportStaff: api.add,
  removeSupportStaff: api.remove,
}));
vi.mock('@/utils/supportStaff/adminApi', () => ({
  listSupportStaffRequests: () => Promise.resolve([]),
  respondSupportStaffRequests: () => Promise.resolve(),
}));

const roster = {
  id: 'r1',
  name: 'Period 1',
  origin: 'classlink',
  classlinkClassId: 'c1',
  students: [
    { id: 's1', firstName: 'Ana', lastName: 'Ruiz', classLinkSourcedId: 'k1' },
    { id: 's2', firstName: 'Bo', lastName: 'Lee', classLinkSourcedId: 'k2' },
  ],
} as unknown as ClassRoster;

it('keeps the linked students of a staff member added before the list loaded', async () => {
  render(<SupportStaffModal roster={roster} onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Add support staff' }));
  await act(() =>
    Promise.resolve(
      fireEvent.click(screen.getByRole('button', { name: 'pick aide' }))
    )
  );
  await act(() =>
    Promise.resolve(
      api.release([
        {
          staffEmail: 'aide@x.edu',
          students: [
            {
              studentSourcedId: 'k1',
              approval: 'approved',
              route: 'teacher',
            },
          ],
        },
      ])
    )
  );
  await act(() =>
    Promise.resolve(
      fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    )
  );
  expect(api.remove).not.toHaveBeenCalled();
});

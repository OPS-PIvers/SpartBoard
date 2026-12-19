import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let failNext = false;
const listCaseload = vi.fn<() => Promise<unknown>>();
vi.mock('@/utils/supportStaff/adminApi', () => ({
  addCaseload: vi.fn(),
  findCaseloadStudents: vi.fn(),
  listCaseload: () =>
    failNext ? Promise.reject(new Error('Load failed')) : listCaseload(),
  removeCaseload: vi.fn().mockResolvedValue(undefined),
  suggestCaseload: vi.fn(),
  updateTeacherNotice: vi.fn(),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', async (orig) => ({
  ...(await orig<typeof import('firebase/firestore')>()),
  doc: vi.fn(),
  onSnapshot: vi.fn(() => () => undefined),
}));
const directory = { staff: [], load: vi.fn() };
vi.mock('@/hooks/useStaffDirectory', () => ({
  useStaffDirectory: () => directory,
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn().mockResolvedValue(true) }),
}));

import { SupportStaffAdminPanel } from '@/components/admin/SupportStaff/SupportStaffAdminPanel';

const row = {
  id: 'r1',
  staffEmail: 'aide@school.org',
  studentSourcedId: 's1',
  studentName: 'Lee, Ana',
  grade: '07',
  addedByEmail: 'admin@school.org',
  addedAt: 0,
  classes: 1,
  waiting: 0,
  declined: 0,
  classList: [],
};

const result = (truncated: boolean, entries: unknown[] = []) => ({
  entries,
  notice: 'notice',
  district: false,
  truncated,
});

describe('SupportStaffAdminPanel truncated list', () => {
  beforeEach(() => {
    failNext = false;
    listCaseload.mockReset();
  });

  it('shows the notice when the list is cut short', async () => {
    listCaseload.mockResolvedValue(result(true));
    render(<SupportStaffAdminPanel />);
    expect(
      await screen.findByText(/Some students could not be loaded/)
    ).toBeInTheDocument();
  });

  it('hides the notice when the list is complete', async () => {
    listCaseload.mockResolvedValue(result(false));
    render(<SupportStaffAdminPanel />);
    await screen.findByText('No support staff added by an admin yet.');
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
  });

  it('shows the error and no notice when loading fails', async () => {
    failNext = true;
    render(<SupportStaffAdminPanel />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
  });

  it('clears the notice when a reload returns the full list', async () => {
    listCaseload
      .mockResolvedValueOnce(result(true, [row]))
      .mockResolvedValue(result(false, [row]));
    render(<SupportStaffAdminPanel />);
    await screen.findByText(/Some students could not be loaded/);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByText('aide@school.org'));
    fireEvent.click(screen.getByLabelText('Select Lee, Ana'));
    fireEvent.click(screen.getByRole('button', { name: /^Remove/ }));
    await waitFor(() =>
      expect(screen.queryByText(/could not be loaded/)).toBeNull()
    );
    expect(listCaseload).toHaveBeenCalledTimes(2);
  });
});

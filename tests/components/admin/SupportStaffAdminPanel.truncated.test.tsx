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
import { addCaseload, suggestCaseload } from '@/utils/supportStaff/adminApi';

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
      await screen.findByText(/This list may be incomplete/)
    ).toBeInTheDocument();
  });

  it('says ClassLink did not answer above a partial list', async () => {
    listCaseload.mockResolvedValue({
      ...result(false, [row]),
      partial: true,
    });
    render(<SupportStaffAdminPanel />);
    expect(
      await screen.findByText(
        'ClassLink did not answer. Try again in a minute.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('aide@school.org')).toBeInTheDocument();
  });

  it('hides the notice when the list is complete', async () => {
    listCaseload.mockResolvedValue(result(false));
    render(<SupportStaffAdminPanel />);
    await screen.findByText('No support staff added by an admin yet.');
    expect(screen.queryByText(/may be incomplete/)).toBeNull();
  });

  it('shows the error and no notice when loading fails', async () => {
    failNext = true;
    render(<SupportStaffAdminPanel />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/may be incomplete/)).toBeNull();
  });

  it('clears the notice when a reload returns the full list', async () => {
    listCaseload
      .mockResolvedValueOnce(result(true, [row]))
      .mockResolvedValue(result(false, [row]));
    render(<SupportStaffAdminPanel />);
    await screen.findByText(/This list may be incomplete/);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByText('aide@school.org'));
    fireEvent.click(screen.getByLabelText('Select Lee, Ana'));
    fireEvent.click(screen.getByRole('button', { name: /^Remove/ }));
    await waitFor(() =>
      expect(screen.queryByText(/may be incomplete/)).toBeNull()
    );
    expect(listCaseload).toHaveBeenCalledTimes(2);
  });
});

describe('SupportStaffAdminPanel save all with a failed lookup', () => {
  it('keeps the person whose lookup failed in the list', async () => {
    listCaseload.mockReset();
    listCaseload.mockResolvedValue(result(false));
    vi.mocked(suggestCaseload).mockImplementation((email: string) =>
      email.startsWith('bad')
        ? Promise.reject(new Error('lookup failed'))
        : Promise.resolve({
            classLink: true,
            students: [{ sourcedId: 's1', name: 'Lee, Ana', grade: '07' }],
          })
    );
    vi.mocked(addCaseload).mockResolvedValue({ expanded: true } as never);
    render(<SupportStaffAdminPanel />);
    await screen.findByText('No support staff added by an admin yet.');
    const input = screen.getByLabelText(/support staff email|staff/i, {
      selector: 'input',
    });
    fireEvent.paste(input, {
      clipboardData: { getData: () => 'good@school.org bad@school.org' },
    });
    const save = await screen.findByRole('button', { name: /save all/i });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await screen.findByText(/Added 1 student\./);
    expect(screen.getByText('bad@school.org')).toBeInTheDocument();
    expect(screen.queryByText('good@school.org')).toBeNull();
  });
});

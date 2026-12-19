import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listCaseload = vi.fn<() => Promise<unknown>>();
vi.mock('@/utils/supportStaff/adminApi', () => ({
  addCaseload: vi.fn(),
  findCaseloadStudents: vi.fn(),
  listCaseload: () => listCaseload(),
  removeCaseload: vi.fn(),
  suggestCaseload: vi.fn(),
  updateTeacherNotice: vi.fn(),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', async (orig) => ({
  ...(await orig<typeof import('firebase/firestore')>()),
  doc: vi.fn(),
  onSnapshot: vi.fn(() => () => undefined),
}));
vi.mock('@/hooks/useStaffDirectory', () => ({
  useStaffDirectory: () => ({ staff: [], load: vi.fn() }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));

import { SupportStaffAdminPanel } from '@/components/admin/SupportStaff/SupportStaffAdminPanel';

const result = (truncated: boolean) => ({
  entries: [],
  notice: 'notice',
  district: false,
  truncated,
});

describe('SupportStaffAdminPanel truncated list', () => {
  beforeEach(() => listCaseload.mockReset());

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
});

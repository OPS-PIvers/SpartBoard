import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { AllOrganizationsView } from '@/components/admin/Organization/views/AllOrganizationsView';
import type { OrgRecord } from '@/types/organization';
import { downloadCsv } from '@/utils/quizResultsCsv';

vi.mock('@/utils/quizResultsCsv', () => ({ downloadCsv: vi.fn() }));

const org: OrgRecord = {
  id: 'orono',
  name: 'Orono Public Schools',
  shortName: 'Orono',
  shortCode: 'ORO',
  state: 'MN',
  plan: 'full',
  aiEnabled: true,
  primaryAdminEmail: 'admin@orono.k12.mn.us',
  createdAt: '2026-01-01',
  users: 3,
  buildings: 2,
  status: 'active',
  seedColor: 'bg-indigo-600',
};

const show = (listed: OrgRecord = org) => {
  const props = { onOpen: vi.fn(), onCreate: vi.fn(), onArchive: vi.fn() };
  render(<AllOrganizationsView orgs={[listed]} {...props} />);
  return props;
};

describe('AllOrganizationsView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exports the listed organizations as a CSV file', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: /export list/i }));
    expect(downloadCsv).toHaveBeenCalledTimes(1);
    const [csv, name] = vi.mocked(downloadCsv).mock.calls[0];
    expect(name).toBe('organizations');
    expect(csv.split('\n')).toHaveLength(2);
    expect(csv).toContain('"Orono Public Schools","ORO"');
  });

  it('archives from the row menu only after the code is typed', () => {
    const { onArchive } = show();
    fireEvent.click(screen.getByRole('button', { name: /actions|more|menu/i }));
    fireEvent.click(screen.getByText('Archive'));
    const dialog = within(
      screen.getByRole('dialog', { name: 'Archive organization' })
    );
    const confirm = dialog.getByRole('button', { name: 'Archive' });
    expect(confirm).toBeDisabled();
    fireEvent.change(dialog.getByRole('textbox'), {
      target: { value: 'ORO' },
    });
    fireEvent.click(confirm);
    expect(onArchive).toHaveBeenCalledWith('orono');
  });

  const openArchive = () => {
    fireEvent.click(screen.getByRole('button', { name: /actions|more|menu/i }));
    fireEvent.click(screen.getByText('Archive'));
    return within(screen.getByRole('dialog', { name: 'Archive organization' }));
  };

  it('says what archiving does', () => {
    show();
    openArchive();
    const dialog = screen.getByRole('dialog', {
      name: 'Archive organization',
    });
    expect(dialog).toHaveTextContent(
      "This marks Orono Public Schools inactive. When the sign-in allowlist is on, its staff can't sign in on their next visit. SpartBoard admins can still sign in. Boards are not changed."
    );
    expect(dialog).not.toHaveTextContent(/frozen/);
  });

  it('asks for the name when there is no short code', () => {
    const { onArchive } = show({ ...org, shortCode: '' });
    const dialog = openArchive();
    const confirm = dialog.getByRole('button', { name: 'Archive' });
    expect(confirm).toBeDisabled();
    fireEvent.change(dialog.getByRole('textbox'), {
      target: { value: 'Orono Public Schools' },
    });
    fireEvent.click(confirm);
    expect(onArchive).toHaveBeenCalledWith('orono');
  });

  it('never prints undefined in the export', () => {
    show({ id: 'bare', name: 'Bare', status: 'active' } as OrgRecord);
    fireEvent.click(screen.getByRole('button', { name: /export list/i }));
    expect(vi.mocked(downloadCsv).mock.calls[0][0]).not.toContain('undefined');
  });

  it('keeps the short code following the name as it is typed', () => {
    const { onCreate } = show();
    fireEvent.click(screen.getByRole('button', { name: /new organization/i }));
    const name = screen.getByPlaceholderText('Orono Public Schools');
    fireEvent.change(name, { target: { value: 'O' } });
    fireEvent.change(name, { target: { value: 'Orono' } });
    fireEvent.change(screen.getByPlaceholderText('admin@district.org'), {
      target: { value: 'a@b.org' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(onCreate.mock.calls[0][0]).toMatchObject({ shortCode: 'ORON' });
  });
});

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClassRoster } from '@/types';
import type { StudentSupportsSource } from '@/utils/supportStaff/studentSupports';
import { StudentSupportsPage } from './StudentSupportsPage';

const flags = vi.hoisted(() => ({ framed: true }));
const built = vi.hoisted(() => ({ students: [] as unknown[] }));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    orgId: 'orono',
    canAccessFeature: (id: string) => id === 'page-frame' && flags.framed,
  }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn(), showAlert: vi.fn() }),
}));
vi.mock('@/hooks/useStaffDirectory', () => ({
  useStaffDirectory: () => ({ staff: [], load: () => undefined }),
}));
vi.mock('@/hooks/supportStaff/useSupportNotes', () => ({
  useSupportNotesEnabled: () => false,
  useSupportNotesUnread: () => ({ supports: {}, caseload: {} }),
}));
vi.mock('@/utils/supportStaff/studentSupports', () => ({
  supportableRosters: (rosters: ClassRoster[]) => rosters,
  buildSupportedStudents: () => built.students,
}));

const rosters = [
  { id: 'r1', name: 'Period 1' },
  { id: 'r2', name: 'Period 2' },
] as unknown as ClassRoster[];

const student = (key: string, name: string, rosterId: string) => ({
  key,
  name,
  classes: [
    {
      rosterId,
      classId: rosterId,
      className: rosterId,
      staff: [
        { email: 'casey@example.com', route: 'teacher', approval: 'approved' },
      ],
    },
  ],
});

const source = (
  loadStaff: StudentSupportsSource['loadStaff']
): StudentSupportsSource =>
  ({
    loadStaff,
    removeStaff: () => Promise.resolve(),
    requests: {
      list: () => Promise.resolve([]),
      respond: () => Promise.resolve(),
    },
    accommodations: { loadAll: () => Promise.resolve({}) },
  }) as unknown as StudentSupportsSource;

const show = (loadStaff: StudentSupportsSource['loadStaff']) => {
  const onClose = vi.fn();
  const src = source(loadStaff);
  render(
    <StudentSupportsPage
      source={src}
      rosters={rosters}
      enabled
      onClose={onClose}
    />
  );
  return onClose;
};

const loads = () => Promise.resolve([]);
const never = () => new Promise<never>(() => undefined);

describe.each([true, false])('StudentSupportsPage, page frame %s', (framed) => {
  beforeEach(() => {
    flags.framed = framed;
    built.students = [
      student('s1', 'Adams, Theo', 'r1'),
      student('s2', 'Baker, Ana', 'r2'),
    ];
  });

  it('filters by class and search', async () => {
    show(loads);
    expect(await screen.findByText('Adams, Theo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Period 2/ }));
    expect(
      screen.getByRole('heading', { name: 'Period 2' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Adams, Theo')).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Search students'), {
      target: { value: 'zzz' },
    });
    expect(screen.getByText('No students match.')).toBeInTheDocument();
  });

  it('goes back', async () => {
    const onClose = show(loads);
    await screen.findByText('Adams, Theo');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('says so when no student has support staff', async () => {
    built.students = [];
    show(loads);
    expect(
      await screen.findByText('No students with support staff yet')
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText('Search students')
    ).not.toBeInTheDocument();
  });

  it('offers Try again when nothing loads', async () => {
    show(() => Promise.reject(new Error('down')));
    expect(
      await screen.findByRole('button', { name: 'Try again' })
    ).toBeInTheDocument();
  });

  it('shows one loading message', () => {
    show(never);
    expect(screen.getAllByRole('status', { name: 'Loading' })).toHaveLength(1);
    expect(!!screen.queryByPlaceholderText('Search students')).toBe(framed);
  });
});

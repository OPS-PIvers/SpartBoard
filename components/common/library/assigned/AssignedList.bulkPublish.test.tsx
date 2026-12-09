import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssignedStatus } from '@/utils/assignedStatus';
import { AssignedList, type AssignedListItem } from './AssignedList';

const addToast = vi.fn();
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast }),
}));
const studentSearchOn = vi.hoisted(() => ({ value: false }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: () => studentSearchOn.value }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn(() => Promise.resolve(true)) }),
}));

const closedStatus = {
  bucket: 'active',
  singleLine: true,
  classes: [{ key: 'c1', label: 'P1', status: 'closed' }],
  grading: 'scores-unpublished',
  sortKey: { group: 0, at: 0 },
} as unknown as AssignedStatus;

const item = (id: string, over: Partial<AssignedListItem> = {}) => ({
  id,
  status: closedStatus,
  ...over,
});

describe('AssignedList bulk Publish scores', () => {
  beforeEach(() => addToast.mockClear());

  const setup = (publish: (items: AssignedListItem[]) => Promise<boolean>) => {
    render(
      <AssignedList
        items={[item('done'), item('live', { inProgress: true })]}
        loading={false}
        titleOf={(i) => i.id}
        renderRow={(i) => <div>{i.id}</div>}
        emptyTitle="None"
        emptySub="None"
        tourWidgetType="quiz"
        bulk={{ remove: () => Promise.resolve(0), publish }}
      />
    );
  };
  const publishAll = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Select' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));
    await userEvent.click(
      screen.getByRole('button', { name: 'Publish scores' })
    );
  };

  it('skips an in-progress row and shows the notice only after confirm', async () => {
    const publish = vi.fn(() => Promise.resolve(true));
    setup(publish);
    await publishAll();
    expect(publish).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'done' }),
    ]);
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        '1 assignment was skipped. It is not closed yet.',
        'info'
      )
    );
    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', { name: 'Select all' })
      ).not.toBeChecked()
    );
  });

  it('shows no notice and keeps the selection when the dialog is cancelled', async () => {
    const publish = vi.fn(() => Promise.resolve(false));
    setup(publish);
    await publishAll();
    await waitFor(() => expect(publish).toHaveBeenCalled());
    expect(addToast).not.toHaveBeenCalled();
    expect(
      screen.getByRole('checkbox', { name: 'Clear selection' })
    ).toBeChecked();
  });
});

describe('AssignedList status filter with a class picked', () => {
  const two = (grading: string, a: object, b: object) =>
    ({
      id: 'r',
      status: {
        bucket: 'active',
        singleLine: false,
        classes: [
          { key: 'c1', label: 'P1', ...a },
          { key: 'c2', label: 'P2', ...b },
        ],
        grading,
        sortKey: { group: 0, at: 0 },
      },
    }) as unknown as AssignedListItem;
  const renderList = (items: AssignedListItem[]) =>
    render(
      <AssignedList
        items={items}
        loading={false}
        titleOf={(i) => i.id}
        renderRow={(i) => <div>row {i.id}</div>}
        emptyTitle="None"
        emptySub="None"
        tourWidgetType="quiz"
      />
    );
  const pick = async (cls: string, status: string) => {
    await userEvent.selectOptions(screen.getByLabelText('Class'), cls);
    await userEvent.selectOptions(screen.getByLabelText('Status'), status);
  };

  it('To grade needs submitted work in the picked class', async () => {
    renderList([
      two(
        'needs-grading',
        { status: 'closed', submitted: 4 },
        { status: 'closed', submitted: 0 }
      ),
    ]);
    await pick('P2', 'grade');
    expect(screen.queryByText('row r')).toBeNull();
    await pick('P1', 'grade');
    expect(screen.getByText('row r')).toBeTruthy();
  });

  it('To publish needs the picked class to be closed', async () => {
    renderList([
      two(
        'scores-unpublished',
        { status: 'closed', submitted: 4 },
        { status: 'open', submitted: 1 }
      ),
    ]);
    await pick('P2', 'publish');
    expect(screen.queryByText('row r')).toBeNull();
    await pick('P1', 'publish');
    expect(screen.getByText('row r')).toBeTruthy();
  });

  it('without a class picked, the filters follow the assignment alone', async () => {
    renderList([
      two(
        'scores-unpublished',
        { status: 'open', submitted: 0 },
        { status: 'open', submitted: 0 }
      ),
    ]);
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'publish');
    expect(screen.getByText('row r')).toBeTruthy();
  });
});

describe('AssignedList search by student name', () => {
  const roster = (id: string, first: string, last: string) => ({
    id,
    name: id,
    students: [{ id: first, firstName: first, lastName: last, pin: '01' }],
    driveFileId: null,
    studentCount: 1,
    createdAt: 0,
  });
  type Row = AssignedListItem & { rosterIds: string[] };
  const rows: Row[] = [
    { ...item('Unit 5 Test'), rosterIds: ['p1'] },
    { ...item('Unit 6 Test'), rosterIds: ['p2'] },
  ];
  const renderSearch = () =>
    render(
      <AssignedList<Row>
        items={rows}
        loading={false}
        titleOf={(i) => i.id}
        targetsOf={(i) => i}
        rosters={[roster('p1', 'Zoe', 'Adams'), roster('p2', 'Ben', 'Zhang')]}
        renderRow={(i) => <div>{i.id}</div>}
        emptyTitle="None"
        emptySub="None"
        tourWidgetType="quiz"
      />
    );

  it('finds every assignment a typed student has, and titles still match', async () => {
    studentSearchOn.value = true;
    renderSearch();
    const box = screen.getByPlaceholderText('Search assignments or students');
    await userEvent.type(box, 'zhang, ben');
    expect(screen.getByText('Unit 6 Test')).toBeTruthy();
    expect(screen.queryByText('Unit 5 Test')).toBeNull();
    await userEvent.clear(box);
    await userEvent.type(box, 'unit 5');
    expect(screen.getByText('Unit 5 Test')).toBeTruthy();
    expect(screen.queryByText('Unit 6 Test')).toBeNull();
  });

  it('searches titles only while the preview is off', async () => {
    studentSearchOn.value = false;
    renderSearch();
    await userEvent.type(
      screen.getByPlaceholderText('Search assignments'),
      'adams'
    );
    expect(screen.queryByText(/Unit/)).toBeNull();
  });
});

import { describe, it, expect, vi, afterEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, fireEvent } from '@testing-library/react';

import { SidebarClasses } from '@/components/layout/sidebar/SidebarClasses';
import { SidebarClassRow } from '@/components/layout/sidebar/SidebarClassRow';
import type { ClassRoster } from '@/types';

const { ensureGis, requestAccessToken } = vi.hoisted(() => ({
  ensureGis: vi.fn(() => Promise.resolve()),
  requestAccessToken: vi.fn(() => Promise.resolve('test-token')),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    rosters: [{ id: 'r1', name: 'Period 1', students: [] }],
    viewerRosterId: null,
    addRoster: vi.fn(),
    updateRoster: vi.fn(),
    deleteRoster: vi.fn(),
    setViewerRoster: vi.fn(),
    addToast: vi.fn(),
  }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { email: 'teacher@example.edu' },
    selectedBuildings: [],
    canAccessFeature: () => false,
    featurePermissions: [],
  }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/hooks/useClassLinkEnabled', () => ({
  useClassLinkEnabled: () => true,
}));
vi.mock('@/components/classroomAddon/gisOAuth', () => ({
  ensureGis,
  requestAccessToken,
}));
vi.mock('@/config/firebase', () => ({
  auth: { currentUser: { uid: 'u1' } },
  functions: {},
}));
vi.mock('@/components/classes/RosterEditorModal', () => ({
  RosterEditorModal: () => null,
}));
vi.mock('@/components/classes/ClassLinkImportDialog', () => ({
  ClassLinkImportDialog: () => null,
}));

const openLinkModal = () => {
  render(<SidebarClasses isVisible />);
  fireEvent.click(
    screen.getByRole('button', { name: /^Class actions for Period 1/ })
  );
  fireEvent.click(
    screen.getByRole('menuitem', { name: 'Link to Google Classroom' })
  );
};

describe('SidebarClasses — Link to Google Classroom course list', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('paginates through every active course (not just the first page)', async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn((url: string) => {
      urls.push(url);
      if (url.includes('pageToken=PAGE2')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({ courses: [{ id: 'c3', name: 'Chemistry' }] }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            courses: [
              { id: 'c1', name: 'Algebra' },
              { id: 'c2', name: 'Biology' },
            ],
            nextPageToken: 'PAGE2',
          }),
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    openLinkModal();

    expect(await screen.findByText('Chemistry')).toBeInTheDocument();
    expect(screen.getByText('Algebra')).toBeInTheDocument();
    expect(screen.getByText('Biology')).toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(urls[0]).toContain('pageSize=100');
    expect(urls[0]).toContain('teacherId=me');
    expect(urls[0]).toContain('courseStates=ACTIVE');
    expect(urls[1]).toContain('pageToken=PAGE2');
  });

  it('surfaces a retryable error when the Classroom call times out', async () => {
    const fetchMock = vi.fn(() => {
      const err = new Error('The operation timed out.');
      err.name = 'TimeoutError';
      return Promise.reject(err);
    });
    vi.stubGlobal('fetch', fetchMock);

    openLinkModal();

    expect(
      await screen.findByText('Could not load Classroom courses')
    ).toBeInTheDocument();
    expect(screen.getByText(/Timed out/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Try Again' })
    ).toBeInTheDocument();
  });
});

describe('SidebarClassRow class actions tooltip', () => {
  it('says the class is not linked to ClassLink when it needs linking', () => {
    render(
      <SidebarClassRow
        roster={
          {
            id: 'r2',
            name: 'Period 2',
            students: [{ id: 's1', classLinkSourcedId: 'sourced-1' }],
          } as unknown as ClassRoster
        }
        classLinkEnabled
        rowKey="r2"
        onEdit={vi.fn()}
        onSyncClassLink={vi.fn()}
        onLinkClassroom={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    expect(
      screen.getByRole('button', {
        name: 'Class actions for Period 2 (not linked to ClassLink)',
      })
    ).toHaveAttribute('title', 'Class actions (not linked to ClassLink)');
  });
});

describe('SidebarClassRow row open', () => {
  const renderRow = () => {
    const onEdit = vi.fn();
    render(
      <SidebarClassRow
        roster={
          { id: 'r3', name: 'Period 3', students: [] } as unknown as ClassRoster
        }
        classLinkEnabled={false}
        rowKey="r3"
        onEdit={onEdit}
        onSyncClassLink={vi.fn()}
        onLinkClassroom={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    return { onEdit, name: screen.getByRole('button', { name: 'Period 3' }) };
  };

  it('opens the class on a click or Enter on the row', async () => {
    const { onEdit, name } = renderRow();
    expect(name.className).toContain('after:inset-0');
    await userEvent.click(name);
    await userEvent.keyboard('{Enter}');
    expect(onEdit).toHaveBeenCalledTimes(2);
  });

  it('keeps the actions menu on its own action', () => {
    const { onEdit } = renderRow();
    fireEvent.click(
      screen.getByRole('button', { name: 'Class actions for Period 3' })
    );
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('opens the class from the load error that keeps a tooltip', async () => {
    const onEdit = vi.fn();
    render(
      <SidebarClassRow
        roster={
          {
            id: 'r4',
            name: 'Period 4',
            students: [],
            loadError: 'Drive is offline',
          } as unknown as ClassRoster
        }
        classLinkEnabled={false}
        rowKey="r4"
        onEdit={onEdit}
        onSyncClassLink={vi.fn()}
        onLinkClassroom={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    await userEvent.click(screen.getByTitle('Drive is offline'));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  DistrictLibraryFolderAudiences,
  DistrictLibraryItem,
} from '@/types/districtLibrary';
import type { FolderMap } from '@/utils/districtLibraryFolders';

const moveDistrictItems = vi.fn<(...args: unknown[]) => Promise<void>>();
const repairDistrictFolderAudiences =
  vi.fn<(...args: unknown[]) => Promise<void>>();
const showConfirm = vi.fn<(...args: unknown[]) => Promise<boolean>>();
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm }),
}));
vi.mock('@/hooks/useDistrictLibraryFolders', () => ({
  createDistrictFolder: vi.fn(),
  deleteDistrictFolder: vi.fn(),
  moveDistrictFolder: vi.fn(),
  moveDistrictItems: (...args: unknown[]) => moveDistrictItems(...args),
  renameDistrictFolder: vi.fn(),
  repairDistrictFolderAudiences: (...args: unknown[]) =>
    repairDistrictFolderAudiences(...args),
  saveDistrictFolderAudience: vi.fn(),
  setDistrictItemFollowsFolder: vi.fn(),
}));
vi.mock('@/hooks/useDistrictLibraryAdmin', () => ({
  saveDistrictLibraryTargeting: vi.fn(),
}));

const { DistrictLibraryFolderView } =
  await import('@/components/admin/DistrictLibrary/DistrictLibraryFolderView');

const item = (id: string, folderId?: string) =>
  ({
    id,
    kind: 'bank',
    title: `Bank ${id}`,
    questionCount: 4,
    status: 'published',
    everyone: true,
    targetBuildings: [],
    targetGrades: [],
    targetEmails: [],
    gradeBuildings: [],
    syncGroupId: id,
    contentVersion: 1,
    createdAt: 0,
    updatedAt: 0,
    updatedBy: 'admin',
    folderId,
  }) as DistrictLibraryItem;

const folders: FolderMap = {
  sci: { name: '8th Grade Science', parentId: null, order: 0 },
};

const renderView = (
  items: DistrictLibraryItem[],
  f = folders,
  audiences: DistrictLibraryFolderAudiences['folders'] = {}
) =>
  render(
    <DistrictLibraryFolderView
      uid="admin"
      items={items}
      folders={f}
      audiences={audiences}
      buildings={[]}
      buildingName={(id) => id}
      place="all"
      onPlaceChange={vi.fn()}
      isBusy={() => false}
      replaceDisabled={false}
      onTogglePublished={vi.fn()}
      onReplace={vi.fn()}
      onRemove={vi.fn()}
      onError={vi.fn()}
    />
  );

const list = () => screen.getAllByRole('list')[0];

describe('DistrictLibraryFolderView top level', () => {
  beforeEach(() => {
    moveDistrictItems.mockReset();
    moveDistrictItems.mockResolvedValue(undefined);
    repairDistrictFolderAudiences.mockReset();
    repairDistrictFolderAudiences.mockResolvedValue(undefined);
    showConfirm.mockReset();
    showConfirm.mockResolvedValue(true);
  });

  it('shows folders and only unfiled items when folders exist', () => {
    renderView([item('a'), item('b'), item('c', 'sci')]);
    const rows = within(list());
    expect(rows.getByText('8th Grade Science')).toBeInTheDocument();
    expect(rows.getByText('Bank a')).toBeInTheDocument();
    expect(rows.getByText('Bank b')).toBeInTheDocument();
    expect(rows.queryByText('Bank c')).not.toBeInTheDocument();
  });

  it('lists every item when there are no folders', () => {
    renderView([item('a'), item('b')], {});
    expect(within(list()).getAllByText(/^Bank /)).toHaveLength(2);
  });

  it('labels the row audience button Access', () => {
    renderView([item('a')]);
    expect(screen.getByRole('button', { name: 'Access' })).toBeInTheDocument();
    expect(screen.queryByText('Who sees it')).not.toBeInTheDocument();
  });

  it('moves every selected item to a folder at once', async () => {
    const user = userEvent.setup();
    renderView([item('a'), item('b'), item('c', 'sci')]);
    await user.click(screen.getByRole('button', { name: 'Select' }));
    await user.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Move$/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Move 2 items to…')).toBeInTheDocument();
    await user.click(within(dialog).getByText('8th Grade Science'));
    expect(moveDistrictItems).toHaveBeenCalledWith(
      ['a', 'b'],
      'sci',
      expect.anything()
    );
  });

  const moveAll = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Select' }));
    await user.click(screen.getByRole('button', { name: 'Select all' }));
    await user.click(screen.getByRole('button', { name: /^Move$/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByText('8th Grade Science'));
  };

  it('asks before a move hides a published item from teachers', async () => {
    const user = userEvent.setup();
    showConfirm.mockResolvedValue(false);
    renderView([item('a')]);
    await moveAll(user);
    expect(showConfirm).toHaveBeenCalledWith(
      '"8th Grade Science" has no access set. Teachers will stop seeing "Bank a" until you set the folder\'s access.',
      expect.objectContaining({ title: 'Hide from teachers' })
    );
    expect(moveDistrictItems).not.toHaveBeenCalled();
  });

  it('moves without asking when the folder has access set', async () => {
    const user = userEvent.setup();
    renderView([item('a')], folders, {
      sci: {
        everyone: true,
        targetBuildings: [],
        targetGrades: [],
        targetEmails: [],
        gradeBuildings: [],
      },
    });
    await moveAll(user);
    expect(showConfirm).not.toHaveBeenCalled();
    expect(moveDistrictItems).toHaveBeenCalledWith(
      ['a'],
      'sci',
      expect.anything()
    );
  });

  it('moves a draft without asking', async () => {
    const user = userEvent.setup();
    renderView([{ ...item('a'), status: 'draft' }]);
    await moveAll(user);
    expect(showConfirm).not.toHaveBeenCalled();
    expect(moveDistrictItems).toHaveBeenCalled();
  });

  it('offers to retry items whose folder access was not applied', async () => {
    const user = userEvent.setup();
    renderView([item('a', 'sci'), item('b')], folders, {
      sci: {
        everyone: false,
        targetBuildings: [],
        targetGrades: [],
        targetEmails: ['a@x.org'],
        gradeBuildings: [],
      },
    });
    const banner = screen.getByRole('alert');
    expect(
      within(banner).getByText("Access wasn't updated for 1 item.")
    ).toBeInTheDocument();
    expect(within(banner).getByText('Bank a')).toBeInTheDocument();
    await user.click(within(banner).getByRole('button', { name: 'Try again' }));
    expect(repairDistrictFolderAudiences).toHaveBeenCalled();
  });

  it('shows no access banner when every item matches its folder', () => {
    renderView([item('a', 'sci')]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

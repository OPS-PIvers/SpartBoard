import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  DistrictLibraryFolderAudiences,
  DistrictLibraryItem,
} from '@/types/districtLibrary';
import type { FolderMap } from '@/utils/districtLibraryFolders';

const moveDistrictItems = vi.fn<(...args: unknown[]) => Promise<void>>();
const repairDistrictFolderAudiences =
  vi.fn<(...args: unknown[]) => Promise<void>>();
const moveDistrictFolder = vi.fn<(...args: unknown[]) => Promise<void>>();
const showConfirm = vi.fn<(...args: unknown[]) => Promise<boolean>>();
const { FolderAudienceError } = vi.hoisted(() => ({
  FolderAudienceError: class extends Error {
    constructor(readonly failedIds: readonly string[]) {
      super('failed');
    }
  },
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm }),
}));
vi.mock('@/hooks/useDistrictLibraryFolders', () => ({
  createDistrictFolder: vi.fn(),
  deleteDistrictFolder: vi.fn(),
  FolderAudienceError,
  moveDistrictFolder: (...args: unknown[]) => moveDistrictFolder(...args),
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
  audiences: DistrictLibraryFolderAudiences['folders'] = {},
  place = 'all'
) =>
  render(
    <DistrictLibraryFolderView
      uid="admin"
      items={items}
      folders={f}
      audiences={audiences}
      buildings={[]}
      buildingName={(id) => id}
      place={place}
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
    moveDistrictFolder.mockReset();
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

  it('names the count when a move hides several items', async () => {
    const user = userEvent.setup();
    showConfirm.mockResolvedValue(true);
    renderView([item('a'), item('b'), item('c')]);
    await moveAll(user);
    expect(showConfirm).toHaveBeenCalledWith(
      '"8th Grade Science" has no access set. Teachers will stop seeing 3 published items until you set the folder\'s access.',
      expect.objectContaining({ confirmLabel: 'Move' })
    );
    expect(moveDistrictItems).toHaveBeenCalledWith(
      ['a', 'b', 'c'],
      'sci',
      expect.anything()
    );
  });

  it('asks before a dragged item lands in a folder with no access', async () => {
    showConfirm.mockResolvedValue(false);
    renderView([item('a')]);
    const row = within(list()).getByText('Bank a').closest('li');
    const target = within(list()).getByText('8th Grade Science').closest('li');
    if (!row || !target) throw new Error('rows missing');
    const dataTransfer = {
      setData: vi.fn(),
      effectAllowed: '',
      dropEffect: '',
    };
    fireEvent.dragStart(row, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });
    await vi.waitFor(() =>
      expect(showConfirm).toHaveBeenCalledWith(
        expect.stringContaining('"Bank a"'),
        expect.objectContaining({ title: 'Hide from teachers' })
      )
    );
    expect(moveDistrictItems).not.toHaveBeenCalled();
  });

  const access = {
    everyone: true,
    targetBuildings: [],
    targetGrades: [],
    targetEmails: [],
    gradeBuildings: [],
  };
  const nested: FolderMap = {
    ...folders,
    unit: { name: 'Unit 1', parentId: 'sci', order: 0 },
    math: { name: 'Math', parentId: null, order: 1 },
  };

  const moveFolderInto = async (
    user: ReturnType<typeof userEvent.setup>,
    target: string
  ) => {
    await user.click(
      screen.getAllByRole('button', { name: 'More actions' })[0]
    );
    await user.click(await screen.findByText('Move to folder'));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByText(target));
  };

  it('asks before a folder move hides its published items', async () => {
    const user = userEvent.setup();
    showConfirm.mockResolvedValue(false);
    renderView([item('a', 'unit')], nested, { sci: access }, 'unit');
    await moveFolderInto(user, 'Math');
    expect(showConfirm).toHaveBeenCalledWith(
      '"Unit 1" has no access set. Teachers will stop seeing "Bank a" until you set the folder\'s access.',
      expect.objectContaining({
        title: 'Hide from teachers',
        confirmLabel: 'Move',
      })
    );
    expect(moveDistrictFolder).not.toHaveBeenCalled();
  });

  it('moves the folder once hiding its items is confirmed', async () => {
    const user = userEvent.setup();
    renderView(
      [item('a', 'unit'), item('b', 'unit')],
      nested,
      { sci: access },
      'unit'
    );
    await moveFolderInto(user, 'Top level');
    expect(showConfirm).toHaveBeenCalledWith(
      expect.stringContaining('2 published items'),
      expect.anything()
    );
    expect(moveDistrictFolder).toHaveBeenCalledWith(
      'unit',
      null,
      expect.anything()
    );
  });

  it.each<[string, DistrictLibraryFolderAudiences['folders']]>([
    ['the new parent has access', { sci: access, math: access }],
    ['the folder has its own access', { unit: access }],
  ])('moves a folder without asking when %s', async (_name, audiences) => {
    const user = userEvent.setup();
    renderView([item('a', 'unit')], nested, audiences, 'unit');
    await moveFolderInto(user, 'Math');
    expect(showConfirm).not.toHaveBeenCalled();
    expect(moveDistrictFolder).toHaveBeenCalledWith(
      'unit',
      'math',
      expect.anything()
    );
  });

  const failFolderMove = async (
    user: ReturnType<typeof userEvent.setup>,
    failedIds: string[]
  ) => {
    moveDistrictFolder.mockRejectedValue(new FolderAudienceError(failedIds));
    await user.click(
      screen.getAllByRole('button', { name: 'More actions' })[0]
    );
    await user.click(await screen.findByText('Move to folder'));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByText('Math'));
    return screen.findByRole('alert');
  };
  const twoFolders: FolderMap = {
    ...folders,
    math: { name: 'Math', parentId: null, order: 1 },
  };

  it('lists the items a failed save left behind and retries only those', async () => {
    const user = userEvent.setup();
    renderView([item('a', 'math'), item('b', 'math')], twoFolders, {}, 'sci');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const banner = await failFolderMove(user, ['a']);
    expect(
      within(banner).getByText("Access wasn't updated for 1 item.")
    ).toBeInTheDocument();
    expect(within(banner).getByText('Bank a')).toBeInTheDocument();
    expect(within(banner).queryByText('Bank b')).not.toBeInTheDocument();
    await user.click(within(banner).getByRole('button', { name: 'Try again' }));
    expect(repairDistrictFolderAudiences).toHaveBeenCalledWith(
      ['a'],
      expect.objectContaining({ uid: 'admin' })
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('adds new failures and drops items that now match their folder', async () => {
    const user = userEvent.setup();
    const props = (items: DistrictLibraryItem[]) => (
      <DistrictLibraryFolderView
        uid="admin"
        items={items}
        folders={twoFolders}
        audiences={{}}
        buildings={[]}
        buildingName={(id) => id}
        place="sci"
        onPlaceChange={vi.fn()}
        isBusy={() => false}
        replaceDisabled={false}
        onTogglePublished={vi.fn()}
        onReplace={vi.fn()}
        onRemove={vi.fn()}
        onError={vi.fn()}
      />
    );
    const both = [item('a', 'math'), item('b', 'math')];
    const { rerender } = render(props(both));
    await failFolderMove(user, ['a']);
    const banner = await failFolderMove(user, ['b']);
    expect(
      within(banner).getByText("Access wasn't updated for 2 items.")
    ).toBeInTheDocument();
    rerender(props([{ ...both[0], everyone: false }, both[1]]));
    expect(
      within(screen.getByRole('alert')).getByText(
        "Access wasn't updated for 1 item."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText('Bank a')).not.toBeInTheDocument();
  });

  it('shows five failed items and folds the rest behind a count', async () => {
    const user = userEvent.setup();
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    renderView(
      ids.map((id) => item(id, 'math')),
      twoFolders,
      {},
      'sci'
    );
    const banner = await failFolderMove(user, ids);
    expect(within(banner).getAllByRole('listitem')).toHaveLength(5);
    await user.click(within(banner).getByRole('button', { name: '2 more' }));
    expect(within(banner).getAllByRole('listitem')).toHaveLength(7);
    expect(
      within(banner).getByRole('button', { name: 'Show less' })
    ).toBeInTheDocument();
  });

  it('shows no access banner when items only differ from their folder', () => {
    renderView([item('a', 'sci')], folders, {
      sci: {
        everyone: false,
        targetBuildings: [],
        targetGrades: [],
        targetEmails: ['a@x.org'],
        gradeBuildings: [],
      },
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

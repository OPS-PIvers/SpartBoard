import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import {
  DashboardActionsContext,
  type DashboardActions,
} from '@/context/dashboardCanvasStore';
import type { LibraryFolder, LibraryFolderPlcSync, Plc } from '@/types';
import { useLibraryFolderShare } from './useLibraryFolderShare';
import type { FolderPlcShareAdapter } from './folderShare';

const lockHeld = { current: false };
const ownPlcs = { plcs: [] as Plc[], loading: false, error: null as unknown };
vi.mock('@/hooks/usePlcs', () => ({ usePlcs: () => ownPlcs }));
vi.mock('./folderSyncLock', () => ({
  withFolderSyncLock: async (
    _uid: string,
    _scope: string,
    run: () => Promise<unknown>
  ) => (lockHeld.current ? { ran: false } : { ran: true, value: await run() }),
}));
vi.mock('@/hooks/useViewAsOutward', () => ({
  useViewAsOutward: () => ({ active: false, locked: false }),
  VIEW_AS_WRITES: { sharePlc: '' },
}));

const plc = { id: 'p1', name: 'Grade 6 Math', members: {} } as unknown as Plc;
const folder = (
  id: string,
  extra: Partial<LibraryFolder> = {}
): LibraryFolder => ({
  id,
  name: id === 'f1' ? 'Unit 1' : id,
  parentId: null,
  order: 0,
  createdAt: 0,
  ...extra,
});

const makeAdapter = (
  shared: Map<string, number> = new Map()
): FolderPlcShareAdapter & {
  share: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
} => ({
  lockScope: 'test',
  plcs: [plc],
  items: [
    { id: 'a', title: 'A', folderId: 'f1', updatedAt: 10 },
    { id: 'b', title: 'B', folderId: 'f1', updatedAt: 99 },
    { id: 'c', title: 'C', folderId: null },
  ],
  loadShared: vi.fn(() => Promise.resolve(new Map(shared))),
  share: vi.fn(() => Promise.resolve([] as string[])),
  update: vi.fn(() => Promise.resolve([] as string[])),
});

const Harness: React.FC<{
  folders: LibraryFolder[];
  adapter: FolderPlcShareAdapter;
  setFolderPlcSync: (id: string, sync: LibraryFolderPlcSync[]) => Promise<void>;
}> = ({ folders, adapter, setFolderPlcSync }) => {
  const share = useLibraryFolderShare({ folders, adapter, setFolderPlcSync });
  return (
    <>
      {share.onShareFolder ? (
        <button onClick={() => share.onShareFolder?.(folders[0])}>open</button>
      ) : (
        <span>hidden</span>
      )}
      {share.dialog}
    </>
  );
};

const renderShare = (
  props: React.ComponentProps<typeof Harness>,
  signedIn = true
) => {
  const addToast = vi.fn();
  render(
    <AuthContext.Provider
      value={
        {
          user: signedIn ? { uid: 'u1' } : null,
        } as unknown as AuthContextType
      }
    >
      <DashboardActionsContext.Provider
        value={{ addToast } as unknown as DashboardActions}
      >
        <Harness {...props} />
      </DashboardActionsContext.Provider>
    </AuthContext.Provider>
  );
  return { addToast };
};

afterEach(() => {
  vi.useRealTimers();
  lockHeld.current = false;
  ownPlcs.loading = false;
});

describe('useLibraryFolderShare', () => {
  it('hides the menu item while signed out', () => {
    renderShare(
      {
        folders: [folder('f1')],
        adapter: makeAdapter(),
        setFolderPlcSync: vi.fn(() => Promise.resolve()),
      },
      false
    );
    expect(screen.getByText('hidden')).toBeTruthy();
  });

  it('Copy shares the unshared items in the folder and leaves Sync off', async () => {
    const adapter = makeAdapter(new Map([['a', 50]]));
    const setFolderPlcSync = vi.fn(() => Promise.resolve());
    const { addToast } = renderShare({
      folders: [folder('f1')],
      adapter,
      setFolderPlcSync,
    });
    fireEvent.click(screen.getByText('open'));
    expect(
      screen.getByText('Shares the 2 items in this folder now.')
    ).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Share' }));
      await Promise.resolve();
    });
    expect(adapter.share).toHaveBeenCalledWith(['b'], plc);
    expect(adapter.update).not.toHaveBeenCalled();
    expect(setFolderPlcSync).not.toHaveBeenCalled();
    expect(addToast).toHaveBeenCalledWith(
      'Shared 1 item with Grade 6 Math.',
      'success'
    );
  });

  it('Sync turns sync on and pushes newer edits', async () => {
    const adapter = makeAdapter(new Map([['a', 5]]));
    const setFolderPlcSync = vi.fn(() => Promise.resolve());
    renderShare({ folders: [folder('f1')], adapter, setFolderPlcSync });
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(screen.getByRole('radio', { name: 'Sync' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Share' }));
      await Promise.resolve();
    });
    expect(adapter.share).toHaveBeenCalledWith(['b'], plc);
    expect(adapter.update).toHaveBeenCalledWith(['a'], plc);
    expect(setFolderPlcSync).toHaveBeenCalledWith('f1', [
      expect.objectContaining({ plcId: 'p1' }),
    ]);
  });

  it('shares items filed later in a synced folder', async () => {
    vi.useFakeTimers();
    const adapter = makeAdapter(new Map([['a', 50]]));
    renderShare({
      folders: [folder('f1', { plcSync: [{ plcId: 'p1', since: 1 }] })],
      adapter,
      setFolderPlcSync: vi.fn(() => Promise.resolve()),
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(adapter.share).toHaveBeenCalledWith(['b'], plc);
  });

  it('Stop syncing clears the PLC from the folder', async () => {
    const setFolderPlcSync = vi.fn(() => Promise.resolve());
    renderShare({
      folders: [folder('f1', { plcSync: [{ plcId: 'p1', since: 1 }] })],
      adapter: makeAdapter(
        new Map([
          ['a', 50],
          ['b', 200],
        ])
      ),
      setFolderPlcSync,
    });
    fireEvent.click(screen.getByText('open'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop syncing' }));
      await Promise.resolve();
    });
    expect(setFolderPlcSync).toHaveBeenCalledWith('f1', []);
  });

  it('says which items a sync could not share, once', async () => {
    vi.useFakeTimers();
    const adapter = makeAdapter(new Map([['a', 50]]));
    adapter.share.mockResolvedValue(['b']);
    const { addToast } = renderShare({
      folders: [folder('f1', { plcSync: [{ plcId: 'p1', since: 1 }] })],
      adapter,
      setFolderPlcSync: vi.fn(() => Promise.resolve()),
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(addToast.mock.calls).toEqual([
      ['Could not share B. Try again.', 'error'],
    ]);
  });

  it('waits for another tab to finish syncing, then runs', async () => {
    vi.useFakeTimers();
    lockHeld.current = true;
    const adapter = makeAdapter(new Map([['a', 50]]));
    renderShare({
      folders: [folder('f1', { plcSync: [{ plcId: 'p1', since: 1 }] })],
      adapter,
      setFolderPlcSync: vi.fn(() => Promise.resolve()),
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(adapter.share).not.toHaveBeenCalled();
    lockHeld.current = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16_000);
    });
    expect(adapter.share).toHaveBeenCalledWith(['b'], plc);
  });

  it('stops syncing with a PLC the teacher left', async () => {
    const setFolderPlcSync = vi.fn(() => Promise.resolve());
    const adapter = { ...makeAdapter(), plcs: [] };
    renderShare({
      folders: [folder('f1', { plcSync: [{ plcId: 'gone', since: 1 }] })],
      adapter,
      setFolderPlcSync,
    });
    fireEvent.click(screen.getByText('open'));
    expect(screen.getByText('A PLC you left')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop syncing' }));
      await Promise.resolve();
    });
    expect(setFolderPlcSync).toHaveBeenCalledWith('f1', []);
  });

  it('offers only Stop syncing when the teacher is in no PLC', () => {
    renderShare({
      folders: [folder('f1', { plcSync: [{ plcId: 'gone', since: 1 }] })],
      adapter: { ...makeAdapter(), plcs: [] },
      setFolderPlcSync: vi.fn(() => Promise.resolve()),
    });
    fireEvent.click(screen.getByText('open'));
    expect(screen.getByRole('button', { name: 'Stop syncing' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Sync' })).toBeNull();
  });

  it('does not preselect a left PLC for a teacher in two PLCs', () => {
    const adapter = {
      ...makeAdapter(),
      plcs: [plc, { ...plc, id: 'p2', name: 'Grade 6 Science' }],
    };
    renderShare({
      folders: [folder('f1', { plcSync: [{ plcId: 'gone', since: 1 }] })],
      adapter,
      setFolderPlcSync: vi.fn(() => Promise.resolve()),
    });
    fireEvent.click(screen.getByText('open'));
    expect(screen.getByText('A PLC you left')).toBeTruthy();
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Share' }).disabled
    ).toBe(true);
  });

  it('names no left PLC until the PLC list has loaded', () => {
    ownPlcs.loading = true;
    renderShare({
      folders: [folder('f1', { plcSync: [{ plcId: 'gone', since: 1 }] })],
      adapter: { ...makeAdapter(), plcs: [] },
      setFolderPlcSync: vi.fn(() => Promise.resolve()),
    });
    fireEvent.click(screen.getByText('open'));
    expect(screen.queryByText('A PLC you left')).toBeNull();
  });

  it('says once per PLC that a sync pass failed, without the raw error', async () => {
    vi.useFakeTimers();
    const adapter = makeAdapter();
    adapter.loadShared = vi.fn(() =>
      Promise.reject(new Error('Missing or insufficient permissions.'))
    );
    const props = {
      folders: [folder('f1', { plcSync: [{ plcId: 'p1', since: 1 }] })],
      adapter,
      setFolderPlcSync: vi.fn(() => Promise.resolve()),
    };
    const { addToast } = renderShare(props);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(addToast.mock.calls).toEqual([
      ['Could not share A, B. Try again.', 'error'],
    ]);
  });
});

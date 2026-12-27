import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MiniAppItem } from '@/types';
import { useMiniAppLibrary } from './useMiniAppLibrary';

const mocks = vi.hoisted(() => ({
  slim: false,
  loadHtml: vi.fn((_file: unknown) => Promise.resolve('<p>drive</p>')),
  showConfirm: vi.fn((_message: string, _options?: unknown) =>
    Promise.resolve(false)
  ),
}));
vi.mock('@/utils/miniAppHtmlFile', async (load) => ({
  ...(await load()),
  loadMiniAppHtml: mocks.loadHtml,
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'u1' } }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: mocks.showConfirm }),
}));
vi.mock('@/hooks/useFolders', () => ({
  useFolders: () => ({ folders: [], moveItem: vi.fn() }),
}));
vi.mock('@/hooks/useMiniAppHtmlStore', () => ({
  useMiniAppHtmlStore: () => vi.fn(),
}));
vi.mock('@/hooks/useMiniAppSlimCopies', () => ({
  useMiniAppSlimCopies: () => mocks.slim,
}));

const app = (id: string): MiniAppItem => ({
  id,
  title: `App ${id}`,
  html: '<p>x</p>',
  createdAt: 1,
});

const messageFor = async (apps: MiniAppItem[]) => {
  const { result } = renderHook(() =>
    useMiniAppLibrary({ library: apps, realLibrary: apps, addToast: vi.fn() })
  );
  await act(async () => {
    await result.current.appDelete.deleteMany(apps);
  });
  return mocks.showConfirm.mock.calls[0]?.[0];
};

describe('deleting a Mini App from the library', () => {
  beforeEach(() => mocks.showConfirm.mockClear());

  it('warns about boards when boards run the library copy', async () => {
    mocks.slim = true;
    expect(await messageFor([app('a')])).toBe(
      'Boards that use this app may stop running it. This cannot be undone.'
    );
    mocks.showConfirm.mockClear();
    expect(await messageFor([app('a'), app('b')])).toBe(
      'Boards that use these apps may stop running them. This cannot be undone.'
    );
  });

  it('says nothing about boards when each board keeps its own copy', async () => {
    mocks.slim = false;
    expect(await messageFor([app('a')])).toBe('This cannot be undone.');
  });
});

describe('exporting the Mini App library', () => {
  const driveApp: MiniAppItem = {
    ...app('big'),
    html: '',
    htmlFile: { driveFileId: 'f', bytes: 2_000_000 },
  };

  const exportOne = async () => {
    const addToast = vi.fn();
    let blob: Blob | null = null;
    URL.createObjectURL = vi.fn((b: Blob) => {
      blob = b;
      return 'blob:x';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
      () => undefined
    );
    const { result } = renderHook(() =>
      useMiniAppLibrary({
        library: [driveApp],
        realLibrary: [driveApp],
        addToast,
      })
    );
    act(() => result.current.exportLibrary());
    await waitFor(() => expect(addToast).toHaveBeenCalled());
    const saved = JSON.parse(
      await (blob as unknown as Blob).text()
    ) as MiniAppItem[];
    return { addToast, saved };
  };

  it('puts the code of Drive-stored apps in the file', async () => {
    const { addToast, saved } = await exportOne();
    expect(saved[0]?.html).toBe('<p>drive</p>');
    expect(saved[0]).not.toHaveProperty('htmlFile');
    expect(addToast).toHaveBeenCalledWith(
      'Library exported successfully',
      'success'
    );
  });

  it('names the apps whose code could not be downloaded', async () => {
    mocks.loadHtml.mockRejectedValueOnce(new Error('offline'));
    const { addToast } = await exportOne();
    expect(addToast).toHaveBeenCalledWith(
      'Library exported without the code for: App big.',
      'error'
    );
  });
});

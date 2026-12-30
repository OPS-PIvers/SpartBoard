import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  GoogleDriveService,
  uploadTimeoutMs,
} from '@/utils/googleDriveService';
import { Dashboard } from '@/types';
import {
  __resetDriveAuthErrorsForTests,
  setDriveAuthErrorHandler,
} from '@/utils/driveAuthErrors';
import { resetDriveRequestStateForTests } from '@/utils/driveRequest';

const mockFetch = (
  response: Partial<Response> | Promise<Partial<Response>>
) => {
  return vi.spyOn(global, 'fetch').mockImplementation(async () => {
    const resolvedResponse = await Promise.resolve(response);
    return {
      ok: true,
      json: () => Promise.resolve({}),
      text: () => Promise.resolve(''),
      blob: () => Promise.resolve(new Blob()),
      headers: new Headers(),
      ...resolvedResponse,
    } as Response;
  });
};

const forbiddenBody = (reason: string) => ({
  error: { errors: [{ reason }] },
});

describe('GoogleDriveService', () => {
  let service: GoogleDriveService;
  const accessToken = 'mock-access-token';

  beforeEach(() => {
    service = new GoogleDriveService(accessToken);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('fetchWithRetry (401 auto-refresh)', () => {
    it('should retry with a new token after a 401 when onTokenExpire is provided', async () => {
      const newToken = 'refreshed-token';
      const onTokenExpire = vi.fn().mockResolvedValue(newToken);
      const retryService = new GoogleDriveService(accessToken, onTokenExpire);

      const mockFiles = [{ id: '1', name: 'file1' }];
      vi.spyOn(global, 'fetch')
        // First call → 401
        .mockResolvedValueOnce({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
        } as Response)
        // Retry call → 200 with data
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: mockFiles }),
        } as Response);

      const files = await retryService.listFiles();

      expect(onTokenExpire).toHaveBeenCalledTimes(1);
      expect(files).toEqual(mockFiles);
    });

    it('should propagate 401 as a thrown error when no onTokenExpire is provided', async () => {
      vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
      } as Response);

      await expect(service.listFiles()).rejects.toThrow(
        'Google Drive access expired. Please sign in again.'
      );
    });
  });

  describe('listFiles', () => {
    it('should list files with correct query params', async () => {
      const mockFiles = [{ id: '1', name: 'file1' }];
      const fetchSpy = mockFetch({
        json: () => Promise.resolve({ files: mockFiles }),
      });

      const files = await service.listFiles("name = 'test'");

      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('https://www.googleapis.com/drive/v3/files'),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${accessToken}`,
          }),
        })
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('q=name+%3D+%27test%27'),
        expect.anything()
      );
      expect(files).toEqual(mockFiles);
    });

    it('should handle generic errors', async () => {
      mockFetch({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      });

      await expect(service.listFiles()).rejects.toThrow(
        'Failed to list Drive files: Internal Server Error (500)'
      );
    });
  });

  describe('findFolder', () => {
    it('should generate correct query for folder by name', async () => {
      const fetchSpy = mockFetch({
        json: () => Promise.resolve({ files: [] }),
      });

      await service.findFolder('MyFolder');

      const [urlStr] = fetchSpy.mock.calls[0];
      const url = new URL(urlStr as string);
      const q = url.searchParams.get('q') ?? '';

      expect(q).toContain("name = 'MyFolder'");
      expect(q).toContain("mimeType = 'application/vnd.google-apps.folder'");
      expect(q).toContain('trashed = false');
      expect(
        (fetchSpy.mock.calls[0][1] as RequestInit)?.headers as Record<
          string,
          string
        >
      ).toMatchObject({ Authorization: `Bearer ${accessToken}` });
    });

    it('should generate correct query with parentId', async () => {
      const fetchSpy = mockFetch({
        json: () => Promise.resolve({ files: [] }),
      });

      await service.findFolder('MyFolder', 'parent123');

      const [urlStr] = fetchSpy.mock.calls[0];
      const url = new URL(urlStr as string);
      const q = url.searchParams.get('q') ?? '';

      expect(q).toContain("name = 'MyFolder'");
      expect(q).toContain("mimeType = 'application/vnd.google-apps.folder'");
      expect(q).toContain('trashed = false');
      expect(q).toContain("'parent123' in parents");
    });

    it('escapes quotes and backslashes in folder name and parentId', async () => {
      const fetchSpy = mockFetch({
        json: () => Promise.resolve({ files: [] }),
      });

      await service.findFolder("x' or name contains '\\", "p'1");

      const q =
        new URL(fetchSpy.mock.calls[0][0] as string).searchParams.get('q') ??
        '';
      expect(q).toContain("name = 'x\\' or name contains \\'\\\\'");
      expect(q).toContain("'p\\'1' in parents");
    });

    it('should return folder ID if found', async () => {
      mockFetch({
        json: () =>
          Promise.resolve({ files: [{ id: 'folder-id', name: 'MyFolder' }] }),
      });

      const folderId = await service.findFolder('MyFolder');
      expect(folderId).toBe('folder-id');
    });

    it('should return null if not found', async () => {
      mockFetch({
        json: () => Promise.resolve({ files: [] }),
      });

      const folderId = await service.findFolder('NonExistentFolder');
      expect(folderId).toBeNull();
    });
  });

  describe('getOrCreateFolder', () => {
    it('should return existing folder ID if found', async () => {
      const mockFolder = { id: 'folder-1', name: 'TestFolder' };
      const fetchSpy = mockFetch({
        json: () => Promise.resolve({ files: [mockFolder] }),
      });

      const folderId = await service.getOrCreateFolder('TestFolder');

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(folderId).toBe(mockFolder.id);
    });

    it('should create folder if not found', async () => {
      const fetchSpy = vi
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [] }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({ id: 'new-folder-id', name: 'TestFolder' }),
        } as Response);

      const folderId = await service.getOrCreateFolder('TestFolder');

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy).toHaveBeenLastCalledWith(
        'https://www.googleapis.com/drive/v3/files',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            name: 'TestFolder',
            mimeType: 'application/vnd.google-apps.folder',
          }),
        })
      );
      expect(folderId).toBe('new-folder-id');
    });
  });

  describe('uploadFile', () => {
    it('should upload file correctly', async () => {
      const mockAppFolder = { id: 'app-folder-id' };
      const mockMiscFolder = { id: 'misc-folder-id' };
      const mockFile = { id: 'file-id', webViewLink: 'link' };

      const fetchSpy = vi
        .spyOn(global, 'fetch')
        // 1. getAppFolder -> listFiles
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [mockAppFolder] }),
        } as Response)
        // 2. getFolderPath -> listFiles for Misc
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [mockMiscFolder] }),
        } as Response)
        // 3. create metadata
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ id: 'file-id' }),
        } as Response)
        // 4. upload content
        .mockResolvedValueOnce({
          ok: true,
        } as Response)
        // 5. get details
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve(mockFile),
        } as Response);

      const file = new Blob(['test content'], { type: 'text/plain' });
      const result = await service.uploadFile(file, 'test.txt');

      expect(result).toEqual(mockFile);
      expect(fetchSpy).toHaveBeenCalledTimes(5);
    });

    it('stamps a fixed created and modified time when asked', async () => {
      const ok = (body: unknown) =>
        ({ ok: true, json: () => Promise.resolve(body) }) as Response;
      const fetchSpy = vi
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(ok({ files: [{ id: 'app-folder-id' }] }))
        .mockResolvedValueOnce(ok({ files: [{ id: 'misc-folder-id' }] }))
        .mockResolvedValueOnce(ok({ id: 'file-id' }))
        .mockResolvedValueOnce(ok({}))
        .mockResolvedValueOnce(ok({}))
        .mockResolvedValueOnce(ok({ id: 'file-id' }));
      const fixedTime = '2020-01-01T00:00:00.000Z';
      await service.uploadFile(
        new Blob(['x'], { type: 'image/png' }),
        'a.png',
        'Misc',
        undefined,
        { fixedTime }
      );
      const bodies = fetchSpy.mock.calls.map(([, init]): unknown =>
        typeof init?.body === 'string' ? JSON.parse(init.body) : null
      );
      expect(bodies[2]).toMatchObject({
        createdTime: fixedTime,
        modifiedTime: fixedTime,
      });
      expect(bodies[4]).toEqual({ modifiedTime: fixedTime });
      expect(fetchSpy).toHaveBeenCalledTimes(6);
    });
  });

  describe('uploadFile body upload', () => {
    const MB = 1024 * 1024;
    const reply = (body: unknown, ok = true, status = 200) =>
      ({
        ok,
        status,
        json: () => Promise.resolve(body),
        text: () => Promise.resolve(''),
        clone() {
          return this;
        },
      }) as unknown as Response;
    const drive = (
      patch: (init: RequestInit) => Promise<Response>,
      details: () => Response = () => reply({ id: 'new-file', name: 'a.bin' })
    ) =>
      vi.spyOn(global, 'fetch').mockImplementation((input, init) => {
        const url = input instanceof Request ? input.url : input.toString();
        if (init?.method === 'PATCH') return patch(init);
        if (init?.method === 'DELETE') return Promise.resolve(reply({}));
        if (init?.method === 'POST') {
          return Promise.resolve(reply({ id: 'new-file' }));
        }
        return Promise.resolve(
          url.includes('fields=id,name,mimeType')
            ? details()
            : reply({ files: [{ id: 'folder' }] })
        );
      });
    const deletes = (spy: ReturnType<typeof drive>) =>
      spy.mock.calls
        .filter(([, init]) => init?.method === 'DELETE')
        .map(([url]) => (url instanceof Request ? url.url : url.toString()));

    it('scales the timeout with the size', () => {
      expect(uploadTimeoutMs(0)).toBe(15_000);
      expect(uploadTimeoutMs(MB)).toBeGreaterThan(15_000);
      expect(uploadTimeoutMs(10 * MB)).toBe(5 * 60_000);
      const max = uploadTimeoutMs(200 * MB);
      expect(max).toBeGreaterThan((200 * MB * 8 * 1000) / 2_000_000);
      expect(max).toBeLessThan(15 * 60_000);
    });

    it('waits past 15 s, then removes only the file it created', async () => {
      vi.useFakeTimers();
      try {
        const spy = drive(
          (init) =>
            new Promise((_, reject) => {
              init.signal?.addEventListener('abort', () =>
                reject(new DOMException('aborted', 'AbortError'))
              );
            })
        );
        const blob = new Blob([new Uint8Array(3 * MB)]);
        const outcome = expect(
          service.uploadFile(blob, 'a.bin')
        ).rejects.toThrow('timed out');
        await vi.advanceTimersByTimeAsync(20_000);
        expect(deletes(spy)).toEqual([]);
        await vi.advanceTimersByTimeAsync(10_000);
        await outcome;
        expect(deletes(spy)).toEqual([
          'https://www.googleapis.com/drive/v3/files/new-file',
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps the upload error when the cleanup also fails', async () => {
      const spy = drive(() => Promise.resolve(reply({}, false, 400)));
      const original = spy.getMockImplementation();
      spy.mockImplementation((input, init) =>
        init?.method === 'DELETE'
          ? Promise.reject(new Error('offline'))
          : (original?.(input, init) ?? Promise.resolve(reply({})))
      );
      await expect(
        service.uploadFile(new Blob(['x']), 'a.bin')
      ).rejects.toThrow('Failed to upload file content to Drive');
    });

    it('retries a server error once from 10 MB', async () => {
      resetDriveRequestStateForTests();
      const patch = vi.fn(() => Promise.resolve(reply({}, false, 500)));
      drive(patch);
      await expect(
        service.uploadFile(new Blob([new Uint8Array(10 * MB)]), 'a.bin')
      ).rejects.toThrow('Failed to upload file content to Drive');
      expect(patch).toHaveBeenCalledTimes(2);
    });

    it('returns the created file when the details request fails', async () => {
      const spy = drive(
        () => Promise.resolve(reply({})),
        () => reply({ error: {} }, false, 404)
      );
      await expect(
        service.uploadFile(new Blob(['x']), 'a.bin')
      ).resolves.toEqual({ id: 'new-file', name: 'a.bin' });
      expect(deletes(spy)).toEqual([]);
    });
  });

  describe('exportDashboard', () => {
    const mockDashboard: Dashboard = {
      id: 'd1',
      name: 'Test Dash',
      widgets: [],
      createdAt: 123,
      background: 'bg-1',
    };

    it('should update existing file by ID', async () => {
      const dashboardWithId = { ...mockDashboard, driveFileId: 'existing-id' };

      const fetchSpy = vi
        .spyOn(global, 'fetch')
        // 1. getAppFolder -> listFiles
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [{ id: 'app-folder' }] }),
        } as Response)
        // 2. getFolderPath -> listFiles for Dashboards
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [{ id: 'dashboards-folder' }] }),
        } as Response)
        // 3. list permissions (private already)
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({ permissions: [{ id: 'o', type: 'user' }] }),
        } as Response)
        // 4. update content (PATCH)
        .mockResolvedValueOnce({
          ok: true,
        } as Response);

      const fileId = await service.exportDashboard(dashboardWithId);

      expect(fileId).toBe('existing-id');
      expect(fetchSpy).toHaveBeenLastCalledWith(
        expect.stringContaining('/files/existing-id'),
        expect.objectContaining({ method: 'PATCH' })
      );
    });

    it('revokes a domain grant on the backup before writing names to it', async () => {
      const fetchSpy = vi
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [{ id: 'app-folder' }] }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [{ id: 'dashboards-folder' }] }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              permissions: [
                { id: 'owner', type: 'user', role: 'owner' },
                { id: 'dom', type: 'domain', role: 'reader' },
                { id: 'any', type: 'anyone', role: 'reader' },
              ],
            }),
        } as Response)
        .mockResolvedValueOnce({ ok: true } as Response)
        .mockResolvedValueOnce({ ok: true } as Response)
        .mockResolvedValueOnce({ ok: true } as Response);

      await service.exportDashboard({
        ...mockDashboard,
        driveFileId: 'shared-id',
      });

      const calls = fetchSpy.mock.calls.map(
        ([url, init]) => `${init?.method ?? 'GET'} ${url as string}`
      );
      expect(calls.slice(3)).toEqual([
        expect.stringMatching(
          /^DELETE .*\/files\/shared-id\/permissions\/dom(\?.*)?$/
        ),
        expect.stringMatching(
          /^DELETE .*\/files\/shared-id\/permissions\/any(\?.*)?$/
        ),
        expect.stringMatching(/^PATCH .*\/files\/shared-id\?uploadType=media$/),
      ]);
    });

    it('does not mark a backup private when a grant cannot be revoked', async () => {
      vi.spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({ permissions: [{ id: 'dom', type: 'domain' }] }),
        } as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 403,
          json: () => Promise.resolve(forbiddenBody('cannotDeletePermission')),
        } as Response);

      __resetDriveAuthErrorsForTests();
      const reconnectPrompt = vi.fn();
      setDriveAuthErrorHandler(reconnectPrompt);
      try {
        await expect(service.keepBackupPrivate('stuck-id')).rejects.toThrow(
          'stays unsaved'
        );
        expect(reconnectPrompt).not.toHaveBeenCalled();
        const calls = vi.mocked(global.fetch).mock.calls.length;
        await expect(service.keepBackupPrivate('stuck-id')).rejects.toThrow(
          'stays unsaved'
        );
        expect(vi.mocked(global.fetch).mock.calls.length).toBe(calls);
        vi.mocked(global.fetch).mockResolvedValue({
          ok: true,
          json: () => Promise.resolve({ files: [{ id: 'folder' }] }),
        } as Response);
        await expect(
          service.exportDashboard({ ...mockDashboard, driveFileId: 'stuck-id' })
        ).rejects.toThrow('stays unsaved');
        const urls = vi
          .mocked(global.fetch)
          .mock.calls.slice(calls)
          .map(([url]) => decodeURIComponent(url as string));
        expect(urls.some((u) => u.includes('.spart'))).toBe(false);
      } finally {
        __resetDriveAuthErrorsForTests();
      }
    });

    it('treats a refused permission list as a shared backup, without a Reconnect prompt', async () => {
      __resetDriveAuthErrorsForTests();
      const reconnectPrompt = vi.fn();
      setDriveAuthErrorHandler(reconnectPrompt);
      vi.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: () =>
          Promise.resolve(forbiddenBody('insufficientFilePermissions')),
      } as Response);
      try {
        await expect(service.keepBackupPrivate('no-list-id')).rejects.toThrow(
          'stays unsaved'
        );
        expect(reconnectPrompt).not.toHaveBeenCalled();
      } finally {
        __resetDriveAuthErrorsForTests();
      }
    });

    it('does not create a new file for a renamed board after a non-rate-limit 403', async () => {
      const fetchSpy = vi
        .spyOn(global, 'fetch')
        .mockResolvedValue({
          ok: true,
          json: () => Promise.resolve({ files: [{ id: 'folder' }] }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [{ id: 'folder' }] }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [{ id: 'dashboards' }] }),
        } as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 403,
          json: () =>
            Promise.resolve(forbiddenBody('insufficientFilePermissions')),
        } as Response);
      await expect(
        service.exportDashboard({
          ...mockDashboard,
          name: 'Renamed board',
          driveFileId: 'renamed-id',
        })
      ).rejects.toThrow('stays unsaved');
      const posts = fetchSpy.mock.calls.filter(
        ([url, init]) =>
          init?.method === 'POST' && (url as string).includes('/files')
      );
      expect(
        posts.some(([, i]) =>
          (i?.body as string | undefined)?.includes('Renamed')
        )
      ).toBe(false);
    });

    it('treats a rate-limit 403 as transient, not a stuck backup', async () => {
      __resetDriveAuthErrorsForTests();
      const reconnectPrompt = vi.fn();
      setDriveAuthErrorHandler(reconnectPrompt);
      vi.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: () => Promise.resolve(forbiddenBody('userRateLimitExceeded')),
      } as Response);
      try {
        const err: unknown = await service
          .keepBackupPrivate('rate-limited-id')
          .catch((e: unknown) => e);
        expect(err).toBeInstanceOf(Error);
        expect((err as Error).message).not.toContain('stays unsaved');
        expect(reconnectPrompt).not.toHaveBeenCalled();
        vi.mocked(global.fetch).mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ permissions: [] }),
        } as Response);
        await expect(
          service.keepBackupPrivate('rate-limited-id')
        ).resolves.toBeUndefined();
      } finally {
        __resetDriveAuthErrorsForTests();
      }
    });

    it('should create new file if ID not present and name not found', async () => {
      const fetchSpy = vi
        .spyOn(global, 'fetch')
        // 1. getAppFolder -> listFiles
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [{ id: 'app-folder' }] }),
        } as Response)
        // 2. getFolderPath -> listFiles for Dashboards
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [{ id: 'dashboards-folder' }] }),
        } as Response)
        // 3. search by name (returns empty)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [] }),
        } as Response)
        // 4. create metadata
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ id: 'new-file-id' }),
        } as Response)
        // 5. upload content
        .mockResolvedValueOnce({
          ok: true,
        } as Response);

      const fileId = await service.exportDashboard(mockDashboard);

      expect(fileId).toBe('new-file-id');
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://www.googleapis.com/drive/v3/files',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"name":"Test Dash.spart"'),
        })
      );
    });
  });

  describe('exportDashboard with same-named boards', () => {
    const boardOf = (id: string): Dashboard => ({
      id,
      name: 'Math',
      widgets: [],
      createdAt: 1,
      background: 'bg-1',
    });

    const fakeDrive = (seed: Record<string, string> = {}) => {
      const files = new Map(
        Object.entries(seed).map(([id, content]) => [
          id,
          { name: 'Math.spart', content },
        ])
      );
      const faults: {
        upload?: boolean;
        read?: 'status' | 'body';
      } = {};
      const reply = (body: unknown) =>
        ({ ok: true, json: () => Promise.resolve(body) }) as Response;
      const media = (content: string) =>
        ({
          ok: faults.read !== 'status',
          status: faults.read === 'status' ? 500 : 200,
          text: () =>
            faults.read === 'body'
              ? Promise.reject(new TypeError('network'))
              : Promise.resolve(content),
        }) as Response;
      vi.spyOn(global, 'fetch').mockImplementation((input, init) => {
        const url = new URL(input as string);
        const method = init?.method ?? 'GET';
        const id = url.pathname.split('/files/')[1]?.split('/')[0];
        const file = files.get(id ?? '');
        if (url.pathname.endsWith('/permissions'))
          return Promise.resolve(reply({ permissions: [] }));
        if (method === 'GET' && file)
          return Promise.resolve(media(file.content));
        if (method === 'GET') {
          const q = url.searchParams.get('q') ?? '';
          if (!q.includes('.spart'))
            return Promise.resolve(reply({ files: [{ id: 'folder' }] }));
          return Promise.resolve(
            reply({
              files: [...files].map(([fileId, f]) => ({
                id: fileId,
                name: f.name,
              })),
            })
          );
        }
        if (method === 'POST') {
          const created = `file-${files.size + 1}`;
          files.set(created, { name: 'Math.spart', content: '' });
          return Promise.resolve(reply({ id: created }));
        }
        if (file && url.pathname.startsWith('/upload/')) {
          if (faults.upload)
            return Promise.resolve({
              ok: false,
              status: 400,
              text: () => Promise.resolve(''),
            } as Response);
          file.content = init?.body as string;
        }
        return Promise.resolve(reply({}));
      });
      const owner = (fileId: string) =>
        (JSON.parse(files.get(fileId)?.content ?? 'null') as Dashboard | null)
          ?.id;
      return { files, owner, faults };
    };

    it('gives each board its own backup file', async () => {
      const drive = fakeDrive();
      const first = await service.exportDashboard(boardOf('a'));
      const second = await service.exportDashboard(boardOf('b'));

      expect(second).not.toBe(first);
      expect(drive.owner(first)).toBe('a');
      expect(drive.owner(second)).toBe('b');
    });

    it('still updates the backup an existing board already has', async () => {
      const drive = fakeDrive({
        other: JSON.stringify(boardOf('b')),
        mine: JSON.stringify(boardOf('a')),
      });
      const fileId = await service.exportDashboard(boardOf('a'));

      expect(fileId).toBe('mine');
      expect(drive.files.size).toBe(2);
      expect(drive.owner('other')).toBe('b');
    });

    it('reuses the empty file a failed upload left behind', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const drive = fakeDrive();
      drive.faults.upload = true;
      for (let attempt = 0; attempt < 4; attempt++) {
        await expect(service.exportDashboard(boardOf('a'))).rejects.toThrow();
      }
      drive.faults.upload = false;
      const fileId = await service.exportDashboard(boardOf('a'));

      expect(drive.files.size).toBe(1);
      expect(drive.owner(fileId)).toBe('a');
    });

    it('leaves a failed upload of one board to that board', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const drive = fakeDrive();
      drive.faults.upload = true;
      await expect(service.exportDashboard(boardOf('a'))).rejects.toThrow();
      drive.faults.upload = false;
      const other = await service.exportDashboard(boardOf('b'));
      const mine = await service.exportDashboard(boardOf('a'));

      expect(mine).not.toBe(other);
      expect(drive.files.size).toBe(2);
    });

    it('never writes over a file it cannot parse', async () => {
      const drive = fakeDrive({ damaged: '{"id":' });
      const fileId = await service.exportDashboard(boardOf('a'));

      expect(fileId).not.toBe('damaged');
      expect(drive.files.get('damaged')?.content).toBe('{"id":');
    });

    it.each(['status', 'body'] as const)(
      'creates nothing when the %s of a same-named file cannot be read',
      async (failure) => {
        const drive = fakeDrive({ mine: JSON.stringify(boardOf('a')) });
        drive.faults.read = failure;

        await expect(service.exportDashboard(boardOf('a'))).rejects.toThrow();
        expect(drive.files.size).toBe(1);
      }
    );
  });

  describe('exportDashboard name injection', () => {
    it('escapes the board name and ignores search hits with a different name', async () => {
      const fetchSpy = vi
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [{ id: 'app-folder' }] }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ files: [{ id: 'dashboards-folder' }] }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              files: [{ id: 'victim-file', name: 'Other Board.spart' }],
            }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ id: 'new-file-id' }),
        } as Response)
        .mockResolvedValueOnce({ ok: true } as Response);

      const fileId = await service.exportDashboard({
        id: 'd2',
        name: "a' or name contains '",
        widgets: [],
        createdAt: 1,
        background: 'bg-1',
      });

      expect(fileId).toBe('new-file-id');
      const q =
        new URL(fetchSpy.mock.calls[2][0] as string).searchParams.get('q') ??
        '';
      expect(q).toContain("name = 'a\\' or name contains \\'.spart'");
      expect(
        fetchSpy.mock.calls.some(([u]) => (u as string).includes('victim-file'))
      ).toBe(false);
    });
  });

  describe('importDashboard', () => {
    it('should fetch and return dashboard JSON', async () => {
      const mockData = { id: 'd1', name: 'Imported' };
      const fetchSpy = mockFetch({
        json: () => Promise.resolve(mockData),
      });

      const result = await service.importDashboard('file-id');

      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/files/file-id?alt=media'),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${accessToken}`,
          }),
        })
      );
      expect(result).toEqual(mockData);
    });
  });

  describe('deleteFile', () => {
    it('should send DELETE request', async () => {
      const fetchSpy = mockFetch({ ok: true });

      await service.deleteFile('file-id');

      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/files/file-id'),
        expect.objectContaining({ method: 'DELETE' })
      );
    });

    it('should ignore 404 (already deleted)', async () => {
      mockFetch({ ok: false, status: 404 });
      await expect(service.deleteFile('file-id')).resolves.not.toThrow();
    });
  });

  describe('makePublic', () => {
    it('should share with domain when a non-consumer domain is provided', async () => {
      const fetchSpy = mockFetch({ ok: true });
      await service.makePublic('file-id', 'school.edu');
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/permissions'),
        expect.objectContaining({
          body: JSON.stringify({
            role: 'reader',
            type: 'domain',
            domain: 'school.edu',
          }),
        })
      );
    });

    it('should fall back to anyone-with-link for consumer domains', async () => {
      const fetchSpy = mockFetch({ ok: true });
      await service.makePublic('file-id', 'gmail.com');
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/permissions'),
        expect.objectContaining({
          body: JSON.stringify({ role: 'reader', type: 'anyone' }),
        })
      );
    });

    it('should fall back to anyone-with-link when no domain is provided', async () => {
      const fetchSpy = mockFetch({ ok: true });
      await service.makePublic('file-id');
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/permissions'),
        expect.objectContaining({
          body: JSON.stringify({ role: 'reader', type: 'anyone' }),
        })
      );
    });
  });

  describe('updateFileContent', () => {
    it('should perform a network request to update file content', async () => {
      const fetchSpy = mockFetch({ ok: true });
      const blob = new Blob(['updated content'], { type: 'text/plain' });
      await service.updateFileContent('file-id', blob);
      expect(fetchSpy).toHaveBeenCalled();
    });
  });

  describe('downloadFile', () => {
    it('should fetch and return file blob', async () => {
      const expectedBlob = new Blob(['file content'], { type: 'text/plain' });
      const fetchSpy = mockFetch({
        blob: () => Promise.resolve(expectedBlob),
      });
      const result = await service.downloadFile('file-id');
      expect(fetchSpy).toHaveBeenCalled();
      expect(result).toBeInstanceOf(Blob);
      expect(result).toBe(expectedBlob);
    });
  });

  describe('getFileMetadata', () => {
    it('should fetch file metadata correctly', async () => {
      const mockMetadata = {
        id: 'file-123',
        name: 'Test Doc',
        mimeType: 'application/vnd.google-apps.document',
      };
      const fetchSpy = mockFetch({
        json: () => Promise.resolve(mockMetadata),
      });

      const result = await service.getFileMetadata('file-123');

      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          '/files/file-123?fields=id,name,mimeType,webViewLink,webContentLink'
        ),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${accessToken}`,
          }),
        })
      );
      expect(result).toEqual(mockMetadata);
    });
  });

  describe('downloadDocumentAsBlob', () => {
    const DOCX =
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    it('exports a Google Doc as .docx, not plain text', async () => {
      const blob = new Blob(['PK']);
      const fetchSpy = vi
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              id: 'doc-1',
              name: 'Unit 3 Test',
              mimeType: 'application/vnd.google-apps.document',
            }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          blob: () => Promise.resolve(blob),
        } as Response);

      const result = await service.downloadDocumentAsBlob('doc-1');

      expect(fetchSpy.mock.calls[1][0]).toContain(
        `/files/doc-1/export?mimeType=${encodeURIComponent(DOCX)}`
      );
      expect(result.mimeType).toBe(DOCX);
      expect(result.blob).toBe(blob);
      expect(result.name).toBe('Unit 3 Test.docx');
    });

    it('exports a Google Doc as a PDF when asked, so figures come in as printed', async () => {
      const blob = new Blob(['%PDF']);
      const fetchSpy = vi
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              id: 'doc-1',
              name: 'Unit 3 Test',
              mimeType: 'application/vnd.google-apps.document',
            }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          blob: () => Promise.resolve(blob),
        } as Response);

      const result = await service.downloadDocumentAsBlob('doc-1', 'pdf');

      expect(fetchSpy.mock.calls[1][0]).toContain(
        '/files/doc-1/export?mimeType=application%2Fpdf'
      );
      expect(result.mimeType).toBe('application/pdf');
      expect(result.blob).toBe(blob);
      expect(result.name).toBe('Unit 3 Test.pdf');
    });

    it('falls back to the Word export when Drive will not make the PDF', async () => {
      const docx = new Blob(['PK']);
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      vi.spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              id: 'doc-1',
              name: 'Unit 3 Test',
              mimeType: 'application/vnd.google-apps.document',
            }),
        } as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          statusText: 'Bad Request',
          text: () => Promise.resolve('exportSizeLimitExceeded'),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          blob: () => Promise.resolve(docx),
        } as Response);

      const result = await service.downloadDocumentAsBlob('doc-1', 'pdf');

      expect(result.mimeType).toBe(DOCX);
      expect(result.name).toBe('Unit 3 Test.docx');
    });

    it('does not double up an extension the Doc already has', async () => {
      vi.spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              id: 'doc-1',
              name: 'Unit 3 Test.docx',
              mimeType: 'application/vnd.google-apps.document',
            }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          blob: () => Promise.resolve(new Blob(['PK'])),
        } as Response);

      const result = await service.downloadDocumentAsBlob('doc-1');
      expect(result.name).toBe('Unit 3 Test.docx');
    });

    it('downloads a PDF as-is rather than exporting it', async () => {
      const blob = new Blob(['%PDF']);
      const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            id: 'pdf-1',
            name: 'Unit 3 Test.pdf',
            mimeType: 'application/pdf',
          }),
        blob: () => Promise.resolve(blob),
      } as Response);

      const result = await service.downloadDocumentAsBlob('pdf-1');

      expect(
        fetchSpy.mock.calls.some(([url]) =>
          (url as string).includes('/export?')
        )
      ).toBe(false);
      expect(result.mimeType).toBe('application/pdf');
      expect(result.name).toBe('Unit 3 Test.pdf');
    });

    it('fetches the metadata once for a file it downloads as-is', async () => {
      const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            id: 'pdf-1',
            name: 'Unit 3 Test.pdf',
            mimeType: 'application/pdf',
          }),
        blob: () => Promise.resolve(new Blob(['%PDF'])),
      } as Response);

      await service.downloadDocumentAsBlob('pdf-1');

      const metadataCalls = fetchSpy.mock.calls.filter(([url]) =>
        (url as string).includes('?fields=')
      );
      expect(metadataCalls).toHaveLength(1);
    });

    it('says the export failed rather than handing back an empty file', async () => {
      vi.spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve({
              id: 'doc-1',
              name: 'Unit 3 Test',
              mimeType: 'application/vnd.google-apps.document',
            }),
        } as Response)
        .mockResolvedValueOnce({
          ok: false,
          status: 403,
          statusText: 'Forbidden',
        } as Response);

      await expect(service.downloadDocumentAsBlob('doc-1')).rejects.toThrow(
        /Failed to export the Google Doc \(403 Forbidden\)/
      );
    });
  });

  describe('exportFileText', () => {
    it('should export Google Doc as plain text', async () => {
      const mockText = 'Extracted text content';
      const fetchSpy = mockFetch({
        text: () => Promise.resolve(mockText),
      });

      const result = await service.exportFileText(
        'file-123',
        'application/vnd.google-apps.document'
      );

      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/files/file-123/export?mimeType=text/plain'),
        expect.anything()
      );
      expect(result).toBe(mockText);
    });

    it('should export Google Spreadsheet as CSV', async () => {
      const mockText = 'col1,col2\nval1,val2';
      const fetchSpy = mockFetch({
        text: () => Promise.resolve(mockText),
      });

      const result = await service.exportFileText(
        'file-123',
        'application/vnd.google-apps.spreadsheet'
      );

      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/files/file-123/export?mimeType=text/csv'),
        expect.anything()
      );
      expect(result).toBe(mockText);
    });

    it('should download plain text files directly', async () => {
      const mockText = 'Raw text content';
      const fetchSpy = mockFetch({
        text: () => Promise.resolve(mockText),
      });

      const result = await service.exportFileText('file-123', 'text/plain');

      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/files/file-123?alt=media'),
        expect.anything()
      );
      expect(result).toBe(mockText);
    });

    it('should throw error for unsupported mime types', async () => {
      await expect(
        service.exportFileText('file-123', 'application/pdf')
      ).rejects.toThrow('Unsupported file type for text extraction.');
    });
  });

  describe('slide deck conversion', () => {
    it('uploads a .pptx as Google Slides with a resumable upload', async () => {
      vi.spyOn(service, 'getFolderPath').mockResolvedValue('folder-1');
      const fetchSpy = vi
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: new Headers({ Location: 'https://upload.example/session' }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ id: 'slides-9' }),
        } as Response);
      const deck = new Blob(['pk'], {
        type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      });

      const id = await service.importAsGoogleFile(
        deck,
        'Cells',
        'application/vnd.google-apps.presentation'
      );

      expect(id).toBe('slides-9');
      const [startUrl, startInit] = fetchSpy.mock.calls[0];
      expect(startUrl as string).toContain('uploadType=resumable');
      expect(JSON.parse(startInit?.body as string)).toEqual({
        name: 'Cells',
        mimeType: 'application/vnd.google-apps.presentation',
        parents: ['folder-1'],
      });
      const [putUrl, putInit] = fetchSpy.mock.calls[1];
      expect(putUrl).toBe('https://upload.example/session');
      expect(putInit?.method).toBe('PUT');
      expect(putInit?.body).toBe(deck);
    });

    it('explains an export Drive refuses as too large', async () => {
      mockFetch({
        ok: false,
        status: 403,
        text: () =>
          Promise.resolve(
            '{"error":{"errors":[{"reason":"exportSizeLimitExceeded"}]}}'
          ),
      });
      await expect(service.exportAsPdf('slides-9')).rejects.toThrow(
        /too large for Google Drive to convert/
      );
    });
  });

  describe('sub share revoke reads', () => {
    it('reads a permission and a file name across shared drives', async () => {
      const fetchSpy = mockFetch({
        json: () => Promise.resolve({ id: 'p1', name: 'roster.json' }),
      });

      await service.getPermission('f1', 'p1');
      await service.getFileNameIfExists('f1');

      expect(fetchSpy).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining(
          '/files/f1/permissions/p1?fields=id,type,role,emailAddress&supportsAllDrives=true'
        ),
        expect.anything()
      );
      expect(fetchSpy).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining('/files/f1?fields=name&supportsAllDrives=true'),
        expect.anything()
      );
    });

    it('reads the signed-in Drive account email', async () => {
      const fetchSpy = mockFetch({
        json: () =>
          Promise.resolve({ user: { emailAddress: 'teacher@school.org' } }),
      });

      await expect(service.getSignedInEmail()).resolves.toBe(
        'teacher@school.org'
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',
        expect.anything()
      );
    });

    it('throws when the Drive account read fails', async () => {
      mockFetch({ ok: false, status: 500 });

      await expect(service.getSignedInEmail()).rejects.toThrow('500');
    });
  });
});

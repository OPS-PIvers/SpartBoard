import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { useAuth } from '@/context/useAuth';
import { useGooglePicker } from '@/hooks/useGooglePicker';
import { useSubstituteRosters } from '@/hooks/useSubstituteRosters';
import type { SubstituteShareRoster } from '@/types';

const downloadFile = vi.fn();

vi.mock('@/context/useAuth', () => ({ useAuth: vi.fn() }));
const serverLoad = vi.fn();
vi.mock('firebase/functions', () => ({
  httpsCallable: () => serverLoad,
}));
vi.mock('@/config/firebase', () => ({ functions: {} }));
vi.mock('@/hooks/useGooglePicker', () => ({ useGooglePicker: vi.fn() }));
vi.mock('@/utils/googleDriveService', () => ({
  GoogleDriveService: function GoogleDriveService() {
    return { downloadFile };
  },
}));

const mockUseAuth = useAuth as Mock;
const mockUseGooglePicker = useGooglePicker as Mock;
const openPicker = vi.fn();
const ensureGoogleScope = vi.fn();

const SHARED: SubstituteShareRoster[] = [
  { id: 'r1', name: 'Period 1', driveFileId: 'file-1' },
];

function rosterBlob(): Pick<Blob, 'text'> {
  const body = JSON.stringify({
    version: 2,
    students: [{ id: 's1', firstName: 'Ada', lastName: 'Lovelace' }],
  });
  return { text: () => Promise.resolve(body) };
}

describe('useSubstituteRosters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockUseAuth.mockReturnValue({
      googleAccessToken: 'token',
      refreshGoogleToken: vi.fn(),
      ensureGoogleScope,
    });
    mockUseGooglePicker.mockReturnValue({ openPicker });
    ensureGoogleScope.mockResolvedValue('token');
  });

  it('reports none when the share has no rosters', () => {
    const { result } = renderHook(() => useSubstituteRosters(undefined));
    expect(result.current.status).toBe('none');
    expect(result.current.rosters).toEqual([]);
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it('loads silently when the sub can already read the file', async () => {
    downloadFile.mockResolvedValue(rosterBlob());
    const { result } = renderHook(() => useSubstituteRosters(SHARED));
    expect(result.current.status).toBe('checking');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.rosters[0]).toMatchObject({
      id: 'r1',
      name: 'Period 1',
      studentCount: 1,
    });
    expect(result.current.rosters[0].students[0].firstName).toBe('Ada');
    expect(openPicker).not.toHaveBeenCalled();
  });

  it('keeps no student supports from a class list read from Drive', async () => {
    const body = JSON.stringify({
      version: 2,
      students: [{ id: 's1', firstName: 'Ada', lastName: 'Lovelace' }],
      defaultOverridesByStudentId: { s1: { language: 'es', readAloud: true } },
    });
    downloadFile.mockResolvedValue({ text: () => Promise.resolve(body) });
    const { result } = renderHook(() => useSubstituteRosters(SHARED));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.rosters[0].students[0].firstName).toBe('Ada');
    expect(result.current.rosters[0]).not.toHaveProperty(
      'defaultOverridesByStudentId'
    );
  });

  it('does not re-download when a share snapshot re-creates the same rosters', async () => {
    downloadFile.mockResolvedValue(rosterBlob());
    const { result, rerender } = renderHook(
      ({ shared }) => useSubstituteRosters(shared),
      { initialProps: { shared: SHARED } }
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ shared: SHARED.map((r) => ({ ...r })) });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(downloadFile).toHaveBeenCalledTimes(1);
  });

  it('locks when the file is unreadable, then loads after the Picker grant', async () => {
    downloadFile.mockRejectedValueOnce(new Error('404'));
    const { result } = renderHook(() => useSubstituteRosters(SHARED));
    await waitFor(() => expect(result.current.status).toBe('locked'));

    openPicker.mockResolvedValue({ id: 'file-1', name: 'r', mimeType: '' });
    downloadFile.mockResolvedValue(rosterBlob());
    await act(() => result.current.loadRosters());

    expect(openPicker).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'token', fileIds: ['file-1'] })
    );
    expect(result.current.status).toBe('ready');
    expect(result.current.rosters).toHaveLength(1);
  });

  it('stays locked when the sub cancels the Picker', async () => {
    downloadFile.mockRejectedValue(new Error('404'));
    const { result } = renderHook(() => useSubstituteRosters(SHARED));
    await waitFor(() => expect(result.current.status).toBe('locked'));

    openPicker.mockResolvedValue(null);
    await act(() => result.current.loadRosters());
    expect(result.current.status).toBe('locked');
  });

  it('keeps the rosters the sub picked when others stay unreadable', async () => {
    const shared: SubstituteShareRoster[] = [
      ...SHARED,
      { id: 'r2', name: 'Period 2', driveFileId: 'file-2' },
    ];
    downloadFile.mockImplementation((fileId: string) =>
      fileId === 'file-1'
        ? Promise.resolve(rosterBlob())
        : Promise.reject(new Error('404'))
    );
    const { result } = renderHook(() => useSubstituteRosters(shared));
    await waitFor(() => expect(result.current.status).toBe('partial'));
    expect(result.current.rosters.map((r) => r.id)).toEqual(['r1']);
  });

  it('keeps the load button after the sub ticks only some of the files', async () => {
    const shared: SubstituteShareRoster[] = [
      ...SHARED,
      { id: 'r2', name: 'Period 2', driveFileId: 'file-2' },
    ];
    downloadFile.mockRejectedValue(new Error('404'));
    const { result } = renderHook(() => useSubstituteRosters(shared));
    await waitFor(() => expect(result.current.status).toBe('locked'));

    openPicker.mockResolvedValue({ id: 'file-1', name: 'r', mimeType: '' });
    downloadFile.mockImplementation((fileId: string) =>
      fileId === 'file-1'
        ? Promise.resolve(rosterBlob())
        : Promise.reject(new Error('404'))
    );
    await act(() => result.current.loadRosters());
    expect(result.current.status).toBe('partial');
    expect(result.current.rosters.map((r) => r.id)).toEqual(['r1']);

    downloadFile.mockResolvedValue(rosterBlob());
    await act(() => result.current.loadRosters());
    expect(result.current.status).toBe('ready');
    expect(result.current.rosters.map((r) => r.id)).toEqual(['r1', 'r2']);
  });

  it('retries the download when the Picker grant lands a beat late', async () => {
    downloadFile.mockRejectedValue(new Error('404'));
    const { result } = renderHook(() => useSubstituteRosters(SHARED));
    await waitFor(() => expect(result.current.status).toBe('locked'));

    openPicker.mockResolvedValue({ id: 'file-1', name: 'r', mimeType: '' });
    downloadFile.mockReset();
    downloadFile
      .mockRejectedValueOnce(new Error('404'))
      .mockResolvedValue(rosterBlob());
    await act(() => result.current.loadRosters());

    expect(downloadFile).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('ready');
    expect(result.current.rosters).toHaveLength(1);
  });

  it('reports an error when the picked file still fails to load', async () => {
    downloadFile.mockRejectedValue(new Error('404'));
    const { result } = renderHook(() => useSubstituteRosters(SHARED));
    await waitFor(() => expect(result.current.status).toBe('locked'));

    openPicker.mockResolvedValue({ id: 'file-1', name: 'r', mimeType: '' });
    await act(() => result.current.loadRosters());
    expect(result.current.status).toBe('error');
    expect(result.current.rosters).toEqual([]);
  });

  describe('the names file', () => {
    function namesBlob(): Pick<Blob, 'text'> {
      const body = JSON.stringify({
        version: 1,
        boards: { b1: { w1: { firstNames: 'Ada' } } },
      });
      return { text: () => Promise.resolve(body) };
    }

    const serve = (names: () => Promise<unknown>) =>
      downloadFile.mockImplementation((fileId: string) =>
        fileId === 'names-file' ? names() : Promise.resolve(rosterBlob())
      );

    it('loads with the class lists when both are already readable', async () => {
      serve(() => Promise.resolve(namesBlob()));
      const { result } = renderHook(() =>
        useSubstituteRosters(SHARED, 'names-file')
      );

      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(result.current.names?.boards.b1.w1).toEqual({
        firstNames: 'Ada',
      });
    });

    it('keeps the share unlockable until the sub picks both files', async () => {
      serve(() => Promise.reject(new Error('404')));
      const { result } = renderHook(() =>
        useSubstituteRosters(SHARED, 'names-file')
      );
      await waitFor(() => expect(result.current.status).toBe('partial'));

      openPicker.mockResolvedValue({ id: 'file-1', name: 'r', mimeType: '' });
      serve(() => Promise.resolve(namesBlob()));
      await act(() => result.current.loadRosters());

      expect(openPicker).toHaveBeenCalledWith(
        expect.objectContaining({ fileIds: ['file-1', 'names-file'] })
      );
      expect(result.current.names?.boards.b1.w1).toEqual({
        firstNames: 'Ada',
      });
    });

    it('hands over the class lists and stays unlockable when the names file is unread', async () => {
      serve(() => Promise.reject(new Error('404')));
      const { result } = renderHook(() =>
        useSubstituteRosters(SHARED, 'names-file')
      );
      await waitFor(() => expect(result.current.status).toBe('partial'));

      openPicker.mockResolvedValue({ id: 'file-1', name: 'r', mimeType: '' });
      await act(() => result.current.loadRosters());

      expect(result.current.status).toBe('partial');
      expect(result.current.rosters).toHaveLength(1);
      expect(result.current.names).toBeNull();
    });

    it('unlocks a share that has a names file and no class list', async () => {
      serve(() => Promise.resolve(namesBlob()));
      const { result } = renderHook(() =>
        useSubstituteRosters(undefined, 'names-file')
      );

      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(result.current.rosters).toEqual([]);
      expect(result.current.names?.boards.b1.w1).toEqual({
        firstNames: 'Ada',
      });
    });
  });

  describe('the server read', () => {
    const students = [{ id: 's1', firstName: 'Ada', lastName: 'Lovelace' }];
    const namesBody = {
      version: 1,
      boards: { b1: { w1: { firstNames: 'Ada' } } },
    };

    it('loads class lists and names with no Drive call and no Picker', async () => {
      serverLoad.mockResolvedValue({
        data: {
          status: 'ok',
          rosters: [{ id: 'r1', body: { version: 2, students } }],
          names: namesBody,
          missing: 0,
        },
      });
      const { result } = renderHook(() =>
        useSubstituteRosters(SHARED, 'names-file', 'share-1')
      );
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(serverLoad).toHaveBeenCalledWith({ shareId: 'share-1' });
      expect(result.current.rosters[0].students[0].firstName).toBe('Ada');
      expect(result.current.names?.boards.b1.w1).toEqual({ firstNames: 'Ada' });
      expect(downloadFile).not.toHaveBeenCalled();
      expect(openPicker).not.toHaveBeenCalled();
    });

    it('keeps no student supports from a class list the server sends', async () => {
      serverLoad.mockResolvedValue({
        data: {
          status: 'ok',
          rosters: [
            {
              id: 'r1',
              body: {
                version: 2,
                students,
                defaultOverridesByStudentId: {
                  s1: { readAloud: true, timeMultiplier: 1.5 },
                },
              },
            },
          ],
          names: null,
          missing: 0,
        },
      });
      const { result } = renderHook(() =>
        useSubstituteRosters(SHARED, undefined, 'share-1')
      );
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(result.current.rosters[0].students).toHaveLength(1);
      expect(result.current.rosters[0]).not.toHaveProperty(
        'defaultOverridesByStudentId'
      );
    });

    it('falls back to the Picker flow when the teacher has to reconnect Drive', async () => {
      serverLoad.mockResolvedValue({ data: { status: 'needs-host' } });
      downloadFile.mockRejectedValue(new Error('404'));
      const { result } = renderHook(() =>
        useSubstituteRosters(SHARED, undefined, 'share-1')
      );
      await waitFor(() => expect(result.current.status).toBe('locked'));
    });

    it('falls back when the sub is not named on the share', async () => {
      serverLoad.mockRejectedValue(
        Object.assign(new Error('denied'), {
          code: 'functions/permission-denied',
        })
      );
      downloadFile.mockResolvedValue(rosterBlob());
      const { result } = renderHook(() =>
        useSubstituteRosters(SHARED, undefined, 'share-1')
      );
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(downloadFile).toHaveBeenCalled();
      expect(console.error).not.toHaveBeenCalled();
    });

    it('keeps the load button when the server could not read every file', async () => {
      serverLoad.mockResolvedValue({
        data: {
          status: 'ok',
          rosters: [{ id: 'r1', body: { version: 2, students } }],
          names: null,
          missing: 1,
        },
      });
      const { result } = renderHook(() =>
        useSubstituteRosters(SHARED, 'names-file', 'share-1')
      );
      await waitFor(() => expect(result.current.status).toBe('partial'));
      expect(result.current.rosters).toHaveLength(1);
    });
  });
});

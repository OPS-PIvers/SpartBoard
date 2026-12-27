import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';
import { PHOTO_PROP } from '@/components/studentPhotos/photoUtils';
import type { StudentPhotosApi } from '@/components/studentPhotos/photoUtils';
import { DriveStudentPhotosProvider } from '@/components/studentPhotos/studentPhotos';
import { useStudentPhotos } from '@/components/studentPhotos/photoUtils';

const drive = vi.hoisted(() => ({
  files: new Map<string, string>(),
  next: 0,
  failNext: false,
  service: {},
}));

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: drive.service }),
}));

vi.mock('@/utils/driveAssetUpload', () => ({
  uploadDriveAsset: async (
    _svc: unknown,
    opts: { appProperties: Record<string, string> }
  ) => {
    await new Promise((r) => setTimeout(r, 10));
    if (drive.failNext) {
      drive.failNext = false;
      throw new Error('upload failed');
    }
    const id = `file-${++drive.next}`;
    drive.files.set(id, opts.appProperties[PHOTO_PROP]);
    return { id };
  },
}));

describe('DriveStudentPhotosProvider save', () => {
  let api: StudentPhotosApi;
  const Probe = () => {
    api = useStudentPhotos();
    return null;
  };

  beforeEach(() => {
    drive.files.clear();
    drive.next = 0;
    drive.failNext = false;
    drive.service = {
      listAppFolderFiles: () => Promise.resolve([]),
      downloadFile: () =>
        Promise.resolve(new Blob(['x'], { type: 'image/jpeg' })),
      deleteFile: (id: string) => {
        drive.files.delete(id);
        return Promise.resolve();
      },
    };
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
  });

  it('leaves one file when two saves for a student overlap', async () => {
    render(
      <DriveStudentPhotosProvider enabled>
        <Probe />
      </DriveStudentPhotosProvider>
    );
    await waitFor(() => expect(api.status).toBe('ready'));
    const img = new Blob(['a'], { type: 'image/jpeg' });
    await act(async () => {
      await Promise.all([
        api.save('stu-1', img, 'Ada'),
        api.save('stu-1', img, 'Ada'),
      ]);
    });
    expect([...drive.files.values()]).toEqual(['stu-1']);
    expect(drive.files.size).toBe(1);
  });

  const setup = async () => {
    render(
      <DriveStudentPhotosProvider enabled>
        <Probe />
      </DriveStudentPhotosProvider>
    );
    await waitFor(() => expect(api.status).toBe('ready'));
    return new Blob(['a'], { type: 'image/jpeg' });
  };

  it('saves again after a first save fails', async () => {
    const img = await setup();
    drive.failNext = true;
    await act(async () => {
      const first = api.save('stu-1', img, 'Ada');
      const second = api.save('stu-1', img, 'Ada');
      await expect(first).rejects.toThrow('upload failed');
      await second;
    });
    expect([...drive.files.values()]).toEqual(['stu-1']);
  });

  it('keeps one file per student when different students save together', async () => {
    const img = await setup();
    await act(async () => {
      await Promise.all([
        api.save('stu-1', img, 'Ada'),
        api.save('stu-2', img, 'Bo'),
      ]);
    });
    expect([...drive.files.values()].sort()).toEqual(['stu-1', 'stu-2']);
  });

  it('removes the photo when remove is called during a save', async () => {
    const img = await setup();
    await act(async () => {
      await Promise.all([api.save('stu-1', img, 'Ada'), api.remove('stu-1')]);
    });
    expect(drive.files.size).toBe(0);
  });

  const startSlowLoad = () => {
    drive.files.set('old-file', 'stu-1');
    const release = vi.fn<() => void>();
    const gate = new Promise<void>((r) => {
      release.mockImplementation(r);
    });
    const list = () =>
      Promise.resolve(
        [...drive.files].map(([id, key]) => ({
          id,
          appProperties: { [PHOTO_PROP]: key },
        }))
      );
    let first = true;
    drive.service = {
      ...drive.service,
      listAppFolderFiles: async () => {
        if (!first) return list();
        first = false;
        const snapshot = await list();
        await gate;
        return snapshot;
      },
    };
    render(
      <DriveStudentPhotosProvider enabled>
        <Probe />
      </DriveStudentPhotosProvider>
    );
    return release;
  };

  it('deletes the old file when a photo is replaced while photos load', async () => {
    const release = startSlowLoad();
    await act(async () => {
      await api.save('stu-1', new Blob(['a']), 'Ada');
      release();
    });
    expect([...drive.files.keys()]).toEqual(['file-1']);
  });

  it('removes every stored photo for a student', async () => {
    drive.files.set('old-a', 'stu-1');
    drive.files.set('old-b', 'stu-1');
    drive.files.set('other', 'stu-2');
    drive.service = {
      ...drive.service,
      listAppFolderFiles: () =>
        Promise.resolve(
          [...drive.files].map(([id, key]) => ({
            id,
            appProperties: { [PHOTO_PROP]: key },
          }))
        ),
    };
    render(
      <DriveStudentPhotosProvider enabled>
        <Probe />
      </DriveStudentPhotosProvider>
    );
    await waitFor(() => expect(api.status).toBe('ready'));
    await act(async () => {
      await api.remove('stu-1');
    });
    expect([...drive.files.keys()]).toEqual(['other']);
  });

  it('deletes the old file when photos finish loading during the upload', async () => {
    const release = startSlowLoad();
    await act(async () => {
      const saving = api.save('stu-1', new Blob(['a']), 'Ada');
      release();
      await saving;
    });
    expect(api.status).toBe('ready');
    expect([...drive.files.keys()]).toEqual(['file-1']);
  });
});

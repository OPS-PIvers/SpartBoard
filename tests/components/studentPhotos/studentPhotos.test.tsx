import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, act } from '@testing-library/react';
import { PHOTO_PROP } from '@/components/studentPhotos/photoUtils';
import type { StudentPhotosApi } from '@/components/studentPhotos/photoUtils';
import { DriveStudentPhotosProvider } from '@/components/studentPhotos/studentPhotos';
import { useStudentPhotos } from '@/components/studentPhotos/photoUtils';

const drive = vi.hoisted(() => ({
  files: new Map<string, string>(),
  next: 0,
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
});

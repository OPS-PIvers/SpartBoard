import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const uploadFile = vi.fn(() => Promise.resolve({ id: 'file-1' }));
const drive = {
  uploadFile,
  makePublic: vi.fn(() => Promise.resolve()),
  deleteFile: vi.fn(),
};

vi.mock('@/config/firebase', () => ({ storage: {}, db: {}, auth: {} }));
vi.mock('./useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: drive, userDomain: 'x.org' }),
}));
vi.mock('firebase/storage', () => ({
  ref: vi.fn(),
  uploadBytes: vi.fn(),
  uploadBytesResumable: vi.fn(),
  getDownloadURL: vi.fn(),
  deleteObject: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), setDoc: vi.fn() }));
vi.mock('@/utils/imageCompression', () => ({
  MAX_BACKGROUND_IMAGE_DIMENSION: 3840,
  compressImageForUpload: vi.fn(() =>
    Promise.resolve(new File(['s'], 'small.webp', { type: 'image/webp' }))
  ),
}));

import { useStorage } from './useStorage';

describe('useStorage image uploads', () => {
  beforeEach(() => uploadFile.mockClear());

  it.each([
    'uploadHotspotImage',
    'uploadSticker',
    'uploadDisplayImage',
    'uploadBackgroundImage',
  ] as const)('%s sends the compressed picture to Drive', async (method) => {
    const { result } = renderHook(() => useStorage());
    await result.current[method]('u', new File(['big'], 'big.png'));
    expect(uploadFile).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'small.webp' }),
      expect.stringMatching(/-small\.webp$/),
      expect.any(String)
    );
  });
});

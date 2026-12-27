import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { uploadBytes } from 'firebase/storage';

const uploadFile = vi.fn(() => Promise.resolve({ id: 'file-1' }));
const drive = {
  uploadFile,
  makePublic: vi.fn(() => Promise.resolve()),
  deleteFile: vi.fn(),
};
const small = new File(['s'], 'small.webp', { type: 'image/webp' });
const compress = vi.fn(() => Promise.resolve(small));

vi.mock('@/config/firebase', () => ({ storage: {}, db: {}, auth: {} }));
vi.mock('./useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: drive, userDomain: 'x.org' }),
}));
vi.mock('./useImageCompression', () => ({
  useImageCompression: () => compress,
}));
vi.mock('firebase/storage', () => ({
  ref: vi.fn((_s: unknown, path: string) => ({ path })),
  uploadBytes: vi.fn((r: { path: string }) => Promise.resolve({ ref: r })),
  uploadBytesResumable: vi.fn(),
  getDownloadURL: vi.fn(() => Promise.resolve('url')),
  deleteObject: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), setDoc: vi.fn() }));

import { useStorage } from './useStorage';

const big = new File(['big'], 'big.png', { type: 'image/png' });

describe('useStorage image uploads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    'uploadHotspotImage',
    'uploadSticker',
    'uploadDisplayImage',
    'uploadBackgroundImage',
  ] as const)('%s sends the compressed picture to Drive', async (method) => {
    const { result } = renderHook(() => useStorage());
    await result.current[method]('u', big);
    expect(uploadFile).toHaveBeenCalledWith(
      small,
      expect.stringMatching(/-small\.webp$/),
      expect.any(String)
    );
  });

  it.each([
    [
      'uploadAdminBackground',
      /^admin_backgrounds\/bg1\/small\.webp$/,
      { maxDimension: 3840 },
    ],
    ['uploadAdminLogo', /^admin_logos\/custom_logo$/, undefined],
    ['uploadWeatherImage', /^admin_weather\/bg1\/\d+-small\.webp$/, undefined],
  ] as const)(
    '%s writes the compressed picture to Storage',
    async (method, path, options) => {
      const { result } = renderHook(() => useStorage());
      await (method === 'uploadAdminLogo'
        ? result.current.uploadAdminLogo(big)
        : result.current[method]('bg1', big));
      expect(compress).toHaveBeenCalledWith(big, options);
      expect(uploadBytes).toHaveBeenCalledWith(
        { path: expect.stringMatching(path) as unknown },
        small,
        undefined
      );
    }
  );
});

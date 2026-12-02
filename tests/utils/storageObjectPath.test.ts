import { describe, expect, it } from 'vitest';
import {
  isAdminAssetPath,
  isOwnUploadPath,
  storageObjectPath,
} from '@/utils/storageObjectPath';

const BUCKET = 'spartboard.firebasestorage.app';

describe('storageObjectPath', () => {
  it('resolves bare paths, gs:// and download URLs in this bucket', () => {
    expect(storageObjectPath('users/u1/stickers/a.png', BUCKET)).toBe(
      'users/u1/stickers/a.png'
    );
    expect(storageObjectPath(`gs://${BUCKET}/users/u1/a.png`, BUCKET)).toBe(
      'users/u1/a.png'
    );
    expect(
      storageObjectPath(
        `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/users%2Fu1%2Fa.png?alt=media&token=x`,
        BUCKET
      )
    ).toBe('users/u1/a.png');
  });

  it('refuses other buckets, other hosts and traversal', () => {
    expect(
      storageObjectPath('gs://other-bucket/users/u1/a.png', BUCKET)
    ).toBeNull();
    expect(
      storageObjectPath(
        'https://firebasestorage.googleapis.com/v0/b/other/o/users%2Fu1%2Fa.png',
        BUCKET
      )
    ).toBeNull();
    expect(
      storageObjectPath('https://evil.test/users/u1/a.png', BUCKET)
    ).toBeNull();
    expect(storageObjectPath('users/u1/../u2/a.png', BUCKET)).toBeNull();
    expect(
      storageObjectPath(
        `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/users%2Fu1%2F..%2Fu2%2Fa.png`,
        BUCKET
      )
    ).toBeNull();
  });
});

describe('delete scopes', () => {
  it('keeps board config from naming another user or an admin asset', () => {
    expect(isOwnUploadPath('users/u1/stickers/a.png', 'u1')).toBe(true);
    expect(isOwnUploadPath('users/u2/stickers/a.png', 'u1')).toBe(false);
    expect(isOwnUploadPath('users/u10/a.png', 'u1')).toBe(false);
    expect(isOwnUploadPath('admin_stickers/a.png', 'u1')).toBe(false);
    expect(isOwnUploadPath('users/u1/a.png', undefined)).toBe(false);
    expect(isAdminAssetPath('admin_stickers/a.png')).toBe(true);
    expect(isAdminAssetPath('users/u1/a.png')).toBe(false);
  });
});

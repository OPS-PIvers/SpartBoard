import { describe, expect, it } from 'vitest';
import { DriveAuthError } from '@/utils/driveAuthErrors';
import { isTemporaryReadError } from '@/utils/temporaryReadError';

describe('isTemporaryReadError', () => {
  it.each([
    new TypeError('Failed to fetch'),
    new TypeError('Load failed'),
    new DriveAuthError('expired'),
    Object.assign(new Error('x'), { code: 'unavailable' }),
  ])('is temporary: %s', (err) => {
    expect(isTemporaryReadError(err)).toBe(true);
  });

  it.each([
    new TypeError('Cannot read properties of undefined'),
    Object.assign(new Error('x'), { code: 'permission-denied' }),
    undefined,
  ])('is not temporary: %s', (err) => {
    expect(isTemporaryReadError(err)).toBe(false);
  });
});

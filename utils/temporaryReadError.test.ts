import { describe, expect, it } from 'vitest';
import { DriveAuthError } from '@/utils/driveAuthErrors';
import { isTemporaryReadError } from '@/utils/temporaryReadError';

describe('isTemporaryReadError', () => {
  it.each([
    new TypeError('Failed to fetch'),
    new TypeError('Load failed'),
    new DriveAuthError('expired'),
    Object.assign(new Error('x'), { code: 'unavailable' }),
    Object.assign(new Error('x'), { status: 500 }),
  ])('is temporary: %s', (err) => {
    expect(isTemporaryReadError(err)).toBe(true);
  });

  it.each([
    new TypeError('Cannot read properties of undefined'),
    new Error('Quiz file not found in Drive'),
    Object.assign(new Error('x'), { code: 'permission-denied' }),
    Object.assign(new Error('x'), { status: 400 }),
    undefined,
  ])('is not temporary: %s', (err) => {
    expect(isTemporaryReadError(err)).toBe(false);
  });
});

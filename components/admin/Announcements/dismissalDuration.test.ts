import { describe, it, expect } from 'vitest';
import { convertDismissalDuration } from './dismissalDuration';

describe('convertDismissalDuration', () => {
  it('keeps the same time when switching seconds to minutes', () => {
    expect(convertDismissalDuration(3600, 'seconds', 'minutes')).toBe(60);
  });
  it('keeps the same time when switching minutes to seconds', () => {
    expect(convertDismissalDuration(5, 'minutes', 'seconds')).toBe(300);
  });
  it('never drops below one', () => {
    expect(convertDismissalDuration(10, 'seconds', 'minutes')).toBe(1);
  });
});

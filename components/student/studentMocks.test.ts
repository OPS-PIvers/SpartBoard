import { describe, expect, it } from 'vitest';
import { mockAuth } from './studentMocks';

describe('student view permissions', () => {
  it('never offers the teacher editing controls on a widget', () => {
    expect(mockAuth.canAccessFeature('widget-face-edit')).toBe(false);
  });

  it('keeps every other widget feature on', () => {
    expect(mockAuth.canAccessFeature('dice-modes')).toBe(true);
  });
});

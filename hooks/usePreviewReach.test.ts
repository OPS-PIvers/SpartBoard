import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const report = vi.fn();
vi.mock('@/utils/previewUsage', () => ({
  reportPreviewReach: (ids: string[]) => {
    report(ids);
  },
}));
const auth = {
  user: { uid: 'u1' },
  isAdmin: false as boolean | null,
  isStudentRole: false,
  globalPermissionsLoaded: true,
  canAccessFeature: (id: string) => id === 'quiz-media-response',
};
vi.mock('@/context/useAuth', () => ({ useAuth: () => auth }));

import { usePreviewReach } from './usePreviewReach';

beforeEach(() => {
  report.mockClear();
  auth.isAdmin = false;
  auth.isStudentRole = false;
});

describe('usePreviewReach', () => {
  it('reports the previews a teacher has on', () => {
    renderHook(() => usePreviewReach());
    expect(report).toHaveBeenCalledWith(['quiz-media-response']);
  });

  it('skips admins and students', () => {
    auth.isAdmin = true;
    renderHook(() => usePreviewReach());
    auth.isAdmin = false;
    auth.isStudentRole = true;
    renderHook(() => usePreviewReach());
    expect(report).not.toHaveBeenCalled();
  });
});

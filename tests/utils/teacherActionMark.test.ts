import { describe, expect, it, vi } from 'vitest';

const user: { displayName: string | null } = { displayName: 'Pat Lee' };
vi.mock('@/config/firebase', () => ({
  auth: {
    get currentUser() {
      return user;
    },
  },
}));
vi.mock('@/utils/serverTime', () => ({ getServerNow: () => 1234 }));

import { teacherActionMark } from '@/utils/teacherActionMark';

describe('teacherActionMark', () => {
  it('names the signed-in teacher and the step', () => {
    expect(teacherActionMark('reopen')).toEqual({
      action: 'reopen',
      at: 1234,
      byName: 'Pat Lee',
    });
  });

  it('falls back to Teacher without a display name', () => {
    user.displayName = null;
    expect(teacherActionMark('end').byName).toBe('Teacher');
  });
});

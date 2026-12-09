import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: unknown[] = [];
let pages: Record<string, unknown>[] = [];

vi.mock('@/config/firebase', () => ({ functions: {} }));
vi.mock('firebase/functions', () => ({
  httpsCallable: () => (payload: unknown) => {
    calls.push(payload);
    return Promise.resolve({ data: pages[calls.length - 1] });
  },
}));

import { listCaseload } from '@/utils/supportStaff/adminApi';

const row = (id: string) => ({ id, staffEmail: 's@x.org' });

describe('listCaseload', () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it('follows the cursor until the last page', async () => {
    pages = [
      {
        entries: [row('a'), row('b')],
        notice: 'approval',
        district: true,
        nextCursor: 'b',
      },
      {
        entries: [row('c')],
        notice: 'notice',
        district: true,
        nextCursor: null,
      },
    ];
    const res = await listCaseload();
    expect(calls).toEqual([{}, { after: 'b' }]);
    expect(res.entries.map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(res.notice).toBe('approval');
    expect(res.district).toBe(true);
  });

  it('makes one call when the server sends no cursor', async () => {
    pages = [{ entries: [row('a')], notice: 'notice', district: false }];
    const res = await listCaseload();
    expect(calls).toHaveLength(1);
    expect(res.entries).toHaveLength(1);
  });
});

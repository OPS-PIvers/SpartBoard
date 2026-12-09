import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: unknown[] = [];
let pages: Array<Record<string, unknown> | Error> = [];

vi.mock('@/config/firebase', () => ({ functions: {} }));
vi.mock('firebase/functions', () => ({
  httpsCallable: () => (payload: unknown) => {
    calls.push(payload);
    const data = pages[calls.length - 1];
    return data instanceof Error
      ? Promise.reject(data)
      : Promise.resolve({ data });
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
    expect(res.truncated).toBe(false);
  });

  it('makes one call when the server sends no cursor', async () => {
    pages = [{ entries: [row('a')], notice: 'notice', district: false }];
    const res = await listCaseload();
    expect(calls).toHaveLength(1);
    expect(res.entries).toHaveLength(1);
  });

  it('keeps the pages already read when a later page fails', async () => {
    pages = [
      {
        entries: [row('a')],
        notice: 'notice',
        district: true,
        nextCursor: 'a',
      },
      new Error('deadline-exceeded'),
    ];
    const res = await listCaseload();
    expect(res.entries.map((e) => e.id)).toEqual(['a']);
    expect(res.truncated).toBe(true);
  });

  it('stops at the page cap and says the list is cut short', async () => {
    pages = Array.from({ length: 50 }, (_, i) => ({
      entries: [row(`r${i}`)],
      notice: 'notice',
      district: true,
      nextCursor: `r${i}`,
    }));
    const res = await listCaseload();
    expect(calls).toHaveLength(40);
    expect(res.truncated).toBe(true);
  });
});

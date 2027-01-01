import { beforeEach, describe, expect, it, vi } from 'vitest';
import { watchPublishedWebTours, watchTourStats } from './webTourListSources';

const h = vi.hoisted(() => ({
  listen: vi.fn<(filters: unknown) => void>(),
  next: vi.fn<(next: unknown) => void>(),
  district: vi.fn<() => Promise<{ orgId?: string }>>(),
}));

vi.mock('@/config/firebase', () => ({ db: {}, isConfigured: true }));
vi.mock('@/utils/sessionDistrict', () => ({
  sessionDistrictStamp: () => h.district(),
}));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => name,
  query: (_ref: unknown, ...filters: unknown[]) => filters,
  where: (field: string, _op: string, value: string) => `${field}=${value}`,
  onSnapshot: (filters: unknown, _options: unknown, next: unknown) => {
    h.listen(filters);
    h.next(next);
    return () => undefined;
  },
}));

const synced = {
  source: 'organizationMembersSync',
  orgId: 'district2',
  roleId: 'domain_admin',
};
const watch = (adminDoc: Parameters<typeof watchPublishedWebTours>[0]) =>
  watchPublishedWebTours(
    adminDoc,
    () => undefined,
    () => undefined
  );

describe('watchPublishedWebTours', () => {
  beforeEach(() => {
    h.listen.mockReset();
    h.district.mockReset().mockResolvedValue({});
  });

  it('filters by district for another district admin', async () => {
    h.district.mockResolvedValue({ orgId: 'district2' });
    watch(synced);
    await vi.waitFor(() =>
      expect(h.listen).toHaveBeenCalledWith(['surface=web', 'orgId=district2'])
    );
  });

  it("keeps Orono's synced admins unfiltered, so tours with no orgId stay", async () => {
    watch({ ...synced, orgId: 'orono' });
    await vi.waitFor(() =>
      expect(h.listen).toHaveBeenCalledWith(['surface=web'])
    );
  });

  it('keeps tour authors and global admins unfiltered', () => {
    h.district.mockResolvedValue({ orgId: 'district2' });
    watch(null);
    watch({});
    watch({ ...synced, orgId: 'orono', roleId: 'super_admin' });
    expect(h.listen.mock.calls).toEqual([
      [['surface=web']],
      [['surface=web']],
      [['surface=web']],
    ]);
  });

  it('never listens once stopped before the district is known', async () => {
    watch(synced)();
    await Promise.resolve();
    expect(h.listen).not.toHaveBeenCalled();
  });
});

describe('watchTourStats', () => {
  it('adds the split counts to the counts saved before the split', () => {
    const onChange = vi.fn();
    h.next.mockReset();
    watchTourStats('t1', onChange, () => undefined);
    const next = h.next.mock.calls[0][0] as (snap: unknown) => void;
    const docs = {
      counts: { plays: 12, finished: 4, linkViews: 3 },
      'counts-0': { plays: 2, finished: 1 },
      'counts-4': { linkViews: 5 },
      health: { v: 1, runs: 99, done: 9, steps: {} },
    };
    next({
      docs: Object.entries(docs).map(([id, data]) => ({
        id,
        data: () => data,
      })),
      metadata: { fromCache: false },
    });
    expect(onChange).toHaveBeenCalledWith({
      counts: { plays: 14, finished: 5, linkViews: 8 },
      health: docs.health,
      confirmed: true,
    });
  });
});

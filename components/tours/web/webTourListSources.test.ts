import { beforeEach, describe, expect, it, vi } from 'vitest';
import { watchPublishedWebTours } from './webTourListSources';

const h = vi.hoisted(() => ({
  listen: vi.fn<(filters: unknown) => void>(),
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
  onSnapshot: (filters: unknown) => {
    h.listen(filters);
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

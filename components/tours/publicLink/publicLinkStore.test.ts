import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { PublicLinkRecord } from './publicLinkModel';

const h = vi.hoisted(() => ({
  listen: vi.fn<(q: unknown) => void>(),
  setDoc: vi.fn<(path: string, data: object) => Promise<void>>(),
  district: vi.fn<() => Promise<{ orgId?: string }>>(),
  tour: undefined as object | undefined,
}));

vi.mock('@/config/firebase', () => ({ db: {}, storage: {} }));
vi.mock('@/utils/sessionDistrict', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/sessionDistrict')>()),
  sessionDistrictStamp: () => h.district(),
}));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...path: string[]) => path.join('/'),
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  query: (from: string, ...filters: string[]) => [from, ...filters],
  where: (field: string, _op: string, value: string) => `${field}=${value}`,
  getDoc: () => Promise.resolve({ data: () => h.tour }),
  setDoc: h.setDoc,
  updateDoc: vi.fn(),
  onSnapshot: (q: unknown) => {
    h.listen(q);
    return () => undefined;
  },
}));

import { useFreshserviceArticles } from '@/components/tours/web/freshserviceArticles';
import {
  turnOffPublicLink,
  turnOnPublicLink,
  watchAllPublicLinks,
} from './publicLinkStore';

const record: PublicLinkRecord = {
  token: 'a'.repeat(32),
  fingerprint: 'v1',
  kind: 'web',
  confirmedBy: 'admin@x.org',
  confirmedAt: 1,
  pictures: {},
};

afterEach(() => {
  delete window.__publicLinkDevSeed;
});

describe('the public link address', () => {
  it('stays the same when the link is switched off and on again', async () => {
    window.__publicLinkDevSeed = { records: { t1: record } };
    await turnOffPublicLink('t1');
    const off = window.__publicLinkDevSeed.records?.t1;
    expect(off?.token).toBe(record.token);
    expect(off?.off?.reason).toBe('admin');
    const on = await turnOnPublicLink('t1', {
      fingerprint: 'v2',
      kind: 'web',
      pictures: {},
      email: 'Admin@x.org',
      previous: off ?? null,
    });
    expect(on.token).toBe(record.token);
    expect(on.off).toBeUndefined();
  });

  it('stays the same after a picture change is confirmed again', async () => {
    const paused = { ...record, off: { reason: 'pictures' as const, at: 2 } };
    window.__publicLinkDevSeed = { records: { t1: paused } };
    const on = await turnOnPublicLink('t1', {
      fingerprint: 'v2',
      kind: 'web',
      pictures: {},
      email: 'admin@x.org',
      previous: paused,
    });
    expect(on.token).toBe(record.token);
  });
});

describe('the district of a public link (AB-922)', () => {
  const LINKS = 'admin_settings/tour_public_links/tours';
  const synced = {
    source: 'organizationMembersSync',
    orgId: 'district2',
    roleId: 'domain_admin',
  };
  const confirmed = {
    fingerprint: 'v1',
    kind: 'web' as const,
    pictures: {},
    email: 'admin@x.org',
  };
  beforeEach(() => {
    h.listen.mockReset();
    h.setDoc.mockReset().mockResolvedValue(undefined);
    h.district.mockReset().mockResolvedValue({});
    h.tour = undefined;
  });

  it.each([
    [{ surface: 'web' }, null, 'orono'],
    [{ surface: 'web', orgId: 'district2' }, null, 'district2'],
    [{ surface: 'web' }, { ...record, orgId: 'district2' }, 'district2'],
    [{ surface: 'web' }, record, 'orono'],
  ])('is its tour district: %o, %o', async (tour, previous, orgId) => {
    h.tour = tour;
    await turnOnPublicLink('t1', { ...confirmed, previous });
    expect(h.setDoc).toHaveBeenCalledWith(
      `${LINKS}/t1`,
      expect.objectContaining({ kind: 'web', orgId })
    );
  });

  it.each([
    ['links', LINKS],
    ['articles', 'freshservice_articles'],
  ])('lists only its own %s for another district admin', async (name, coll) => {
    const watch = (admin: typeof synced) => {
      if (name === 'articles')
        renderHook(() => useFreshserviceArticles(true, admin));
      else
        watchAllPublicLinks(
          admin,
          () => undefined,
          () => undefined
        );
    };
    h.district.mockResolvedValue({ orgId: 'district2' });
    watch(synced);
    await vi.waitFor(() =>
      expect(h.listen).toHaveBeenLastCalledWith([coll, 'orgId=district2'])
    );
    h.district.mockResolvedValue({});
    watch({ ...synced, orgId: 'orono' });
    await vi.waitFor(() => expect(h.listen).toHaveBeenLastCalledWith(coll));
    h.district.mockResolvedValue({ orgId: 'district2' });
    watch({ ...synced, orgId: 'orono', roleId: 'super_admin' });
    expect(h.listen).toHaveBeenLastCalledWith(coll);
  });
});

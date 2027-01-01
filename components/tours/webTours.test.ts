import { beforeEach, describe, expect, it, vi } from 'vitest';

const docs = vi.hoisted(() => new Map<string, Record<string, unknown>>());
const h = vi.hoisted(() => ({
  docs,
  unsubscribe: vi.fn(),
  listed: (q: { name: string; filters: [string, unknown][] }) => ({
    docs: [...docs]
      .filter(
        ([path, data]) =>
          path.startsWith(`${q.name}/`) &&
          q.filters.every(([field, value]) => data[field] === value)
      )
      .map(([path, data]) => ({
        id: path.slice(q.name.length + 1),
        data: () => data,
      })),
  }),
  writes: [] as { path: string; data: Record<string, unknown> }[],
  deleted: [] as string[],
  afterWrite: null as null | (() => void),
  files: [] as string[],
  created: new Map<string, number>(),
  readFails: false,
  stamp: {},
  queries: [] as unknown[],
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  isConfigured: true,
  storage: {},
  auth: {
    currentUser: { uid: 'u1', displayName: 'Pat Lee', email: 'pat@x.org' },
  },
}));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...names: string[]) => ({
    name: names.join('/'),
    filters: [],
  }),
  query: (from: { name: string }, ...filters: [string, unknown][]) => ({
    name: from.name,
    filters,
  }),
  where: (field: string, _op: string, value: unknown) => [field, value],
  deleteDoc: vi.fn(),
  getDocs: (q: { name: string; filters: [string, unknown][] }) => {
    h.queries.push(q);
    return Promise.resolve(h.listed(q));
  },
  onSnapshot: (
    q: { name: string; filters: [string, unknown][] },
    next: (snap: unknown) => void
  ) => {
    h.queries.push(q);
    next(h.listed(q));
    return h.unsubscribe;
  },
  doc: (_db: unknown, coll: string, id: string) => ({ path: `${coll}/${id}` }),
  getDoc: ({ path }: { path: string }) => {
    if (h.readFails) {
      h.readFails = false;
      return Promise.reject(new Error('client is offline'));
    }
    const data = h.docs.get(path);
    return Promise.resolve({
      exists: () => data !== undefined,
      data: () => data,
      get: (field: string) => data?.[field],
    });
  },
  setDoc: ({ path }: { path: string }, data: Record<string, unknown>) => {
    h.writes.push({ path, data });
    h.docs.set(path, data);
    h.afterWrite?.();
    return Promise.resolve();
  },
}));
vi.mock('@/utils/sessionDistrict', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/sessionDistrict')>()),
  sessionDistrictStamp: () => Promise.resolve(h.stamp),
}));
vi.mock('firebase/storage', () => ({
  ref: (_s: unknown, path: string) => ({ path }),
  getBytes: vi.fn(),
  uploadBytes: vi.fn(() => Promise.resolve()),
  deleteObject: ({ path }: { path: string }) =>
    Promise.resolve(void h.deleted.push(path)),
  listAll: ({ path }: { path: string }) =>
    Promise.resolve({
      items: h.files
        .filter((f) => f.startsWith(`${path}/`))
        .map((fullPath) => ({ fullPath })),
    }),
  getMetadata: ({ path }: { path: string }) =>
    Promise.resolve({
      timeCreated: new Date(h.created.get(path) ?? 0).toISOString(),
    }),
}));

import { getBytes, uploadBytes } from 'firebase/storage';
import { auth } from '@/config/firebase';
import {
  duplicateWebTourDraft,
  isWebTourPicturePath,
  listWebTourDrafts,
  ORPHAN_GRACE_MS,
  publishWebTour,
  saveWebTourDraft,
  sweepWebTourPictures,
  uploadWebTourPicture,
  watchWebTourDrafts,
  webTourPicturePaths,
  WebTourSaveConflict,
} from './webTours';

const pic = (name: string, setId = 'w1') => ({
  web: { picture: { path: `web_tour_pictures/${setId}/${name}`, w: 1, h: 1 } },
});
const draft = (steps: unknown[]) => ({
  id: 'w1',
  title: 'Gradebook',
  mode: 'tour',
  imageUrls: [],
  steps,
});

beforeEach(() => {
  h.docs.clear();
  h.writes.length = 0;
  h.deleted.length = 0;
  h.afterWrite = null;
  h.files = [];
  h.created.clear();
  h.stamp = {};
  h.queries.length = 0;
});

describe('web tour picture paths', () => {
  it('accepts only a file directly in the set folder', () => {
    expect(isWebTourPicturePath('w1', 'web_tour_pictures/w1/a.png')).toBe(true);
    expect(isWebTourPicturePath('w1', 'web_tour_pictures/w2/a.png')).toBe(
      false
    );
    expect(isWebTourPicturePath('w1', 'web_tour_pictures/w1/x/a.png')).toBe(
      false
    );
    expect(isWebTourPicturePath('w1', 'web_tour_pictures/w1/')).toBe(false);
    expect(isWebTourPicturePath('w1', 'users/u/hotspot_images/a.png')).toBe(
      false
    );
  });

  it("counts a draft step's uncropped capture as one of its pictures", () => {
    const paths = webTourPicturePaths('w1', {
      steps: [
        {
          web: {
            picture: {
              path: 'web_tour_pictures/w1/a.png',
              original: { path: 'web_tour_pictures/w1/full.png' },
            },
          },
        },
      ],
    });
    expect([...paths]).toEqual([
      'web_tour_pictures/w1/a.png',
      'web_tour_pictures/w1/full.png',
    ]);
  });

  it("keeps a suggested fix's fresh picture so the sweep leaves it", () => {
    const paths = webTourPicturePaths('w1', {
      steps: [],
      webSuggestions: {
        a: { picture: { path: 'web_tour_pictures/w1/fix.jpg' } },
        b: { picture: { path: 'web_tour_pictures/w2/other.jpg' } },
        c: null,
        d: {},
      },
    });
    expect([...paths]).toEqual(['web_tour_pictures/w1/fix.jpg']);
  });

  it('collects step pictures and ignores other sets and odd shapes', () => {
    const paths = webTourPicturePaths('w1', {
      steps: [pic('a.png'), pic('b.png', 'w2'), { web: {} }, null, {}],
    });
    expect([...paths]).toEqual(['web_tour_pictures/w1/a.png']);
  });

  it('uploads under a random name inside the set folder', async () => {
    const a = await uploadWebTourPicture('w1', new Blob(['x']), 'image/png');
    const b = await uploadWebTourPicture('w1', new Blob(['x']), 'image/webp');
    expect(isWebTourPicturePath('w1', a)).toBe(true);
    expect(a).toMatch(/\.png$/);
    expect(b).toMatch(/\.webp$/);
    expect(a).not.toBe(b);
  });

  it("stamps the draft's district, not the uploader's (AB-904)", async () => {
    const stampOn = async (orgId?: string) => {
      h.docs.set('building_web_tours/w1', { ...draft([]), orgId });
      await uploadWebTourPicture('w1', new Blob(['x']), 'image/png');
      return vi.mocked(uploadBytes).mock.lastCall?.[2];
    };
    expect(await stampOn('district2')).toEqual({
      contentType: 'image/png',
      customMetadata: { orgId: 'district2' },
    });
    expect(await stampOn('orono')).toEqual({ contentType: 'image/png' });
    expect(await stampOn()).toEqual({ contentType: 'image/png' });
  });

  it('refuses a set id that would leave the pictures folder', async () => {
    await expect(
      uploadWebTourPicture('w1/x', new Blob(['x']), 'image/png')
    ).rejects.toThrow('Invalid set id');
  });
});

describe('publishWebTour', () => {
  it('writes the snapshot with a top-level web surface', async () => {
    const hosted = { web: { urlPattern: 'https://App.example.com/home' } };
    h.docs.set('building_web_tours/w1', draft([hosted, pic('a.png')]));
    await publishWebTour('w1', 'admin-uid');
    const write = h.writes.find(
      (w) => w.path === 'building_guided_learning_tours/w1'
    );
    expect(write?.data.surface).toBe('web');
    expect(write?.data.publishedBy).toBe('admin-uid');
    expect((write?.data.set as { surface?: string }).surface).toBe('web');
    expect(write?.data.listing).toEqual({
      at: write?.data.publishedAt,
      host: 'app.example.com',
      steps: 2,
      crossSite: false,
    });
  });

  it("stamps a first publish with the draft's district, and a republish keeps the tour's", async () => {
    const TOUR = 'building_guided_learning_tours/w1';
    const target = { web: { urlPattern: 'https://app.example.com/' } };
    const steps = [target, pic('a.png')];
    h.docs.set('building_web_tours/w1', {
      ...draft(steps),
      orgId: 'wayzata',
    });
    await publishWebTour('w1', 'admin-uid');
    expect(h.docs.get(TOUR)?.orgId).toBe('wayzata');
    expect(h.docs.get(TOUR)?.set).not.toHaveProperty('orgId');
    h.docs.set('building_web_tours/w1', draft(steps));
    await publishWebTour('w1', 'admin-uid');
    expect(h.docs.get(TOUR)?.orgId).toBe('wayzata');
    h.docs.delete(TOUR);
    await publishWebTour('w1', 'admin-uid');
    expect(h.docs.get(TOUR)?.orgId).toBe('orono');
    h.docs.set(TOUR, { surface: 'web', set: { steps: [] } });
    h.stamp = { orgId: 'wayzata' };
    await publishWebTour('w1', 'admin-uid');
    expect(h.docs.get(TOUR)?.orgId).toBe('orono');
  });

  it('deletes only pictures the previous snapshot used that the draft dropped', async () => {
    h.docs.set('building_guided_learning_tours/w1', {
      surface: 'web',
      set: { steps: [pic('old.png'), pic('kept.png')] },
    });
    h.docs.set(
      'building_web_tours/w1',
      draft([pic('kept.png'), pic('new.png')])
    );
    await publishWebTour('w1', 'admin-uid');
    expect(h.deleted).toEqual(['web_tour_pictures/w1/old.png']);
  });

  it('keeps a picture the caller can still bring back', async () => {
    h.docs.set('building_guided_learning_tours/w1', {
      surface: 'web',
      set: { steps: [pic('old.png'), pic('gone.png')] },
    });
    h.docs.set('building_web_tours/w1', draft([pic('new.png')]));
    await publishWebTour('w1', 'admin-uid', undefined, [
      'web_tour_pictures/w1/old.png',
    ]);
    expect(h.deleted).toEqual(['web_tour_pictures/w1/gone.png']);
  });

  it('keeps a picture a newer draft saved back while publishing', async () => {
    h.docs.set('building_guided_learning_tours/w1', {
      surface: 'web',
      set: { steps: [pic('old.png')] },
    });
    h.docs.set('building_web_tours/w1', draft([pic('new.png')]));
    h.afterWrite = () =>
      h.docs.set('building_web_tours/w1', draft([pic('old.png')]));
    await publishWebTour('w1', 'admin-uid');
    expect(h.deleted).toEqual([]);
  });

  it('refuses to overwrite a Spartboard tour with the same id', async () => {
    h.docs.set('building_guided_learning_tours/w1', { set: { steps: [] } });
    h.docs.set('building_web_tours/w1', draft([]));
    await expect(publishWebTour('w1', 'admin-uid')).rejects.toThrow();
    expect(h.writes).toEqual([]);
  });

  it('runs the gate on the loaded draft and writes nothing when it throws', async () => {
    h.docs.set('building_web_tours/w1', draft([pic('a.png')]));
    const check = vi.fn(() => {
      throw new Error('unchecked step');
    });
    await expect(publishWebTour('w1', 'admin-uid', check)).rejects.toThrow(
      'unchecked step'
    );
    expect(check).toHaveBeenCalledWith(expect.objectContaining({ id: 'w1' }));
    expect(h.writes).toEqual([]);
  });

  it('fails when there is no draft', async () => {
    await expect(publishWebTour('w1', 'admin-uid')).rejects.toThrow();
  });

  it('refuses a tour with no targeted step (X8) and writes nothing', async () => {
    h.docs.set(
      'building_web_tours/w1',
      draft([{ id: 'm1', message: true, label: 'Hi', text: 'Welcome' }])
    );
    await expect(publishWebTour('w1', 'admin-uid')).rejects.toThrow(
      'at least one step with a target'
    );
    expect(h.writes).toEqual([]);
  });

  it('keeps a picture a Claude revision references until it expires (X18)', async () => {
    h.docs.set('building_guided_learning_tours/w1', {
      surface: 'web',
      set: { steps: [pic('removed.png'), pic('expired.png')] },
    });
    h.docs.set('building_web_tours/w1', {
      ...draft([pic('new.png')]),
      webRevisionPictures: [
        {
          path: 'web_tour_pictures/w1/removed.png',
          until: Date.now() + 60_000,
        },
        {
          path: 'web_tour_pictures/w1/expired.png',
          until: Date.now() - 2 * 86_400_000,
        },
      ],
    });
    await publishWebTour('w1', 'admin-uid');
    expect(h.deleted).toEqual(['web_tour_pictures/w1/expired.png']);
    const write = h.writes.find(
      (w) => w.path === 'building_guided_learning_tours/w1'
    );
    expect(write?.data.set).not.toHaveProperty('webRevisionPictures');
  });
});

describe('saveWebTourDraft', () => {
  it("keeps the stored revision pictures when saving a copy loaded before Claude's edit", async () => {
    const until = Date.now() + 60_000;
    h.docs.set('building_web_tours/w1', {
      ...draft([]),
      webRevisionPictures: [
        { path: 'web_tour_pictures/w1/kept.png', until },
        { path: 'web_tour_pictures/w1/old.png', until: 1 },
      ],
    });
    await saveWebTourDraft(draft([pic('a.png')]) as never);
    expect(h.docs.get('building_web_tours/w1')?.webRevisionPictures).toEqual([
      { path: 'web_tour_pictures/w1/kept.png', until },
    ]);
  });

  it('still writes when the stored copy cannot be read (offline)', async () => {
    const until = Date.now() + 60_000;
    h.readFails = true;
    await saveWebTourDraft({
      ...draft([]),
      webRevisionPictures: [{ path: 'web_tour_pictures/w1/k.png', until }],
    } as never);
    expect(h.docs.get('building_web_tours/w1')?.webRevisionPictures).toEqual([
      { path: 'web_tour_pictures/w1/k.png', until },
    ]);
  });

  it('writes no revision pictures when there are none', async () => {
    await saveWebTourDraft(draft([]) as never);
    expect(h.docs.get('building_web_tours/w1')).not.toHaveProperty(
      'webRevisionPictures'
    );
  });
});

describe('web tour draft district (AB-904)', () => {
  const PATH = 'building_web_tours/w1';
  const orgIds = () => h.writes.map((w) => w.data.orgId);

  it("stamps a new draft with the author's district, Orono without a claim", async () => {
    await saveWebTourDraft(draft([]) as never);
    h.docs.clear();
    h.stamp = { orgId: 'district2' };
    await saveWebTourDraft(draft([]) as never);
    expect(orgIds()).toEqual(['orono', 'district2']);
  });

  it("keeps the stored district when another district's admin saves", async () => {
    h.docs.set(PATH, { ...draft([]), orgId: 'district2' });
    await saveWebTourDraft(draft([]) as never);
    h.docs.set(PATH, draft([]));
    h.stamp = { orgId: 'district2' };
    await saveWebTourDraft(draft([]) as never);
    expect(orgIds()).toEqual(['district2', 'orono']);
  });

  it('keeps the loaded district when the stored copy cannot be read', async () => {
    h.readFails = true;
    await saveWebTourDraft({ ...draft([]), orgId: 'district2' } as never);
    expect(orgIds()).toEqual(['district2']);
  });

  const seedList = () => {
    h.docs.set('building_web_tours/old', draft([]));
    h.docs.set('building_web_tours/orono', { ...draft([]), orgId: 'orono' });
    h.docs.set('building_web_tours/d2', { ...draft([]), orgId: 'district2' });
  };
  const synced = (orgId: string) => ({
    source: 'organizationMembersSync',
    orgId,
    roleId: 'domain_admin',
  });
  const everything = { name: 'building_web_tours', filters: [] };

  it.each([
    ['an Orono admin', synced('orono')],
    ['a tour author', null],
  ])('lists old unstamped drafts for %s', async (_who, adminDoc) => {
    seedList();
    const listed = await listWebTourDrafts(adminDoc);
    expect(listed.map((s) => s.id)).toEqual(['old', 'orono']);
    expect(h.queries).toEqual([everything]);
  });

  it("asks only for another district's own drafts", async () => {
    seedList();
    h.stamp = { orgId: 'district2' };
    const listed = await listWebTourDrafts(synced('district2'));
    expect(listed.map((s) => s.id)).toEqual(['d2']);
    expect(h.queries).toEqual([
      { ...everything, filters: [['orgId', 'district2']] },
    ]);
  });

  it('lists every district for a hand-made admin', async () => {
    seedList();
    expect(await listWebTourDrafts({})).toHaveLength(3);
  });

  it('watches the same drafts and stops cleanly', async () => {
    seedList();
    const onChange = vi.fn<(sets: { id: string }[]) => void>();
    const stop = watchWebTourDrafts(synced('orono'), onChange);
    await vi.waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls[0][0].map((s) => s.id)).toEqual([
      'old',
      'orono',
    ]);
    stop();
    expect(h.unsubscribe).toHaveBeenCalledTimes(1);
    watchWebTourDrafts(synced('orono'), onChange)();
    await Promise.resolve();
    await Promise.resolve();
    expect(h.queries).toHaveLength(1);
  });
});

describe('saveWebTourDraft author', () => {
  it('stamps the signed-in person on a first save and keeps them on later saves', async () => {
    await saveWebTourDraft(draft([]) as never);
    expect(h.docs.get('building_web_tours/w1')).toMatchObject({
      authorUid: 'u1',
      authorName: 'Pat Lee',
    });
    h.docs.set('building_web_tours/w1', {
      ...draft([]),
      authorUid: 'u0',
      authorName: 'First Author',
    });
    await saveWebTourDraft({ ...draft([]), authorUid: 'u9' } as never);
    expect(h.docs.get('building_web_tours/w1')).toMatchObject({
      authorUid: 'u0',
      authorName: 'First Author',
    });
  });

  it('leaves an older tour and an offline save without an author', async () => {
    h.docs.set('building_web_tours/w1', draft([]));
    await saveWebTourDraft(draft([]) as never);
    expect(h.docs.get('building_web_tours/w1')).not.toHaveProperty('authorUid');
    h.docs.delete('building_web_tours/w1');
    h.readFails = true;
    await saveWebTourDraft(draft([]) as never);
    expect(h.docs.get('building_web_tours/w1')).not.toHaveProperty('authorUid');
  });
});

describe('saveWebTourDraft base', () => {
  const PATH = 'building_web_tours/w1';

  it('saves when the stored copy is the one the editor loaded', async () => {
    h.docs.set(PATH, { ...draft([]), updatedAt: 50 });
    await saveWebTourDraft(draft([pic('a.png')]) as never, { base: 50 });
    expect(h.writes).toHaveLength(1);
  });

  it("refuses to overwrite someone else's later save", async () => {
    h.docs.set(PATH, { ...draft([]), updatedAt: 60 });
    await expect(
      saveWebTourDraft(draft([pic('a.png')]) as never, { base: 50 })
    ).rejects.toBeInstanceOf(WebTourSaveConflict);
    expect(h.writes).toHaveLength(0);
  });

  it("saves over this page's own earlier save", async () => {
    h.docs.set(PATH, { ...draft([]), updatedAt: 50 });
    await saveWebTourDraft(draft([]) as never, { base: 50 });
    await saveWebTourDraft(draft([pic('a.png')]) as never, { base: 50 });
    expect(h.writes).toHaveLength(2);
  });

  it('saves offline, when the stored copy cannot be read', async () => {
    h.docs.set(PATH, { ...draft([]), updatedAt: 60 });
    h.readFails = true;
    await saveWebTourDraft(draft([]) as never, { base: 50 });
    expect(h.writes).toHaveLength(1);
  });

  it('saves over anything without a base', async () => {
    h.docs.set(PATH, { ...draft([]), updatedAt: 60 });
    await saveWebTourDraft(draft([]) as never);
    expect(h.writes).toHaveLength(1);
  });
});

describe('saveWebTourDraft changed by', () => {
  it('records who saved last, apart from the author', async () => {
    h.docs.set('building_web_tours/w1', {
      ...draft([]),
      authorUid: 'u0',
      authorName: 'First Author',
    });
    await saveWebTourDraft(draft([]) as never);
    expect(h.docs.get('building_web_tours/w1')).toMatchObject({
      authorUid: 'u0',
      updatedByUid: 'u1',
      updatedByName: 'Pat Lee',
    });
  });

  it('writes no last editor when nobody is signed in', async () => {
    const signedIn = auth.currentUser;
    (auth as { currentUser: unknown }).currentUser = null;
    try {
      await saveWebTourDraft(draft([]) as never);
    } finally {
      (auth as { currentUser: unknown }).currentUser = signedIn;
    }
    const saved = h.docs.get('building_web_tours/w1');
    expect(saved).not.toHaveProperty('updatedByUid');
    expect(saved).not.toHaveProperty('updatedByName');
  });
});

describe('duplicateWebTourDraft', () => {
  it('copies pictures into the new set and saves the copy', async () => {
    vi.mocked(getBytes).mockResolvedValue(new ArrayBuffer(4));
    const copy = await duplicateWebTourDraft(
      draft([{ id: 's1', ...pic('a.png') }]) as never
    );
    expect(copy.title).toBe('Gradebook (Copy)');
    const path = copy.steps[0].web?.picture?.path ?? '';
    expect(isWebTourPicturePath(copy.id, path)).toBe(true);
    expect(h.writes.map((w) => w.path)).toEqual([
      `building_web_tours/${copy.id}`,
    ]);
  });

  it("keeps each picture's hand-blur marker, true or false, in the copy", async () => {
    vi.mocked(getBytes).mockResolvedValue(new ArrayBuffer(4));
    const marked = (name: string, handBlurred: boolean) => {
      const { web } = pic(name);
      return { web: { picture: { ...web.picture, handBlurred } } };
    };
    const copy = await duplicateWebTourDraft(
      draft([
        { id: 's1', ...marked('a.png', false) },
        { id: 's2', ...marked('b.png', true) },
      ]) as never
    );
    expect(copy.steps.map((s) => s.web?.picture?.handBlurred)).toEqual([
      false,
      true,
    ]);
  });

  it('removes the pictures it copied when one upload fails', async () => {
    vi.mocked(getBytes).mockResolvedValue(new ArrayBuffer(4));
    vi.mocked(uploadBytes)
      .mockResolvedValueOnce({} as never)
      .mockRejectedValueOnce(new Error('offline'));
    await expect(
      duplicateWebTourDraft(
        draft([
          { id: 's1', ...pic('a.png') },
          { id: 's2', ...pic('b.png') },
        ]) as never
      )
    ).rejects.toThrow('offline');
    expect(h.writes).toEqual([]);
    expect(h.deleted).toHaveLength(1);
    expect(h.deleted[0].startsWith('web_tour_pictures/')).toBe(true);
    expect(h.deleted[0]).not.toContain('/w1/');
  });
});

describe('sweepWebTourPictures', () => {
  const NOW = 1_000_000_000_000;
  const P = (name: string) => `web_tour_pictures/w1/${name}`;
  beforeEach(() => {
    h.files = [
      'draft.png',
      'live.png',
      'orphan.png',
      'fresh.png',
      'blurred-over.png',
    ].map(P);
    h.created.set(P('orphan.png'), NOW - ORPHAN_GRACE_MS - 1);
    h.created.set(P('fresh.png'), NOW - 1000);
    h.created.set(P('blurred-over.png'), NOW - 1000);
    h.docs.set('building_web_tours/w1', draft([pic('draft.png')]));
    h.docs.set('building_guided_learning_tours/w1', {
      surface: 'web',
      set: { steps: [pic('live.png')] },
    });
  });

  it('deletes an old picture nothing uses, and keeps the draft, published and young ones', async () => {
    const gone = await sweepWebTourPictures('w1', {}, NOW);
    expect(gone).toEqual([P('orphan.png')]);
    expect(h.deleted).toEqual([P('orphan.png')]);
  });

  it("deletes the editor's own replaced picture at once, unless something still uses it", async () => {
    await sweepWebTourPictures(
      'w1',
      { replaced: [P('blurred-over.png'), P('draft.png')] },
      NOW
    );
    expect(h.deleted.sort()).toEqual([P('blurred-over.png'), P('orphan.png')]);
  });

  it('keeps what the caller can still bring back', async () => {
    await sweepWebTourPictures(
      'w1',
      { keep: [P('orphan.png')], replaced: [P('blurred-over.png')] },
      NOW
    );
    expect(h.deleted).toEqual([P('blurred-over.png')]);
  });

  it('keeps a picture a Claude revision references, and drops it once the revision expires (X18)', async () => {
    h.docs.set('building_web_tours/w1', {
      ...draft([pic('draft.png')]),
      webRevisionPictures: [
        { path: P('orphan.png'), until: NOW + 1 },
        { path: P('blurred-over.png'), until: NOW + 1 },
        { path: 'web_tour_pictures/other/x.png', until: NOW + 1 },
      ],
    });
    await sweepWebTourPictures(
      'w1',
      { replaced: [P('blurred-over.png')] },
      NOW
    );
    expect(h.deleted).toEqual([]);
    await sweepWebTourPictures('w1', {}, NOW + 86_400_000);
    expect(h.deleted).not.toContain(P('orphan.png'));
    await sweepWebTourPictures('w1', {}, NOW + 86_400_000 + 1);
    expect(h.deleted).toContain(P('orphan.png'));
  });

  it("keeps the pictures of an admin's own run of the live version (AB-699)", async () => {
    h.docs.set('building_guided_learning_tours/w1', {
      surface: 'web',
      publishedAt: 5,
      set: { steps: [pic('live.png')] },
    });
    const run = {
      v: 5,
      startedAt: 1,
      furthest: 0,
      done: true,
      misses: ['a'],
      surface: 'web',
      admin: true,
      pictures: { a: { path: P('orphan.png'), w: 1, h: 1 } },
    };
    const runs = 'building_guided_learning_tours/w1/runs';
    h.docs.set(`${runs}/u1`, run);
    expect(await sweepWebTourPictures('w1', {}, NOW)).toEqual([]);
    expect(h.queries).toEqual([{ name: runs, filters: [['admin', true]] }]);
    h.docs.set(`${runs}/u1`, { ...run, v: 4 });
    expect(await sweepWebTourPictures('w1', {}, NOW)).toEqual([
      P('orphan.png'),
    ]);
  });

  it('leaves a deleted tour to the server', async () => {
    h.docs.delete('building_web_tours/w1');
    expect(await sweepWebTourPictures('w1', {}, NOW)).toEqual([]);
    expect(h.deleted).toEqual([]);
  });
});

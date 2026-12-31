import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const store = new Map<string, Record<string, unknown>>();
  const deleted: string[] = [];
  const collection = (name: string) => ({
    doc: (id: string) => {
      const path = `${name}/${id}`;
      return {
        get: () =>
          Promise.resolve({
            exists: store.has(path),
            get: (field: string) => store.get(path)?.[field],
          }),
        delete: () => Promise.resolve(void store.delete(path)),
      };
    },
  });
  const db = {
    collection,
    doc: (path: string) => ({
      collection: (name: string) => collection(`${path}/${name}`),
    }),
  };
  return { store, deleted, db };
});

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(() => h.db),
  storage: vi.fn(() => ({
    bucket: () => ({
      deleteFiles: ({ prefix }: { prefix: string }) =>
        Promise.resolve(void h.deleted.push(prefix)),
    }),
  })),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentDeleted: vi.fn((_opts: unknown, handler: unknown) => handler),
  onDocumentWritten: vi.fn(),
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}));

import { webTourCleanup } from './webTours';

type TriggerHandler = (event: {
  params: { setId: string };
  data?: { get: (field: string) => unknown };
}) => Promise<void>;
const trigger = webTourCleanup as unknown as TriggerHandler;
const SNAP = 'building_guided_learning_tours';
const LINK = 'admin_settings/tour_public_links/tours';

beforeEach(() => {
  h.store.clear();
  h.deleted.length = 0;
});

describe('webTourCleanup', () => {
  it('deletes the web snapshot and the picture folder when the draft is deleted', async () => {
    h.store.set(`${SNAP}/w1`, { surface: 'web', set: {} });
    h.store.set('freshservice_articles/w1', { articleId: 7 });
    h.store.set(`${LINK}/w1`, { kind: 'web' });
    await trigger({ params: { setId: 'w1' } });
    expect(h.store.has(`${SNAP}/w1`)).toBe(false);
    expect(h.store.has('freshservice_articles/w1')).toBe(false);
    expect(h.store.has(`${LINK}/w1`)).toBe(false);
    expect(h.deleted).toEqual(['web_tour_pictures/w1/']);
  });

  it("leaves everything when the draft was another district's than the published tour (AB-904)", async () => {
    h.store.set(`${SNAP}/w1`, { surface: 'web', set: {} });
    h.store.set(`${LINK}/w1`, { kind: 'web' });
    await trigger({
      params: { setId: 'w1' },
      data: { get: () => 'district2' },
    });
    expect(h.store.has(`${SNAP}/w1`)).toBe(true);
    expect(h.store.has(`${LINK}/w1`)).toBe(true);
    expect(h.deleted).toEqual([]);
  });

  it("cleans up another district's own tour, and an unstamped Orono draft with a stamped tour", async () => {
    h.store.set(`${SNAP}/d2`, { surface: 'web', orgId: 'district2' });
    await trigger({
      params: { setId: 'd2' },
      data: { get: () => 'district2' },
    });
    h.store.set(`${SNAP}/w1`, { surface: 'web', orgId: 'orono' });
    await trigger({ params: { setId: 'w1' }, data: { get: () => undefined } });
    expect(h.store.size).toBe(0);
    expect(h.deleted).toEqual([
      'web_tour_pictures/d2/',
      'web_tour_pictures/w1/',
    ]);
  });

  it('never deletes a SpartBoard snapshot that shares the id', async () => {
    h.store.set(`${SNAP}/s1`, { set: {} });
    await trigger({ params: { setId: 's1' } });
    expect(h.store.has(`${SNAP}/s1`)).toBe(true);
    expect(h.deleted).toEqual(['web_tour_pictures/s1/']);
  });

  it('keeps a published SpartBoard tour’s link and article records at the same id', async () => {
    h.store.set(`${SNAP}/s1`, { set: {} });
    h.store.set('building_guided_learning/s1', { title: 'Live' });
    h.store.set('freshservice_articles/s1', { articleId: 7 });
    h.store.set(`${LINK}/s1`, { kind: 'live' });
    await trigger({ params: { setId: 's1' } });
    expect(h.store.has(`${SNAP}/s1`)).toBe(true);
    expect(h.store.has('freshservice_articles/s1')).toBe(true);
    expect(h.store.has(`${LINK}/s1`)).toBe(true);
  });

  it('keeps an unpublished SpartBoard tour’s records at the same id', async () => {
    h.store.set('building_guided_learning/s2', { title: 'Live' });
    h.store.set('freshservice_articles/s2', { articleId: 7 });
    h.store.set(`${LINK}/s2`, { kind: 'live', off: { reason: 'unpublished' } });
    await trigger({ params: { setId: 's2' } });
    expect(h.store.has('freshservice_articles/s2')).toBe(true);
    expect(h.store.has(`${LINK}/s2`)).toBe(true);
  });

  it('never deletes a link record that is not a web tour’s', async () => {
    h.store.set(`${LINK}/w2`, { kind: 'live' });
    await trigger({ params: { setId: 'w2' } });
    expect(h.store.has(`${LINK}/w2`)).toBe(true);
  });

  it('does nothing when the draft was re-created before the trigger ran', async () => {
    h.store.set(`${SNAP}/w1`, { surface: 'web', set: {} });
    h.store.set('building_web_tours/w1', { title: 'again' });
    h.store.set(`${LINK}/w1`, { on: true });
    await trigger({ params: { setId: 'w1' } });
    expect(h.store.has(`${SNAP}/w1`)).toBe(true);
    expect(h.store.has(`${LINK}/w1`)).toBe(true);
    expect(h.deleted).toEqual([]);
  });
});

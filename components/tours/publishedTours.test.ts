import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuidedLearningSet } from '@/types';

const h = vi.hoisted(() => ({
  docs: new Map<string, unknown>(),
  loadBuildingSet: vi.fn(),
  stamp: {},
}));

const snapOf = (id: string) => ({
  exists: () => h.docs.has(id),
  data: () => h.docs.get(id),
});

vi.mock('@/config/firebase', () => ({ db: {}, isConfigured: true }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, coll: string, id: string) => ({ id, coll }),
  getDoc: (ref: { id: string }) => Promise.resolve(snapOf(ref.id)),
  setDoc: (ref: { id: string }, data: unknown) => {
    h.docs.set(ref.id, data);
    return Promise.resolve();
  },
  updateDoc: (ref: { id: string }, patch: Record<string, unknown>) => {
    const next = { ...(h.docs.get(ref.id) as Record<string, unknown>) };
    for (const [k, v] of Object.entries(patch)) {
      if (v === 'DELETE') delete next[k];
      else next[k] = v;
    }
    h.docs.set(ref.id, next);
    return Promise.resolve();
  },
  deleteField: () => 'DELETE',
  onSnapshot: vi.fn(),
}));
vi.mock('@/utils/sessionDistrict', () => ({
  sessionDistrictStamp: () => Promise.resolve(h.stamp),
}));
vi.mock('@/hooks/useGuidedLearning', () => ({
  loadBuildingSet: h.loadBuildingSet,
}));

import { onSnapshot } from 'firebase/firestore';
import { parsePublishedTour } from './tourSnapshot';
import {
  __resetPublishedToursForTests,
  isTourRunnable,
  loadPublishedTour,
  loadRunnableTour,
  clearStudentTourMarker,
  publishTour,
  watchTours,
} from './publishedTours';

const tourSet = (label: string, extra: Partial<GuidedLearningSet> = {}) =>
  ({
    id: 'set-1',
    title: 'Boards',
    mode: 'guided',
    imageUrls: ['https://i/1.png'],
    imagePaths: ['users/a/hotspot_images/1.png'],
    steps: [
      {
        id: 's1',
        label,
        xPct: 1,
        yPct: 1,
        imageIndex: 0,
        interactionType: 'tooltip',
        tour: { anchor: 'sidebar.boards', action: 'click' },
      },
    ],
    tourSetup: { widgets: ['clock'] },
    watchPace: 'calm',
    welcomeEnabled: true,
    welcomeMessage: 'Welcome',
    createdAt: 1,
    updatedAt: 2,
    authorUid: 'u1',
    ...extra,
  }) as GuidedLearningSet;

beforeEach(() => {
  h.docs.clear();
  h.docs.set('_meta', { seededAt: 1 });
  h.loadBuildingSet.mockReset();
  h.stamp = {};
});

describe('publishTour', () => {
  it('writes the tour content with publishedAt, without bookkeeping fields', async () => {
    await publishTour(tourSet('Open boards'), 'admin-uid');
    const written = h.docs.get('set-1') as {
      set: Record<string, unknown>;
      publishedAt: number;
      publishedBy: string;
    };
    expect(written.publishedBy).toBe('admin-uid');
    expect(typeof written.publishedAt).toBe('number');
    expect(written.set).toMatchObject({
      id: 'set-1',
      mode: 'guided',
      watchPace: 'calm',
      welcomeMessage: 'Welcome',
      tourSetup: { widgets: ['clock'] },
    });
    expect(written.set).not.toHaveProperty('imagePaths');
    expect(written.set).not.toHaveProperty('authorUid');
    expect(written.set).not.toHaveProperty('updatedAt');
  });
});

describe('publishTour district', () => {
  it("stamps an Orono publish 'orono', at the top level only", async () => {
    await publishTour(tourSet('Open boards'), 'admin-uid');
    expect(h.docs.get('set-1')).toMatchObject({ orgId: 'orono' });
  });

  it("stamps the publisher's district on an unstamped set", async () => {
    h.stamp = { orgId: 'wayzata' };
    await publishTour(tourSet('Open boards'), 'admin-uid');
    expect(h.docs.get('set-1')).toMatchObject({ orgId: 'wayzata' });
  });

  it("keeps the set's own district when another district's admin publishes it", async () => {
    const set = { ...tourSet('Open boards'), orgId: 'wayzata' };
    await publishTour(set, 'admin-uid');
    expect(h.docs.get('set-1')).toMatchObject({ orgId: 'wayzata' });
    expect((h.docs.get('set-1') as { set: object }).set).not.toHaveProperty(
      'orgId'
    );
  });
});

describe('publishTour audience', () => {
  it('marks a students tour, the marker the student read rule checks', async () => {
    await publishTour(tourSet('Students'), 'admin-uid', 'students');
    expect(h.docs.get('set-1')).toMatchObject({ audience: 'students' });
    expect(parsePublishedTour('set-1', h.docs.get('set-1'))?.audience).toBe(
      'students'
    );
  });

  it('takes the students marker off and keeps the tour', async () => {
    await publishTour(tourSet('Students'), 'admin-uid', 'students');
    await clearStudentTourMarker('set-1');
    expect(h.docs.get('set-1')).not.toHaveProperty('audience');
    expect(h.docs.get('set-1')).toHaveProperty('set');
  });

  it('leaves teacher and substitute tours unmarked', async () => {
    await publishTour(tourSet('Subs'), 'admin-uid', 'subs');
    expect(h.docs.get('set-1')).not.toHaveProperty('audience');
  });
});

describe('loadRunnableTour', () => {
  it('runs the published snapshot, not later Studio edits', async () => {
    await publishTour(tourSet('Published words'), 'admin-uid');
    h.loadBuildingSet.mockResolvedValue(tourSet('Unpublished edit'));
    const set = await loadRunnableTour('set-1');
    expect(set?.steps[0].label).toBe('Published words');
    expect(h.loadBuildingSet).not.toHaveBeenCalled();
  });

  it('runs the new version once it is republished', async () => {
    await publishTour(tourSet('First'), 'admin-uid');
    await publishTour(tourSet('Second'), 'admin-uid');
    expect((await loadRunnableTour('set-1'))?.steps[0].label).toBe('Second');
  });

  it('runs nothing for a never-published tour once the one-time publish ran', async () => {
    h.loadBuildingSet.mockResolvedValue(tourSet('Draft only'));
    expect(await loadRunnableTour('set-1')).toBeNull();
    expect(h.loadBuildingSet).not.toHaveBeenCalled();
  });

  it('falls back to the saved set until the one-time publish marker exists', async () => {
    h.docs.clear();
    h.loadBuildingSet.mockResolvedValue(tourSet('Legacy'));
    expect((await loadRunnableTour('set-1'))?.steps[0].label).toBe('Legacy');
  });

  it('does not fall back for a malformed published doc', async () => {
    h.docs.delete('_meta');
    h.docs.set('set-1', { set: 'nope' });
    h.loadBuildingSet.mockResolvedValue(tourSet('Legacy'));
    expect(await loadRunnableTour('set-1')).toBeNull();
  });
});

describe('web tours', () => {
  const webStep = {
    id: 'w1',
    label: 'Open grades',
    xPct: 0,
    yPct: 0,
    imageIndex: 0,
    interactionType: 'tooltip' as const,
    web: {
      urlPattern: 'https://app.schoology.com/course/*',
      locator: { role: 'link', name: 'Grades' },
      action: 'click' as const,
    },
  };
  const webSet = () =>
    tourSet('unused', { mode: 'tour', surface: 'web', steps: [webStep] });

  it('never runs a snapshot marked web at the top level', async () => {
    h.docs.set('set-1', {
      set: { ...tourSet('Looks like a board tour'), mode: 'tour' },
      surface: 'web',
      publishedAt: 5,
    });
    expect(await loadRunnableTour('set-1')).toBeNull();
    expect((await loadPublishedTour('set-1'))?.set.surface).toBe('web');
  });

  it('never runs a snapshot whose set is a web tour', async () => {
    h.docs.set('set-1', { set: webSet(), publishedAt: 5 });
    expect(await loadRunnableTour('set-1')).toBeNull();
  });

  it('never runs a web set from the pre-publishing fallback', async () => {
    h.docs.clear();
    h.loadBuildingSet.mockResolvedValue(webSet());
    expect(await loadRunnableTour('set-1')).toBeNull();
  });

  it('reports a watched web snapshot as not runnable, even with board steps', () => {
    __resetPublishedToursForTests();
    vi.mocked(onSnapshot).mockImplementation(((
      ref: { id: string },
      next: (snap: ReturnType<typeof snapOf>) => void
    ) => {
      next(snapOf(ref.id));
      return () => undefined;
    }) as unknown as typeof onSnapshot);
    h.docs.set('set-1', {
      set: { ...tourSet('Board step'), mode: 'tour' },
      surface: 'web',
      publishedAt: 5,
    });
    h.docs.set('set-2', {
      set: { ...tourSet('Board step'), mode: 'tour' },
      publishedAt: 5,
    });
    const stop = watchTours(['set-1', 'set-2'], () => undefined);
    expect(isTourRunnable('set-1')).toBe(false);
    expect(isTourRunnable('set-2')).toBe(true);
    stop();
    __resetPublishedToursForTests();
  });
});

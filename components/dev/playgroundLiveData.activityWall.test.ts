import { describe, expect, it } from 'vitest';
import { liveDataFor } from './playgroundLiveData';
import { TYPICAL_WALLS } from './widgetGrader/fixtures/activityWallSamples';
import { HARNESS_UID } from './widgetGrader/fixtures/types';

describe('Playground live data for Activity Wall', () => {
  const data = liveDataFor('activity-wall');

  it('gives every sample wall its session, and one wall a gallery link to show in Share', () => {
    if (!data) throw new Error('no Activity Wall data');
    for (const { entry } of TYPICAL_WALLS)
      expect(
        data.firestoreDocs[`activity_wall_sessions/${HARNESS_UID}_${entry.id}`]
      ).toBeDefined();
    const shared = Object.entries(data.firestoreDocs).filter(
      ([path, d]) =>
        /^activity_wall_sessions\/[^/]+$/.test(path) &&
        typeof d.latestShareId === 'string'
    );
    expect(shared).toHaveLength(1);
    const shareId = String(shared[0][1].latestShareId);
    const share = data.firestoreDocs[`shared_activity_walls/${shareId}`];
    expect(share?.sessionId).toBe(shared[0][1].id);
  });

  it('puts likes and comments on the shared wall', () => {
    if (!data) throw new Error('no Activity Wall data');
    const paths = Object.keys(data.firestoreDocs);
    expect(paths.some((p) => p.includes('/likes/'))).toBe(true);
    expect(paths.some((p) => p.includes('/comments/'))).toBe(true);
  });
});

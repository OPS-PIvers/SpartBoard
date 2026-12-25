import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ attempts: 0 }));
vi.mock('./LiveTourRunner', () => {
  h.attempts++;
  if (h.attempts === 1) throw new Error('Failed to fetch');
  return { LiveTourRunner: () => null };
});

import {
  loadLiveTourRunner,
  preloadLiveTourRunner,
} from './liveTourRunnerLoader';

it('forgets a failed download so the next tour tries again', async () => {
  await expect(loadLiveTourRunner()).rejects.toThrow();
  const { LiveTourRunner } = await loadLiveTourRunner();
  expect(LiveTourRunner).toBeTypeOf('function');
  preloadLiveTourRunner();
  await loadLiveTourRunner();
  expect(h.attempts).toBe(2);
});

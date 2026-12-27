import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ attempts: 0, reloadHandled: [] as boolean[] }));
vi.mock('./LiveTourRunner', async () => {
  const { handlePreloadError } = await import('@/utils/chunkLoadError');
  h.attempts++;
  if (h.attempts === 1) {
    const preloadError = new Event('vite:preloadError', { cancelable: true });
    handlePreloadError(preloadError);
    h.reloadHandled.push(preloadError.defaultPrevented);
    throw new Error('Failed to fetch');
  }
  return { LiveTourRunner: () => null };
});

import {
  loadLiveTourRunner,
  preloadLiveTourRunner,
} from './liveTourRunnerLoader';

it('leaves the board alone on a failed download and tries again next time', async () => {
  await expect(loadLiveTourRunner()).rejects.toThrow();
  expect(h.reloadHandled).toEqual([false]);
  const { LiveTourRunner } = await loadLiveTourRunner();
  expect(LiveTourRunner).toBeTypeOf('function');
  preloadLiveTourRunner();
  await loadLiveTourRunner();
  expect(h.attempts).toBe(2);
});

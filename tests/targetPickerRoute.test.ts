import { describe, expect, it } from 'vitest';
import { tourAnchorRoutes } from '@/config/tourAnchorRoutes';

describe('learning target picker route', () => {
  it('does not route an editor picker step through the sidebar', () => {
    const routes = tourAnchorRoutes('target-picker.apply');
    for (const route of routes)
      expect(route.path[0]).not.toBe('sidebar.open-menu');
  });
});

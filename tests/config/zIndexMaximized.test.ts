import { describe, expect, it } from 'vitest';
import { Z_INDEX } from '@/config/zIndex';

describe('Z_INDEX.maximized', () => {
  it('sits under every modal tier, so dialogs a maximized widget opens show on top', () => {
    const dialogLayers = [
      'modal',
      'modalContent',
      'modalNested',
      'modalNestedContent',
      'modalDeep',
      'modalDeepContent',
      'popover',
      'toast',
      'dialog',
    ] as const;
    for (const layer of dialogLayers) {
      expect(Z_INDEX[layer], layer).toBeGreaterThan(Z_INDEX.maximized);
    }
  });

  it('still covers the board chrome', () => {
    const boardLayers = [
      'widgetDrag',
      'dock',
      'sidebar',
      'header',
      'drawer',
      'toolMenu',
      'announcementMaximized',
      'snapPreview',
      'systemBanner',
    ] as const;
    for (const layer of boardLayers) {
      expect(Z_INDEX[layer], layer).toBeLessThan(Z_INDEX.maximized);
    }
  });
});

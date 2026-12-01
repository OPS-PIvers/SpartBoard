import { describe, expect, it } from 'vitest';
import type { WidgetData } from '@/types';
import { duplicatedWidgetConfig } from './duplicatedWidgetConfig';

const widget = (type: string, config: Record<string, unknown>) =>
  ({ id: 'w1', type, config }) as unknown as WidgetData;

describe('duplicatedWidgetConfig', () => {
  it('gives a Next Up copy no queue file and leaves the original alone', () => {
    const original = widget('nextUp', {
      activeDriveFileId: 'file-1',
      sessionName: 'Help Queue',
      isActive: true,
      createdAt: 5,
      lastUpdated: 6,
      displayCount: 3,
    });
    const copy = duplicatedWidgetConfig(original) as unknown as Record<
      string,
      unknown
    >;
    expect(copy).toMatchObject({
      activeDriveFileId: null,
      isActive: false,
      sessionName: null,
      displayCount: 3,
    });
    expect(original.config).toMatchObject({
      activeDriveFileId: 'file-1',
      isActive: true,
    });
  });

  it('copies other widgets unchanged', () => {
    const original = widget('sticky', { text: 'hi' });
    expect(duplicatedWidgetConfig(original)).toEqual({ text: 'hi' });
  });
});

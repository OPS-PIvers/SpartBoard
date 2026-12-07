import { describe, expect, it } from 'vitest';
import type { WidgetData } from '@/types';
import type { Dashboard } from '@/types';
import {
  duplicatedWidgetConfig,
  withOwnNextUpSessions,
} from './duplicatedWidgetConfig';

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

  it('gives board-copy Next Ups new ids and remaps Connections', () => {
    const board = {
      widgets: [
        widget('nextUp', { activeDriveFileId: 'f', isActive: true }),
        { ...widget('sticky', { text: 'hi' }), id: 'w2' },
      ],
      connections: [
        { id: 'c1', kind: 'follow', leaderId: 'w1', followerId: 'w2' },
        {
          id: 'c2',
          kind: 'sequence',
          repeat: 'once',
          steps: [
            { id: 's', actions: [{ widgetId: 'w1', action: 'next' }] },
            { id: 't', actions: [{ widgetId: 'w2', action: 'x' }] },
          ],
        },
      ],
      settings: { spotlightWidgetId: 'w1' },
    } as unknown as Dashboard;
    const copy = withOwnNextUpSessions(board);
    const [nu, sticky] = copy.widgets;
    expect(nu.id).not.toBe('w1');
    expect(sticky.id).toBe('w2');
    expect(nu.config).toMatchObject({ activeDriveFileId: null });
    expect(copy.connections).toMatchObject([
      { leaderId: nu.id, followerId: 'w2' },
      {
        steps: [
          { actions: [{ widgetId: nu.id }] },
          { actions: [{ widgetId: 'w2' }] },
        ],
      },
    ]);
    expect(copy.settings?.spotlightWidgetId).toBe(nu.id);
    expect(board.widgets[0].id).toBe('w1');
  });

  it('returns a board without Next Up unchanged', () => {
    const board = { widgets: [widget('sticky', {})] } as unknown as Dashboard;
    expect(withOwnNextUpSessions(board)).toBe(board);
  });
});

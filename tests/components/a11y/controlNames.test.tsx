import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import '@/i18n';
import { TrafficLightWidget } from '@/components/widgets/TrafficLightWidget/Widget';
import { MusicSyncField } from '@/components/widgets/MusicWidget/settingsFields';
import { SortableScheduleItem } from '@/components/widgets/Schedule/components/SortableScheduleItem';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import type { WidgetData } from '@/types';

vi.mock('@/context/dashboardCanvasStore', () => ({
  useDashboardActions: () => ({ updateWidget: vi.fn() }),
}));
vi.mock('@/hooks/useMusicStations', () => ({
  useMusicStations: () => ({ stations: [] }),
}));

describe('control names', () => {
  it('names each traffic light and marks the lit one', () => {
    render(
      <TrafficLightWidget
        widget={
          {
            id: 'w',
            type: 'traffic',
            config: { active: 'yellow' },
          } as unknown as WidgetData
        }
      />
    );
    for (const name of ['Red', 'Yellow', 'Green'])
      expect(screen.getByRole('button', { name })).toHaveAttribute(
        'aria-pressed',
        String(name === 'Yellow')
      );
  });

  it('names the music sync switch', () => {
    const ctx = {
      id: 'f',
      config: {},
      widget: { id: 'w', type: 'music' },
      updateConfig: vi.fn(),
      t: (key: string) => key,
    } as unknown as CustomRenderCtx;
    render(<MusicSyncField ctx={ctx} />);
    expect(
      screen.getByRole('switch', {
        name: 'widgetSettings.music.syncWithTimeTool',
      })
    ).toBeInTheDocument();
  });

  it('names the schedule drag handle and time fields', () => {
    render(
      <DndContext>
        <SortableContext items={['e1']}>
          <SortableScheduleItem
            item={{ id: 'e1', task: 'Math', mode: 'clock' }}
            onUpdate={vi.fn()}
            onDelete={vi.fn()}
            isExpanded={false}
            onToggleExpand={vi.fn()}
          />
        </SortableContext>
      </DndContext>
    );
    expect(
      screen.getByRole('button', { name: 'Drag to reorder' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Start time')).toHaveAttribute('type', 'time');
    expect(screen.getByLabelText('End time')).toHaveAttribute('type', 'time');
  });
});

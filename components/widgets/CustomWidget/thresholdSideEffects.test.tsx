import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { WidgetData } from '@/types';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { noSubShareKey } from '@/tests/testHelpers/subShareContent';
import { subShareContextValue } from '@/tests/helpers/subShareContext';
import { CustomWidgetWidget } from './Widget';

const addToast = vi.fn();
vi.mock('@/context/dashboardCanvasStore', () => ({
  useDashboardActions: () => ({ addToast }),
}));
vi.mock('@/config/firebase', () => ({ db: {}, isConfigured: true }));

const cell = (
  id: string,
  type: 'cb-button' | 'score',
  config: object,
  colStart: number
) => ({
  id: `cell-${id}`,
  colStart,
  rowStart: 1,
  colSpan: 1,
  rowSpan: 1,
  block: { id, type, config, style: {} },
});

const baseGrid = {
  columns: 2,
  rows: 1,
  cells: [
    cell('btn', 'cb-button', { label: 'Point' }, 1),
    cell('score', 'score', { startValue: 8 }, 2),
  ],
  connections: [
    {
      id: 'c1',
      sourceBlockId: 'btn',
      event: 'on-click',
      targetBlockId: 'score',
      action: 'add-score',
    },
    {
      id: 'c2',
      sourceBlockId: 'score',
      event: 'on-score-reach-10',
      targetBlockId: 'score',
      action: 'show-toast',
      actionPayload: 'Ten points',
    },
  ],
};

const renderGrid = async (gridDefinition: object) => {
  const load = vi.fn().mockResolvedValue({
    doc: { id: 'cw-1', title: 'Pts', mode: 'block', gridDefinition },
  });
  render(
    <SubShareContentContext.Provider
      value={subShareContextValue({
        shareId: 's1',
        version: 0,
        load,
        loadKey: noSubShareKey,
      })}
    >
      <CustomWidgetWidget
        widget={
          {
            id: 'w1',
            type: 'custom-widget',
            config: { customWidgetId: 'cw-1' },
          } as unknown as WidgetData
        }
      />
    </SubShareContentContext.Provider>
  );
  return screen.findByRole('button', { name: /point/i });
};

describe('CustomWidget score threshold', () => {
  it('shows the message once when a button takes the score to 10', async () => {
    const button = await renderGrid(baseGrid);
    fireEvent.click(button);
    expect(addToast).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(addToast).toHaveBeenCalledTimes(1);
    expect(addToast).toHaveBeenCalledWith('Ten points', 'info');
    fireEvent.click(button);
    expect(addToast).toHaveBeenCalledTimes(1);
  });

  it('fires again when a reset and a new reach land in one click', async () => {
    addToast.mockClear();
    const [, threshold] = baseGrid.connections;
    const button = await renderGrid({
      ...baseGrid,
      cells: [baseGrid.cells[0], cell('score', 'score', { startValue: 9 }, 2)],
      connections: [
        {
          id: 'r',
          sourceBlockId: 'btn',
          event: 'on-click',
          targetBlockId: 'score',
          action: 'reset-all',
        },
        baseGrid.connections[0],
        threshold,
      ],
    });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(addToast).toHaveBeenCalledTimes(2);
  });
});

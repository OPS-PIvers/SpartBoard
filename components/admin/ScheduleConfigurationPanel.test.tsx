import { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ScheduleConfigurationPanel } from './ScheduleConfigurationPanel';
import { ScheduleGlobalConfig } from '@/types';
import type { Building } from '@/config/buildings';

const mockUseAdminBuildings = vi.fn<() => Building[]>(() => [
  { id: 'b1', name: 'Building 1', gradeLevels: [], gradeLabel: '' },
  { id: 'b2', name: 'Building 2', gradeLevels: [], gradeLabel: '' },
]);
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockUseAdminBuildings(),
}));

describe('ScheduleConfigurationPanel', () => {
  const mockConfig: ScheduleGlobalConfig = {
    buildingDefaults: {
      b1: {
        buildingId: 'b1',
        items: [],
        schedules: [
          {
            id: 's1',
            name: 'Test Schedule',
            items: [
              {
                id: 'item1',
                task: 'Task 1',
                startTime: '09:00',
                endTime: '10:00',
                mode: 'clock',
              },
            ],
            days: [1, 2],
          },
        ],
      },
    },
  };

  const mockOnChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    mockUseAdminBuildings.mockReturnValue([
      { id: 'b1', name: 'Building 1', gradeLevels: [], gradeLabel: '' },
      { id: 'b2', name: 'Building 2', gradeLevels: [], gradeLabel: '' },
    ]);
  });

  it('renders correctly with initial config', () => {
    render(
      <ScheduleConfigurationPanel config={mockConfig} onChange={mockOnChange} />
    );

    expect(screen.getByText('Building Schedules')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Test Schedule')).toBeInTheDocument();
  });

  it('adds a new schedule', () => {
    render(
      <ScheduleConfigurationPanel config={mockConfig} onChange={mockOnChange} />
    );

    const addScheduleButton = screen.getByText('Add Schedule');
    fireEvent.click(addScheduleButton);

    expect(mockOnChange).toHaveBeenCalled();
    const lastCall = mockOnChange.mock.calls[0][0] as ScheduleGlobalConfig;
    expect(lastCall.buildingDefaults.b1.schedules).toHaveLength(2);
    expect(lastCall.buildingDefaults.b1.schedules?.[1].name).toBe(
      'New Schedule'
    );
  });

  it('edits a schedule and adds an item', () => {
    render(
      <ScheduleConfigurationPanel config={mockConfig} onChange={mockOnChange} />
    );

    const editButton = screen.getByTitle('Edit items');
    fireEvent.click(editButton);

    expect(screen.getByDisplayValue('Test Schedule')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Task 1')).toBeInTheDocument();

    const addEventButton = screen.getByText('Add Event');
    fireEvent.click(addEventButton);

    expect(mockOnChange).toHaveBeenCalled();
    const lastCall = mockOnChange.mock.calls[0][0] as ScheduleGlobalConfig;
    const testSchedule = lastCall.buildingDefaults.b1.schedules?.[0];
    expect(testSchedule?.items).toHaveLength(2);
    expect(testSchedule?.items[1].task).toBe('New Task');
  });

  it('clears legacy items when the migrated legacy schedule is deleted', async () => {
    const legacyConfig: ScheduleGlobalConfig = {
      buildingDefaults: {
        b1: {
          buildingId: 'b1',
          items: [
            {
              id: 'old1',
              task: 'Old task',
              startTime: '09:00',
              endTime: '10:00',
              mode: 'clock',
            },
          ],
          schedules: [],
        },
      },
    };
    render(
      <ScheduleConfigurationPanel
        config={legacyConfig}
        onChange={mockOnChange}
      />
    );

    fireEvent.click(screen.getByTitle('Delete schedule'));

    await waitFor(() => expect(mockOnChange).toHaveBeenCalled());
    const saved = mockOnChange.mock.calls[0][0] as ScheduleGlobalConfig;
    expect(saved.buildingDefaults.b1.schedules).toEqual([]);
    expect(saved.buildingDefaults.b1.items).toEqual([]);
  });

  it('drops special-day overrides that point at a deleted schedule', async () => {
    const base = mockConfig.buildingDefaults.b1;
    const config: ScheduleGlobalConfig = {
      buildingDefaults: {
        b1: {
          ...base,
          schedules: [
            ...(base.schedules ?? []),
            { id: 's2', name: 'Early', items: [], days: [] },
          ],
          dateOverrides: { '2026-11-01': 's1', '2026-11-02': 's2' },
        },
      },
    };
    render(
      <ScheduleConfigurationPanel config={config} onChange={mockOnChange} />
    );

    fireEvent.click(screen.getAllByTitle('Delete schedule')[0]);

    await waitFor(() => expect(mockOnChange).toHaveBeenCalled());
    const saved = mockOnChange.mock.calls[0][0] as ScheduleGlobalConfig;
    expect(saved.buildingDefaults.b1.schedules?.map((s) => s.id)).toEqual([
      's2',
    ]);
    expect(saved.buildingDefaults.b1.dateOverrides).toEqual({
      '2026-11-02': 's2',
    });
  });

  it('sorts items by time when Sort button is clicked', () => {
    const StatefulWrapper = () => {
      const [config, setConfig] = useState(mockConfig);
      return (
        <ScheduleConfigurationPanel
          config={config}
          onChange={(newConfig) => {
            setConfig(newConfig);
            mockOnChange(newConfig);
          }}
        />
      );
    };

    render(<StatefulWrapper />);

    fireEvent.click(screen.getByTitle('Edit items'));

    fireEvent.click(screen.getByText('Add Event'));

    expect(screen.getAllByDisplayValue(/Task/)[0]).toHaveValue('Task 1');
    expect(screen.getAllByDisplayValue(/Task/)[1]).toHaveValue('New Task');

    fireEvent.click(screen.getByText('Sort'));

    const inputs = screen.getAllByDisplayValue(/Task/);
    expect(inputs[0]).toHaveValue('New Task');
    expect(inputs[1]).toHaveValue('Task 1');
  });

  it('switches buildings', () => {
    render(
      <ScheduleConfigurationPanel config={mockConfig} onChange={mockOnChange} />
    );

    const b2Button = screen.getByText('Building 2');
    fireEvent.click(b2Button);

    expect(
      screen.getByText((_content, element) => {
        const hasText = (node: Element) =>
          node.textContent ===
          'Users in Building 2 will be able to copy these default schedules to their dashboard.';
        const nodeHasText = element ? hasText(element) : false;
        const childrenDontHaveText = Array.from(element?.children ?? []).every(
          (child) => !hasText(child)
        );
        return nodeHasText && childrenDontHaveText;
      })
    ).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Test Schedule')).not.toBeInTheDocument();
  });

  it('finds buildingDefaults saved under the canonical id when the org building record resolves to a legacy raw id', () => {
    mockUseAdminBuildings.mockReturnValue([
      {
        id: 'orono-high-school',
        name: 'Orono High',
        gradeLevels: [],
        gradeLabel: '',
      },
    ]);

    const config: ScheduleGlobalConfig = {
      buildingDefaults: {
        high: {
          buildingId: 'high',
          items: [],
          schedules: [
            { id: 's1', name: 'Legacy-Keyed Schedule', items: [], days: [] },
          ],
        },
      },
    };

    render(
      <ScheduleConfigurationPanel config={config} onChange={mockOnChange} />
    );

    expect(
      screen.getByDisplayValue('Legacy-Keyed Schedule')
    ).toBeInTheDocument();
  });

  it('saves building defaults under the canonical building id, not the legacy raw id', () => {
    mockUseAdminBuildings.mockReturnValue([
      {
        id: 'orono-high-school',
        name: 'Orono High',
        gradeLevels: [],
        gradeLabel: '',
      },
    ]);

    const config: ScheduleGlobalConfig = { buildingDefaults: {} };

    render(
      <ScheduleConfigurationPanel config={config} onChange={mockOnChange} />
    );

    fireEvent.click(screen.getByText('Add Schedule'));

    expect(mockOnChange).toHaveBeenCalledTimes(1);
    const updated = mockOnChange.mock.calls[0][0] as ScheduleGlobalConfig;
    expect(updated.buildingDefaults.high?.schedules).toHaveLength(1);
    expect(updated.buildingDefaults['orono-high-school']).toBeUndefined();
  });

  describe('per-period access fields', () => {
    it('marks an item as a class period by giving it an id', () => {
      render(
        <ScheduleConfigurationPanel
          config={mockConfig}
          onChange={mockOnChange}
        />
      );
      fireEvent.click(screen.getByTitle('Edit items'));
      fireEvent.change(screen.getByLabelText('Class period id for Task 1'), {
        target: { value: ' P3 ' },
      });
      const next = mockOnChange.mock.calls.at(-1)?.[0] as ScheduleGlobalConfig;
      expect(next.buildingDefaults.b1.schedules?.[0].items[0]).toMatchObject({
        periodId: 'P3',
        isClassPeriod: true,
      });
    });

    it('adds a special day pointing at a schedule', () => {
      render(
        <ScheduleConfigurationPanel
          config={mockConfig}
          onChange={mockOnChange}
        />
      );
      fireEvent.change(screen.getByLabelText('Special day date'), {
        target: { value: '2026-10-02' },
      });
      fireEvent.click(screen.getByText('Add special day'));
      const next = mockOnChange.mock.calls.at(-1)?.[0] as ScheduleGlobalConfig;
      expect(next.buildingDefaults.b1.dateOverrides).toEqual({
        '2026-10-02': 's1',
      });
    });
  });
});

import { render, screen, fireEvent } from '@testing-library/react';
import { SeatingChartWidget } from './Widget';
import {
  generateColumnsLayout,
  generateHorseshoeLayout,
  generatePodsLayout,
} from './seatingChartLayouts';
import { useDashboard } from '@/context/useDashboard';
import { vi, describe, it, expect, beforeEach, afterEach, Mock } from 'vitest';
import { WidgetData, SeatingChartConfig } from '@/types';
import { DashboardContextValue } from '@/context/DashboardContextValue';

vi.mock('@/context/useDashboard');
const flags = vi.hoisted(() => ({ plans: false }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessFeature: (id: string) =>
      id === 'seating-chart-plans' ? flags.plans : false,
  }),
}));
const gate = vi.hoisted(() => ({ enabled: false }));
vi.mock('@/hooks/useRosterGroupsGate', () => ({
  useRosterGroupsGate: () => gate.enabled,
}));

const mockUpdateWidget = vi.fn();

const mockDashboardContext: Partial<DashboardContextValue> = {
  updateWidget: mockUpdateWidget,
  updateDashboard: vi.fn(),
  rosters: [],
  viewerRosterId: null,
  addToast: vi.fn(),
  zoom: 1,
};

describe('SeatingChartWidget', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useDashboard).mockReturnValue(
      mockDashboardContext as DashboardContextValue
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const createWidget = (): WidgetData => ({
    id: 'test-widget-id',
    type: 'seating-chart',
    config: {
      furniture: [
        {
          id: 'desk-1',
          type: 'desk',
          x: 100,
          y: 100,
          width: 60,
          height: 50,
          rotation: 0,
        },
      ],
      assignments: {},
      gridSize: 20,
      rosterMode: 'class',
    },
    x: 0,
    y: 0,
    w: 800,
    h: 600,
    z: 1,
    flipped: false,
  });

  it('should only call updateWidget on pointerUp, not on pointerMove', () => {
    const widget = createWidget();
    const { container } = render(<SeatingChartWidget widget={widget} />);

    const setupButton = screen.getByText('Setup');
    fireEvent.click(setupButton);

    const furnitureItem = container.querySelector(
      'div[style*="left: 100px"][style*="top: 100px"]'
    );
    expect(furnitureItem).toBeTruthy();

    if (!furnitureItem) throw new Error('Furniture item not found');

    fireEvent.pointerDown(furnitureItem, {
      clientX: 100,
      clientY: 100,
      pointerId: 1,
      bubbles: true,
    });

    fireEvent(
      window,
      new PointerEvent('pointermove', {
        clientX: 120,
        clientY: 120,
        bubbles: true,
      })
    );

    expect(mockUpdateWidget).not.toHaveBeenCalled();

    fireEvent(
      window,
      new PointerEvent('pointerup', {
        bubbles: true,
      })
    );

    expect(mockUpdateWidget).toHaveBeenCalledTimes(1);

    const lastCall = (mockUpdateWidget as Mock).mock.lastCall as [
      string,
      { config: SeatingChartConfig },
    ];
    expect(lastCall).toBeDefined();

    const [id, updates] = lastCall;
    expect(id).toBe('test-widget-id');

    const newFurniture = updates.config.furniture[0];
    expect(newFurniture.x).toBe(120);
    expect(newFurniture.y).toBe(120);
  });

  it('should select an item on click and not deselect it immediately', () => {
    const widget = createWidget();
    const { container } = render(<SeatingChartWidget widget={widget} />);

    const setupButton = screen.getByText('Setup');
    fireEvent.click(setupButton);

    const furnitureItem = container.querySelector(
      'div[style*="left: 100px"][style*="top: 100px"]'
    );
    expect(furnitureItem).toBeTruthy();
    if (!furnitureItem) throw new Error('Furniture item not found');

    fireEvent.pointerDown(furnitureItem);
    fireEvent.pointerUp(window);
    fireEvent.click(furnitureItem);

    expect(furnitureItem.className).toContain('ring-2');
    expect(screen.getByTitle('Rotate Left')).toBeTruthy();
  });

  it('should deselect an item when clicking the canvas', () => {
    const widget = createWidget();
    const { container } = render(<SeatingChartWidget widget={widget} />);

    fireEvent.click(screen.getByText('Setup'));

    const furnitureItem = container.querySelector('div[style*="left: 100px"]');
    const canvas = container.querySelector('.flex-1.relative.bg-white\\/90');

    if (!furnitureItem || !canvas) throw new Error('Elements not found');

    fireEvent.pointerDown(furnitureItem);
    fireEvent.pointerUp(window);
    fireEvent.click(furnitureItem);
    expect(furnitureItem.className).toContain('ring-2');

    fireEvent.click(canvas);

    expect(furnitureItem.className).not.toContain('ring-2');
    expect(screen.queryByTitle('Rotate Left')).toBeNull();
  });

  it('should rotate an item by given delta', async () => {
    const widget = createWidget();
    const { container } = render(<SeatingChartWidget widget={widget} />);

    fireEvent.click(screen.getByText('Setup'));

    const desk1 = container.querySelector('div[style*="left: 100px"]');
    if (!desk1) throw new Error('Desks not found');

    fireEvent.pointerDown(desk1, {
      bubbles: true,
      clientX: 100,
      clientY: 100,
      button: 0,
    });
    fireEvent.pointerUp(window);
    fireEvent.click(desk1);

    const rotateLeftBtn = await screen.findByTitle('Rotate Left');

    mockUpdateWidget.mockClear();

    fireEvent.click(rotateLeftBtn);

    expect(mockUpdateWidget).toHaveBeenCalledTimes(1);
    const lastCall = (mockUpdateWidget as Mock).mock.lastCall as [
      string,
      { config: SeatingChartConfig },
    ];
    const updates = lastCall[1].config.furniture;

    expect(updates[0].rotation).toBe(315);
  });

  it('should delete a selected item', async () => {
    const widget = createWidget();
    const { container } = render(<SeatingChartWidget widget={widget} />);

    fireEvent.click(screen.getByText('Setup'));

    const desk1 = container.querySelector('div[style*="left: 100px"]');
    if (!desk1) throw new Error('Desk not found');

    fireEvent.pointerDown(desk1, {
      clientX: 100,
      clientY: 100,
      button: 0,
      bubbles: true,
    });
    fireEvent.pointerUp(window);
    fireEvent.click(desk1);

    const deleteBtn = await screen.findByTitle('Delete');

    mockUpdateWidget.mockClear();

    fireEvent.click(deleteBtn);

    expect(mockUpdateWidget).toHaveBeenCalledTimes(1);
    const lastCall = (mockUpdateWidget as Mock).mock.lastCall as [
      string,
      { config: SeatingChartConfig },
    ];
    const updates = lastCall[1].config.furniture;

    expect(updates.length).toBe(0);
  });

  it('shows a class picker and no "All assigned!" when no class is selected', () => {
    vi.mocked(useDashboard).mockReturnValue({
      ...mockDashboardContext,
      rosters: [
        { id: 'r1', name: 'Period 1', studentCount: 0, students: [] },
        { id: 'r2', name: 'Period 2', studentCount: 0, students: [] },
      ],
    } as unknown as DashboardContextValue);
    render(<SeatingChartWidget widget={createWidget()} />);
    fireEvent.click(screen.getByText('Assign'));
    expect(screen.getByLabelText('Select class')).toBeInTheDocument();
    expect(screen.getByText('No class selected')).toBeInTheDocument();
    expect(screen.queryByText('All assigned!')).not.toBeInTheDocument();
  });

  it('should apply templates to generate new layouts', () => {
    const widget = createWidget();
    widget.config = {
      ...widget.config,
      rosterMode: 'custom',
      names: 'Student 1\nStudent 2\nStudent 3\nStudent 4',
      template: 'rows',
      templateColumns: 2,
    };

    render(<SeatingChartWidget widget={widget} />);

    fireEvent.click(screen.getByText('Setup'));

    const applyBtn = screen.getByRole('button', { name: 'Apply Layout' });
    fireEvent.click(applyBtn);

    expect(mockUpdateWidget).toHaveBeenCalledTimes(1);
    const lastCall = (mockUpdateWidget as Mock).mock.lastCall as [
      string,
      { config: SeatingChartConfig },
    ];
    const updates = lastCall[1].config.furniture;

    expect(updates.length).toBe(4);
  });
});

const CANVAS_W = 400;
const CANVAS_H = 400;
const GRID = 20;

const allSnapped = (items: { x: number; y: number }[]) =>
  items.every((i) => i.x % GRID === 0 && i.y % GRID === 0);

const allUniqueIds = (items: { id: string }[]) =>
  new Set(items.map((i) => i.id)).size === items.length;

const allDesks = (items: { type: string }[]) =>
  items.every((i) => i.type === 'desk');

describe('generateColumnsLayout', () => {
  it('returns empty array for 0 students', () => {
    expect(generateColumnsLayout(0, 6, CANVAS_W, CANVAS_H, GRID)).toEqual([]);
  });

  it('returns correct desk count for 30 students in 6 columns', () => {
    expect(generateColumnsLayout(30, 6, CANVAS_W, CANVAS_H, GRID)).toHaveLength(
      30
    );
  });

  it('does not exceed student count when columns × desksPerColumn > students', () => {
    expect(generateColumnsLayout(5, 3, CANVAS_W, CANVAS_H, GRID)).toHaveLength(
      5
    );
  });

  it('handles a single student', () => {
    expect(generateColumnsLayout(1, 1, CANVAS_W, CANVAS_H, GRID)).toHaveLength(
      1
    );
  });

  it('snaps all positions to the grid', () => {
    expect(
      allSnapped(generateColumnsLayout(15, 3, CANVAS_W, CANVAS_H, GRID))
    ).toBe(true);
  });

  it('all items are desks', () => {
    expect(
      allDesks(generateColumnsLayout(10, 2, CANVAS_W, CANVAS_H, GRID))
    ).toBe(true);
  });

  it('all items have unique IDs', () => {
    expect(
      allUniqueIds(generateColumnsLayout(12, 3, CANVAS_W, CANVAS_H, GRID))
    ).toBe(true);
  });
});

describe('generateHorseshoeLayout', () => {
  const FIXED_DESK_COUNT = 23;

  it('always returns 23 desks regardless of student count', () => {
    expect(generateHorseshoeLayout(0, CANVAS_W, CANVAS_H, GRID)).toHaveLength(
      FIXED_DESK_COUNT
    );
    expect(generateHorseshoeLayout(30, CANVAS_W, CANVAS_H, GRID)).toHaveLength(
      FIXED_DESK_COUNT
    );
    expect(generateHorseshoeLayout(2, CANVAS_W, CANVAS_H, GRID)).toHaveLength(
      FIXED_DESK_COUNT
    );
  });

  it('side arm desks are rotated inward (90° or 270°), bottom rows are 0°', () => {
    const items = generateHorseshoeLayout(0, CANVAS_W, CANVAS_H, GRID);
    expect(items.every((i) => [0, 90, 270].includes(i.rotation))).toBe(true);
    expect(items.some((i) => i.rotation !== 0)).toBe(true);
  });

  it('snaps all positions to the grid', () => {
    expect(
      allSnapped(generateHorseshoeLayout(20, CANVAS_W, CANVAS_H, GRID))
    ).toBe(true);
  });

  it('all items are desks', () => {
    expect(
      allDesks(generateHorseshoeLayout(15, CANVAS_W, CANVAS_H, GRID))
    ).toBe(true);
  });

  it('all items have unique IDs', () => {
    expect(
      allUniqueIds(generateHorseshoeLayout(10, CANVAS_W, CANVAS_H, GRID))
    ).toBe(true);
  });
});

describe('generatePodsLayout', () => {
  it('returns empty array for 0 students', () => {
    expect(generatePodsLayout(0, CANVAS_W, CANVAS_H, GRID)).toEqual([]);
  });

  it('returns correct desk count for 30 students (7 pods of 4 + 1 pod of 2)', () => {
    expect(generatePodsLayout(30, CANVAS_W, CANVAS_H, GRID)).toHaveLength(30);
  });

  it('returns correct desk count for an exact multiple of 4', () => {
    expect(generatePodsLayout(8, CANVAS_W, CANVAS_H, GRID)).toHaveLength(8);
  });

  it('handles a single student', () => {
    expect(generatePodsLayout(1, CANVAS_W, CANVAS_H, GRID)).toHaveLength(1);
  });

  it('snaps all positions to the grid', () => {
    expect(allSnapped(generatePodsLayout(12, CANVAS_W, CANVAS_H, GRID))).toBe(
      true
    );
  });

  it('all items are desks', () => {
    expect(allDesks(generatePodsLayout(9, CANVAS_W, CANVAS_H, GRID))).toBe(
      true
    );
  });

  it('all items have unique IDs', () => {
    expect(allUniqueIds(generatePodsLayout(16, CANVAS_W, CANVAS_H, GRID))).toBe(
      true
    );
  });
});

describe('SeatingChartWidget — class group pool', () => {
  const pooledContext: Partial<DashboardContextValue> = {
    ...mockDashboardContext,
    viewerRosterId: 'roster-1',
    rosters: [
      {
        id: 'roster-1',
        name: 'Period 3',
        students: [
          { id: 's1', firstName: 'Ana', lastName: 'Ba' },
          { id: 's2', firstName: 'Cy', lastName: 'Da' },
        ],
        groups: [{ id: 'g1', name: 'Reading', studentIds: ['s1'] }],
      },
    ] as unknown as DashboardContextValue['rosters'],
  };

  const seatedWidget = (
    config: Partial<SeatingChartConfig> = {}
  ): WidgetData => ({
    id: 'seating-pool',
    type: 'seating-chart',
    config: {
      furniture: [
        {
          id: 'desk-1',
          type: 'desk',
          x: 100,
          y: 100,
          width: 60,
          height: 50,
          rotation: 0,
        },
      ],
      assignments: { s1: 'desk-1', s2: 'desk-1' },
      gridSize: 20,
      rosterMode: 'class',
      rosterId: 'roster-1',
      ...config,
    },
    x: 0,
    y: 0,
    w: 800,
    h: 600,
    z: 1,
    flipped: false,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    gate.enabled = false;
    vi.mocked(useDashboard).mockReturnValue(
      pooledContext as DashboardContextValue
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('hides a seated student the pool excludes, and never prints their id', () => {
    gate.enabled = true;
    render(
      <SeatingChartWidget widget={seatedWidget({ rosterPoolGroupId: 'g1' })} />
    );
    expect(screen.getByText('Ana Ba')).toBeInTheDocument();
    expect(screen.queryByText('Cy Da')).toBeNull();
    expect(screen.queryByText('s2')).toBeNull();
  });

  it('does not mistake a pooled-out student for a legacy name key', () => {
    gate.enabled = true;
    render(
      <SeatingChartWidget widget={seatedWidget({ rosterPoolGroupId: 'g1' })} />
    );
    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });

  it('ignores a stored pool while the feature is off', () => {
    render(
      <SeatingChartWidget widget={seatedWidget({ rosterPoolGroupId: 'g1' })} />
    );
    expect(screen.getByText('Cy Da')).toBeInTheDocument();
  });
});

describe('SeatingChartWidget seating plans', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useDashboard).mockReturnValue(
      mockDashboardContext as DashboardContextValue
    );
  });

  afterEach(() => {
    flags.plans = false;
  });

  const widget: WidgetData = {
    id: 'w1',
    type: 'seating-chart',
    config: { furniture: [], assignments: {}, gridSize: 20 },
    x: 0,
    y: 0,
    w: 800,
    h: 600,
    z: 1,
    flipped: false,
  };

  it('hides seating plans while the preview is off', () => {
    render(<SeatingChartWidget widget={widget} />);
    fireEvent.click(screen.getByText('Assign'));
    expect(screen.queryByText('Save seating plan')).toBeNull();
  });

  it('shows seating plans in Assign mode when the preview is on', () => {
    flags.plans = true;
    render(<SeatingChartWidget widget={widget} />);
    fireEvent.click(screen.getByText('Assign'));
    expect(screen.getByText('Save seating plan')).toBeInTheDocument();
  });

  it('keeps seating plans off for a custom roster, whose seat keys are names', () => {
    flags.plans = true;
    render(
      <SeatingChartWidget
        widget={{
          ...widget,
          config: { ...widget.config, rosterMode: 'custom', names: 'Ana' },
        }}
      />
    );
    fireEvent.click(screen.getByText('Assign'));
    expect(screen.queryByText('Save seating plan')).toBeNull();
  });
});

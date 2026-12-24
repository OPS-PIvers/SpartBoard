import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { StationsWidget } from './Widget';
import { useDashboard } from '@/context/useDashboard';
import { WidgetData, StationsConfig } from '@/types';
import { mockPointerEvent } from '@/tests/testHelpers/mocks';
import { getLocalIsoDate } from '@/utils/localDate';

vi.mock('@/context/useDashboard');
vi.mock('@/context/dashboardCanvasStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/context/dashboardCanvasStore')>()),
  ...(await import('@/tests/testHelpers/idleCanvasStore')).idleCanvasStore,
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: () => false }),
}));
vi.mock('@/hooks/useRosterGroupsIntegrationSettings', () => ({
  useRosterGroupsIntegrationSettings: () => ({ enabled: false }),
}));

const mockDashboardContext = {
  updateWidget: vi.fn(),
  updateDashboard: vi.fn(),
  addToast: vi.fn(),
  rosters: [
    {
      id: 'roster-1',
      name: 'Class 1A',
      students: [
        { id: 's1', firstName: 'John', lastName: 'Doe' },
        { id: 's2', firstName: 'Jane', lastName: 'Smith' },
      ],
    },
  ],
  viewerRosterId: 'roster-1',
  activeDashboard: { widgets: [{ id: 'stations-1' }] },
};

describe('StationsWidget', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
    if (!global.PointerEvent) {
      global.PointerEvent = mockPointerEvent();
    }
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  const createWidget = (config: Partial<StationsConfig> = {}): WidgetData => {
    return {
      id: 'stations-1',
      type: 'stations',
      x: 0,
      y: 0,
      w: 600,
      h: 420,
      z: 1,
      config: {
        rosterMode: 'class',
        assignments: {},
        stations: [
          { id: 'st-a', title: 'Reading', color: '#10b981', order: 0 },
          { id: 'st-b', title: 'Math', color: '#f59e0b', order: 1 },
        ],
        ...config,
      },
    } as WidgetData;
  };

  it('keeps two same-name students independently assigned (no name-collision)', async () => {
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      rosters: [
        {
          id: 'roster-1',
          name: 'Class 1A',
          students: [
            { id: 's1', firstName: 'Emma', lastName: 'Smith' },
            { id: 's2', firstName: 'Emma', lastName: 'Smith' },
          ],
        },
      ],
    });

    const widget = createWidget({
      assignments: { s1: 'st-a', s2: 'st-b' },
    });

    render(<StationsWidget widget={widget} />);

    const chips = await screen.findAllByText('Emma Smith');
    expect(chips).toHaveLength(2);

    const readingZone = screen.getByTestId('station-zone-st-a');
    const mathZone = screen.getByTestId('station-zone-st-b');

    expect(within(readingZone).getAllByText('Emma Smith')).toHaveLength(1);
    expect(within(mathZone).getAllByText('Emma Smith')).toHaveLength(1);
  });

  it('still honors a legacy name-keyed assignment (e.g. from Randomizer or pre-fix data)', async () => {
    const widget = createWidget({
      assignments: { 'John Doe': 'st-a' },
    });

    render(<StationsWidget widget={widget} />);

    const readingZone = screen.getByTestId('station-zone-st-a');
    expect(
      await within(readingZone).findByText('John Doe')
    ).toBeInTheDocument();
  });

  it('can unassign a student whose assignment only exists under the legacy name key', async () => {
    const widget = createWidget({
      assignments: { 'John Doe': 'st-a' },
    });

    render(<StationsWidget widget={widget} />);

    const chip = await screen.findByText('John Doe');
    fireEvent.click(chip);

    const [, updatePayload] = mockDashboardContext.updateWidget.mock.calls.at(
      -1
    ) as [string, { config: StationsConfig }];
    expect(updatePayload.config.assignments).not.toHaveProperty('John Doe');
    expect(updatePayload.config.assignments.s1).toBeNull();
  });

  it('persists an assignment write for custom-roster students (id equals name in custom mode)', async () => {
    const widget = createWidget({
      rosterMode: 'custom',
      customRoster: ['Alex Kim'],
      assignments: { 'Alex Kim': 'st-a' },
    });

    render(<StationsWidget widget={widget} />);

    const chip = await screen.findByText('Alex Kim');
    fireEvent.click(chip);

    const [, updatePayload] = mockDashboardContext.updateWidget.mock.calls.at(
      -1
    ) as [string, { config: StationsConfig }];
    expect(updatePayload.config.assignments).toHaveProperty('Alex Kim', null);
  });

  it('coalesces a legacy name-keyed entry when Rotate touches it (not just drag/click)', async () => {
    const widget = createWidget({
      assignments: { 'John Doe': 'st-a' },
    });

    render(<StationsWidget widget={widget} />);
    await screen.findByText('John Doe');

    fireEvent.click(screen.getByTitle('Rotate clockwise'));

    const [, updatePayload] = mockDashboardContext.updateWidget.mock.calls.at(
      -1
    ) as [string, { config: StationsConfig }];
    expect(updatePayload.config.assignments).not.toHaveProperty('John Doe');
    expect(updatePayload.config.assignments.s1).toBe('st-b');
  });

  it('coalesces a legacy name-keyed entry when Reset Station touches it', async () => {
    const widget = createWidget({
      assignments: { 'John Doe': 'st-a' },
    });

    render(<StationsWidget widget={widget} />);
    await screen.findByText('John Doe');

    fireEvent.click(screen.getByTitle('Reset students in Reading'));

    const [, updatePayload] = mockDashboardContext.updateWidget.mock.calls.at(
      -1
    ) as [string, { config: StationsConfig }];
    expect(updatePayload.config.assignments).not.toHaveProperty('John Doe');
    expect(updatePayload.config.assignments.s1).toBeNull();
  });

  it('pins the duplicate-name migration outcome: one shared legacy key resolves to exactly one roster student', () => {
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      rosters: [
        {
          id: 'roster-1',
          name: 'Class 1A',
          students: [
            { id: 's1', firstName: 'Emma', lastName: 'Smith' },
            { id: 's2', firstName: 'Emma', lastName: 'Smith' },
          ],
        },
      ],
    });

    const widget = createWidget({
      assignments: { 'Emma Smith': 'st-a' },
    });

    render(<StationsWidget widget={widget} />);

    const readingZone = screen.getByTestId('station-zone-st-a');
    expect(within(readingZone).getAllByText('Emma Smith')).toHaveLength(2);

    fireEvent.click(within(readingZone).getAllByText('Emma Smith')[0]);

    const [, updatePayload] = mockDashboardContext.updateWidget.mock.calls.at(
      -1
    ) as [string, { config: StationsConfig }];
    expect(updatePayload.config.assignments).not.toHaveProperty('Emma Smith');
    expect(updatePayload.config.assignments.s1).toBeNull();
    expect(updatePayload.config.assignments).not.toHaveProperty('s2');
  });

  it("preserves an absent student's station assignment across Shuffle", async () => {
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      rosters: [
        {
          id: 'roster-1',
          name: 'Class 1A',
          students: [
            { id: 's1', firstName: 'John', lastName: 'Doe' },
            { id: 's2', firstName: 'Jane', lastName: 'Smith' },
          ],
          absent: { date: getLocalIsoDate(), studentIds: ['s2'] },
        },
      ],
    });

    const widget = createWidget({
      assignments: { s1: 'st-a', s2: 'st-b' },
    });

    render(<StationsWidget widget={widget} />);
    await screen.findByText('John Doe');
    expect(screen.queryByText('Jane Smith')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Shuffle students into stations'));

    const [, updatePayload] = mockDashboardContext.updateWidget.mock.calls.at(
      -1
    ) as [string, { config: StationsConfig }];
    expect(updatePayload.config.assignments.s2).toBe('st-b');
  });

  it("preserves an absent student's station assignment across Reset All", async () => {
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      rosters: [
        {
          id: 'roster-1',
          name: 'Class 1A',
          students: [
            { id: 's1', firstName: 'John', lastName: 'Doe' },
            { id: 's2', firstName: 'Jane', lastName: 'Smith' },
          ],
          absent: { date: getLocalIsoDate(), studentIds: ['s2'] },
        },
      ],
    });

    const widget = createWidget({
      assignments: { s1: 'st-a', s2: 'st-b' },
    });

    render(<StationsWidget widget={widget} />);
    await screen.findByText('John Doe');
    expect(screen.queryByText('Jane Smith')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Reset all'));

    const [, updatePayload] = mockDashboardContext.updateWidget.mock.calls.at(
      -1
    ) as [string, { config: StationsConfig }];
    expect(updatePayload.config.assignments.s1).toBeNull();
    expect(updatePayload.config.assignments.s2).toBe('st-b');
  });
});

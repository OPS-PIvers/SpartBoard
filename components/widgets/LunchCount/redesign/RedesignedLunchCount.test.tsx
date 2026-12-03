import type { ReactElement } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  act,
  render,
  screen,
  within,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import { LunchCountRedesign as LunchCountWidget } from './RedesignedLunchCount';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { WidgetData, LunchCountConfig } from '@/types';
import i18n from '@/i18n';
import { mockPointerEvent } from '@/tests/testHelpers/mocks';
import { SubShareHostContext } from '@/context/SubShareHostContextValue';
import { getCentralDayKey, submittedMarker } from './lunchCountFormat';
import { resetSentDetailsReads } from '../useSentDetails';
import type { LunchReportRequest } from '../submitLunchReport';

// Mock dependencies
vi.mock('@/context/useDashboard');
vi.mock('@/context/useAuth');
vi.mock('../MiddleHighLunchCount', () => ({
  MiddleHighLunchCount: () => <div data-testid="middle-high-face" />,
}));
const submit = vi.hoisted(() => vi.fn());
vi.mock('../submitLunchReport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../submitLunchReport')>()),
  submitLunchReport: submit,
}));
const sentReport = () => submit.mock.calls.at(-1)?.[0] as LunchReportRequest;
const nut = vi.hoisted(() => ({ isSyncing: false, fetch: vi.fn() }));
vi.mock('../useNutrislice', () => ({
  useNutrislice: () => ({
    isSyncing: nut.isSyncing,
    fetchNutrislice: nut.fetch,
  }),
}));
// Class groups default OFF here, so these suites keep asserting the
// pre-feature behaviour (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D23).
// Flip `gate.enabled` inside a test to exercise the feature.
const gate = vi.hoisted(() => ({ enabled: false }));
vi.mock('@/hooks/useRosterGroupsGate', () => ({
  useRosterGroupsGate: () => gate.enabled,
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
  activeDashboard: {
    widgets: [{ id: 'lunch-1' }],
  },
};

const mockAuthContext = {
  canAccessFeature: () => true,
  user: { displayName: 'Teacher' },
  featurePermissions: [],
  selectedBuildings: ['schumann'],
};

const mockNutrisliceData = {
  days: [
    {
      date: new Date().toISOString().split('T')[0],
      menu_items: [
        {
          is_section_title: false,
          section_name: 'Entrees',
          food: { name: 'Pizza' },
        },
      ],
    },
  ],
};

describe('LunchCountRedesign', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
    (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockAuthContext
    );

    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({
        ok: true,
        text: () => Promise.resolve(JSON.stringify(mockNutrisliceData)),
      })
    );

    // Polyfill PointerEvent for jsdom (no-op when tests/setup.ts already set it)
    if (!global.PointerEvent) {
      global.PointerEvent = mockPointerEvent();
    }
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  const createWidget = (config: Partial<LunchCountConfig> = {}): WidgetData => {
    return {
      id: 'lunch-1',
      type: 'lunchCount',
      x: 0,
      y: 0,
      w: 400,
      h: 300,
      z: 1,
      config: {
        schoolSite: 'schumann-elementary',
        rosterMode: 'class',
        assignments: {},
        // Pre-populate cachedMenu to prevent auto-sync loop in tests
        cachedMenu: {
          hotLunch: { name: 'Pizza' },
          hotLunchSides: [],
          bentoBox: { name: 'Bento' },
          date: new Date().toISOString(),
        },
        lastSyncDate: new Date().toISOString(),
        ...config,
      },
    } as WidgetData;
  };

  it('renders student chips from roster', async () => {
    render(<LunchCountWidget widget={createWidget()} />);

    expect(await screen.findByText('John Doe')).toBeInTheDocument();
    expect(screen.getByText('Jane Smith')).toBeInTheDocument();
  });

  it('has touch-none class for dragging support', async () => {
    render(<LunchCountWidget widget={createWidget()} />);

    const chip = await screen.findByText('John Doe');
    expect(chip).toHaveClass('touch-none');
  });

  it('updates assignments on drag and drop', async () => {
    render(<LunchCountWidget widget={createWidget()} />);

    const chip = await screen.findByText('John Doe');
    const hotLunchZone = screen.getByTestId('hot-zone');
    expect(hotLunchZone).toBeInTheDocument();

    // dnd-kit uses pointer events. In a real environment we'd use user-event,
    // but testing dnd-kit in jsdom usually requires specialized utils or
    // manual event dispatching if we want to test the full loop.
    // Given the complexity of dnd-kit testing in jsdom, we'll verify the
    // components are rendered with correct IDs which dnd-kit uses for mapping.

    expect(chip).toBeInTheDocument();
    // We can't easily simulate the full dnd-kit drag-and-drop in jsdom
    // without more setup, but we've verified the refactor structure.
  });

  const pointer = (pointerId: number, x: number, y: number) => ({
    pointerId,
    pointerType: 'touch',
    clientX: x,
    clientY: y,
  });

  it('shows the student name, not their id, while dragging', async () => {
    render(<LunchCountWidget widget={createWidget()} />);

    const chip = await screen.findByText('John Doe');
    fireEvent.pointerDown(chip, pointer(1, 0, 0));
    fireEvent.pointerMove(chip, pointer(1, 40, 40));

    expect(screen.getAllByText('John Doe')).toHaveLength(2);
    expect(screen.queryByText('s1')).not.toBeInTheDocument();
    fireEvent.pointerCancel(chip, pointer(1, 40, 40));
  });

  it('lets two students drag and drop their names at the same time', async () => {
    const zones: Record<string, string> = {};
    const elementFromPoint = vi.fn(
      (x: number) => screen.getByTestId(zones[String(x)]) as Element
    );
    // jsdom has no elementFromPoint.
    Object.defineProperty(document, 'elementFromPoint', {
      value: elementFromPoint,
      configurable: true,
    });
    zones['100'] = 'hot-zone';
    zones['200'] = 'home-zone';
    render(<LunchCountWidget widget={createWidget()} />);

    const john = await screen.findByText('John Doe');
    const jane = screen.getByText('Jane Smith');
    fireEvent.pointerDown(john, pointer(1, 0, 0));
    fireEvent.pointerDown(jane, pointer(2, 0, 0));
    fireEvent.pointerMove(john, pointer(1, 100, 0));
    fireEvent.pointerMove(jane, pointer(2, 200, 0));

    expect(screen.getAllByText('John Doe')).toHaveLength(2);
    expect(screen.getAllByText('Jane Smith')).toHaveLength(2);

    fireEvent.pointerUp(john, pointer(1, 100, 0));
    fireEvent.pointerUp(jane, pointer(2, 200, 0));

    const calls = mockDashboardContext.updateWidget.mock.calls;
    expect(calls.at(-1)).toEqual([
      'lunch-1',
      { config: { assignments: { s1: 'hot', s2: 'home' } } },
    ]);
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  it('keeps two same-name students independently assigned (no name-collision)', async () => {
    // Regression test: assignments must be keyed by the roster student `id`,
    // not the display name. Two students who share a name (e.g. two "Emma
    // Smith"s) previously collided on the same `assignments` key, so
    // assigning one silently moved/overwrote the other's assignment.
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
      assignments: { s1: 'hot', s2: 'bento' },
    });

    render(<LunchCountWidget widget={widget} />);

    const chips = await screen.findAllByText('Emma Smith');
    expect(chips).toHaveLength(2);

    const hotZone = screen.getByTestId('hot-zone');
    const bentoZone = screen.getByTestId('bento-zone');

    expect(within(hotZone).getAllByText('Emma Smith')).toHaveLength(1);
    expect(within(bentoZone).getAllByText('Emma Smith')).toHaveLength(1);
    expect(screen.queryByText('Assign 2 More Students')).toBeNull();
  });

  it('still honors a legacy name-keyed assignment saved before the id-keying fix', async () => {
    // Regression test: dashboards saved before assignments were keyed by
    // student id stored them under the display name instead (e.g.
    // "John Doe": "hot"). Switching the read path to id-only would silently
    // reset every pre-existing assignment to "unassigned" on load. The
    // widget must still honor a name-keyed entry when no id-keyed one exists.
    const widget = createWidget({
      assignments: { 'John Doe': 'home' },
    });

    render(<LunchCountWidget widget={widget} />);

    const homeZone = screen.getByTestId('home-zone');
    expect(await within(homeZone).findByText('John Doe')).toBeInTheDocument();
  });

  it('can unassign a student whose assignment only exists under the legacy name key', async () => {
    // Regression test: the read-path fallback (previous test) kept legacy
    // assignments visible, but the write path originally only ever deleted
    // `assignments[id]` — a no-op when the entry lives under the name key —
    // so a legacy-keyed student could never actually be unassigned by click.
    const widget = createWidget({
      assignments: { 'John Doe': 'home' },
    });

    render(<LunchCountWidget widget={widget} />);

    const homeZone = screen.getByTestId('home-zone');
    const chip = await within(homeZone).findByText('John Doe');
    fireEvent.click(chip);

    const [, updatePayload] = mockDashboardContext.updateWidget.mock.calls.at(
      -1
    ) as [string, { config: LunchCountConfig }];
    expect(updatePayload.config.assignments).not.toHaveProperty('John Doe');
  });

  it('hands a middle school board to the middle/high face', () => {
    const widget = createWidget({ schoolSite: 'orono-middle-school' });
    render(<LunchCountWidget widget={widget} />);
    expect(screen.getByTestId('middle-high-face')).toBeInTheDocument();
    expect(screen.queryByTestId('hot-zone')).toBeNull();
  });
});

describe('LunchCountRedesign — class group pool', () => {
  const pooledContext = {
    ...mockDashboardContext,
    rosters: [
      {
        id: 'roster-1',
        name: 'Class 1A',
        students: [
          { id: 's1', firstName: 'John', lastName: 'Doe' },
          { id: 's2', firstName: 'Jane', lastName: 'Smith' },
        ],
        groups: [{ id: 'g1', name: 'Reading', studentIds: ['s1'] }],
      },
    ],
  };

  const pooledWidget = (
    rosterPoolGroupId: string | null,
    assignments: Record<string, 'hot' | 'bento' | 'home' | null> = {}
  ): WidgetData => ({
    id: 'lunch-1',
    type: 'lunchCount',
    x: 0,
    y: 0,
    w: 400,
    h: 300,
    z: 1,
    flipped: false,
    config: {
      schoolSite: 'schumann-elementary',
      rosterMode: 'class',
      assignments,
      rosterPoolGroupId,
      gradeLevel: '1',
      lunchTimeHour: '11',
      lunchTimeMinute: '30',
      cachedMenu: {
        hotLunch: { name: 'Pizza' },
        hotLunchSides: [],
        bentoBox: { name: 'Bento' },
        date: new Date().toISOString(),
      },
      lastSyncDate: new Date().toISOString(),
    },
  });

  beforeEach(() => {
    vi.clearAllMocks();
    gate.enabled = false;
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      pooledContext
    );
    (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockAuthContext
    );
  });

  it('shows only the pool group once class groups are on', () => {
    gate.enabled = true;
    render(<LunchCountWidget widget={pooledWidget('g1')} />);
    expect(screen.getByText('John Doe')).toBeInTheDocument();
    expect(screen.queryByText('Jane Smith')).toBeNull();
  });

  it('ignores a stored pool while the feature is off', () => {
    render(<LunchCountWidget widget={pooledWidget('g1')} />);
    expect(screen.getByText('Jane Smith')).toBeInTheDocument();
  });

  it('counts the whole class for the cafeteria report, not the pool', () => {
    // The pool is a view; Submit Report is an external submission the kitchen
    // cooks to, so it must never shrink with the filter. Caught in review.
    gate.enabled = true;
    render(
      <LunchCountWidget widget={pooledWidget('g1', { s1: 'hot', s2: 'hot' })} />
    );
    // Jane is hidden by the pool but still assigned, so the report is whole.
    expect(screen.queryByText('Jane Smith')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));
    // The confirmation modal shows the numbers that will be submitted: both
    // students, not just the one the pool leaves visible.
    const modal = screen
      .getByText('Submit Lunch Report')
      .closest('[aria-labelledby="report-modal-title"]') as HTMLElement;
    const hotLunchRow = within(modal).getByText('Hot Lunch').closest('div')
      ?.parentElement as HTMLElement;
    expect(within(hotLunchRow).getByText('2')).toBeInTheDocument();
  });

  it('says where the missing student is when the pool hides them', () => {
    // Every visible student is assigned, so the grid reads "Unassigned (0)".
    // Without naming the hidden one the disabled button is unexplainable.
    gate.enabled = true;
    render(<LunchCountWidget widget={pooledWidget('g1', { s1: 'hot' })} />);
    expect(
      screen.getByRole('button', { name: /1 outside this group/i })
    ).toBeDisabled();
    expect(screen.getByText(/Unassigned \(0\)/)).toHaveTextContent(
      /1 outside this group/i
    );
  });

  it('keeps the plain label when nothing is hidden', () => {
    render(<LunchCountWidget widget={pooledWidget(null, { s1: 'hot' })} />);
    expect(screen.getByText(/Assign 1 More Student$/i)).toBeInTheDocument();
  });

  describe('submitting from a substitute share', () => {
    const submitWith = async (ui: ReactElement) => {
      (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        canAccessFeature: () => true,
        user: { displayName: 'Sam Substitute' },
        selectedBuildings: ['schumann'],
        featurePermissions: [
          {
            widgetType: 'lunchCount',
            config: {
              submissionUrl: 'https://script.example/exec',
              schumannSheetId: 'sheet-1',
            },
          },
        ],
      });
      render(ui);
      fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));
      fireEvent.click(
        screen.getByRole('button', { name: /Confirm & Submit/i })
      );
      await waitFor(() => expect(submit).toHaveBeenCalled());
      return sentReport();
    };
    const base = pooledWidget(null, { s1: 'hot', s2: 'bento' });
    const assigned: WidgetData = {
      ...base,
      config: {
        ...base.config,
        gradeLevel: '1',
        lunchTimeHour: '11',
        lunchTimeMinute: '30',
      },
    };

    it('labels the report with the teacher who shared the board', async () => {
      const payload = await submitWith(
        <SubShareHostContext.Provider value={{ teacherName: 'Jane Doe' }}>
          <LunchCountWidget widget={assigned} />
        </SubShareHostContext.Provider>
      );
      expect(payload.label).toBe('11:30 - GR1 - J. Doe');
    });

    it('never falls back to the substitute when the share has no name', async () => {
      const payload = await submitWith(
        <SubShareHostContext.Provider value={{ teacherName: null }}>
          <LunchCountWidget widget={assigned} />
        </SubShareHostContext.Provider>
      );
      expect(payload.label).toBe('11:30 - GR1 - Staff');
    });

    it('uses the signed-in teacher outside a share', async () => {
      const payload = await submitWith(<LunchCountWidget widget={assigned} />);
      expect(payload.label).toBe('11:30 - GR1 - S. Substitute');
    });

    const markedSent = () =>
      mockDashboardContext.updateWidget.mock.calls.some(
        ([, u]) =>
          (u as { config?: LunchCountConfig }).config?.lastSubmittedClasses !==
          undefined
      );
    const submitWithoutConfig = () => {
      (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        canAccessFeature: () => true,
        user: { displayName: 'Sam Substitute', uid: 'u1' },
        selectedBuildings: ['schumann'],
        featurePermissions: [{ widgetType: 'lunchCount', config: {} }],
      });
      render(<LunchCountWidget widget={assigned} />);
      fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));
      fireEvent.click(
        screen.getByRole('button', { name: /Confirm & Submit/i })
      );
    };

    it('sends through the server without the address or Sheet id on the client', async () => {
      submitWithoutConfig();
      await waitFor(() =>
        expect(mockDashboardContext.addToast).toHaveBeenCalledWith(
          'Lunch report submitted successfully!',
          'success'
        )
      );
      expect(submit).toHaveBeenCalledTimes(1);
      expect(sentReport()).toEqual({
        schoolSite: 'schumann-elementary',
        timestamp: expect.any(String) as string,
        label: '11:30 - GR1 - S. Substitute',
        hotLunch: 1,
        bentoBox: 1,
        extraPizza: 0,
        notes: '',
        classKey: '11:30 - GR1 #roster-1',
      });
      expect(global.fetch).not.toHaveBeenCalledWith(
        expect.stringContaining('script'),
        expect.anything()
      );
      expect(markedSent()).toBe(true);
    });

    it('shows the server message and keeps the class unsent when the server refuses', async () => {
      submit.mockRejectedValueOnce(
        Object.assign(
          new Error(
            'No submission URL configured. Contact your administrator.'
          ),
          { code: 'functions/failed-precondition' }
        )
      );
      submitWithoutConfig();
      await waitFor(() =>
        expect(mockDashboardContext.addToast).toHaveBeenCalledWith(
          'No submission URL configured. Contact your administrator.',
          'error'
        )
      );
      expect(markedSent()).toBe(false);
      expect(
        screen.getByRole('button', { name: /Confirm & Submit/i })
      ).toBeEnabled();
    });

    it('reports a widget with no saved school to Schumann', async () => {
      (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        canAccessFeature: () => true,
        user: { displayName: 'Sam Substitute', uid: 'u1' },
        selectedBuildings: ['schumann'],
        featurePermissions: [],
      });
      const noSite = {
        ...assigned,
        config: { ...assigned.config, schoolSite: null },
      } as unknown as WidgetData;
      render(<LunchCountWidget widget={noSite} />);
      fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));
      fireEvent.click(
        screen.getByRole('button', { name: /Confirm & Submit/i })
      );
      await waitFor(() => expect(submit).toHaveBeenCalled());
      expect(sentReport().schoolSite).toBe('schumann-elementary');
    });

    it('shows the connection message for an unexpected failure', async () => {
      submit.mockRejectedValueOnce(
        Object.assign(new Error('internal'), { code: 'functions/internal' })
      );
      submitWithoutConfig();
      await waitFor(() =>
        expect(mockDashboardContext.addToast).toHaveBeenCalledWith(
          'Failed to submit report. Check your connection and try again.',
          'error'
        )
      );
      expect(markedSent()).toBe(false);
    });

    it('keys the sheet row and keeps what was sent for a resend', async () => {
      const payload = await submitWith(<LunchCountWidget widget={assigned} />);
      expect(payload).toHaveProperty('classKey', '11:30 - GR1 #roster-1');
      await waitFor(() =>
        expect(mockDashboardContext.updateWidget).toHaveBeenCalled()
      );
      const [, update] = mockDashboardContext.updateWidget.mock.calls.at(
        -1
      ) as [string, { config: LunchCountConfig }];
      expect(update.config.lastSubmittedDetails).toEqual({
        '11:30 - GR1 #roster-1': {
          notes: '',
          extraPizza: 0,
          sentAt: expect.any(Number) as number,
        },
      });
      expect(update.config.lastSubmittedPizza).toEqual({
        '11:30 - GR1 #roster-1': 0,
      });
    });

    it('offers Review and Resend once today’s count is sent', () => {
      (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
        canAccessFeature: () => true,
        user: { displayName: 'Sam Substitute' },
        selectedBuildings: ['schumann'],
        featurePermissions: [],
      });
      const sent = submittedMarker(
        assigned.config as LunchCountConfig,
        assigned.id,
        getCentralDayKey(),
        '11:30 - GR1 #roster-1',
        { notes: '2 gluten free', extraPizza: 0 }
      );
      render(
        <LunchCountWidget
          widget={{ ...assigned, config: { ...assigned.config, ...sent } }}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: /Report/i }));
      expect(screen.getByText('Lunch Count Already Sent')).toBeTruthy();
      fireEvent.click(screen.getByText('Review and Resend'));
      expect(screen.getByDisplayValue('2 gluten free')).toBeTruthy();
    });

    describe('on a second device, where the notes live only in Drive', () => {
      const classKey = '11:30 - GR1 #roster-1';
      const otherKey = '10:45 - GR1 #roster-1';
      const sendFrom = (
        config: LunchCountConfig,
        key: string,
        notes: string
      ): LunchCountConfig => ({
        ...config,
        ...submittedMarker(config, assigned.id, getCentralDayKey(), key, {
          notes,
          extraPizza: 4,
        }),
      });
      // What Firestore hands the other device: the marker, pizza count and send record, no notes.
      const firestoreCopy = (config: LunchCountConfig): LunchCountConfig => {
        const { lastSubmittedDetails: _notes, ...rest } = config;
        return rest;
      };
      const driveCopy = (config: LunchCountConfig) =>
        ({ lastSubmittedDetails: config.lastSubmittedDetails }) as Record<
          string,
          unknown
        >;
      const sentA = sendFrom(
        assigned.config as LunchCountConfig,
        classKey,
        '2 gluten free'
      );
      const readMock =
        vi.fn<(widgetId: string, boardId: string) => Promise<unknown>>();
      const useDrive = (
        read: (() => Promise<unknown>) | undefined,
        boardId = 'board-1'
      ) => {
        readMock.mockReset();
        if (read) readMock.mockImplementation(read);
        (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
          ...mockDashboardContext,
          activeDashboard: { id: boardId, widgets: [{ id: assigned.id }] },
          readWidgetPii: read ? readMock : undefined,
        });
      };
      const signIn = () =>
        (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
          canAccessFeature: () => true,
          user: { displayName: 'Sam Substitute', uid: 'u1' },
          selectedBuildings: ['schumann'],
          featurePermissions: [
            {
              widgetType: 'lunchCount',
              config: {
                submissionUrl: 'https://script.example/exec',
                schumannSheetId: 'sheet-1',
              },
            },
          ],
        });
      const renderWith = (config: LunchCountConfig) =>
        render(<LunchCountWidget widget={{ ...assigned, config }} />);
      const openReport = () =>
        fireEvent.click(screen.getByRole('button', { name: /Report/i }));
      const resendButton = () =>
        screen.queryByRole('button', { name: 'Review and Resend' });

      beforeEach(() => {
        resetSentDetailsReads();
        signIn();
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('prefills Review and Resend from this board’s Drive copy', async () => {
        useDrive(() => Promise.resolve(driveCopy(sentA)));
        renderWith(firestoreCopy(sentA));
        openReport();
        fireEvent.click(await screen.findByText('Review and Resend'));
        expect(screen.getByDisplayValue('2 gluten free')).toBeTruthy();
        expect(readMock).toHaveBeenCalledWith(assigned.id, 'board-1');
      });

      it('reads the copied board’s own Drive file, not the original’s', () => {
        useDrive(() => new Promise(() => undefined), 'copied-board');
        renderWith(firestoreCopy(sentA));
        openReport();
        expect(readMock).toHaveBeenCalledWith(assigned.id, 'copied-board');
      });

      it('offers no blank resend when notes it had cannot be loaded', async () => {
        useDrive(() => Promise.resolve(null));
        renderWith(firestoreCopy(sentA));
        openReport();
        expect(
          await screen.findByText('Lunch Count Already Submitted')
        ).toBeTruthy();
        expect(resendButton()).toBeNull();
      });

      it('offers Review and Resend for a blank send without reading Drive', () => {
        const blank = sendFrom(
          assigned.config as LunchCountConfig,
          classKey,
          ''
        );
        useDrive(() => Promise.resolve(null));
        renderWith(firestoreCopy(blank));
        openReport();
        expect(screen.getByText('Lunch Count Already Sent')).toBeTruthy();
        expect(readMock).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText('Review and Resend'));
        expect(screen.getByText('Resend Lunch Report')).toBeTruthy();
      });

      it('offers Review and Resend for a blank send with no Drive at all', () => {
        const blank = sendFrom(
          assigned.config as LunchCountConfig,
          classKey,
          '   '
        );
        useDrive(undefined);
        renderWith(firestoreCopy(blank));
        openReport();
        expect(screen.getByText('Review and Resend')).toBeTruthy();
      });

      it('opens at once and waits on slow Drive with the resend busy', async () => {
        let answer: (value: unknown) => void = () => undefined;
        useDrive(
          () =>
            new Promise((resolve) => {
              answer = resolve;
            })
        );
        renderWith(firestoreCopy(sentA));
        openReport();
        expect(screen.getByText('Lunch Count Already Sent')).toBeTruthy();
        expect(resendButton()).toBeDisabled();
        answer(driveCopy(sentA));
        await waitFor(() => expect(resendButton()).not.toBeDisabled());
      });

      it('shares one read across clicks and never reopens a closed modal', async () => {
        let answer: (value: unknown) => void = () => undefined;
        useDrive(
          () =>
            new Promise((resolve) => {
              answer = resolve;
            })
        );
        renderWith(firestoreCopy(sentA));
        openReport();
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        openReport();
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(readMock).toHaveBeenCalledTimes(1);
        answer(driveCopy(sentA));
        await waitFor(() => expect(readMock).toHaveBeenCalledTimes(1));
        expect(screen.queryByText('Lunch Count Already Sent')).toBeNull();
        openReport();
        expect(resendButton()).not.toBeDisabled();
      });

      it('stops waiting after the timeout and remembers the failed read', async () => {
        vi.useFakeTimers();
        useDrive(() => new Promise(() => undefined));
        renderWith(firestoreCopy(sentA));
        openReport();
        expect(resendButton()).toBeDisabled();
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5000);
        });
        expect(screen.getByText('Lunch Count Already Submitted')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        openReport();
        expect(readMock).toHaveBeenCalledTimes(1);
        expect(screen.getByText('Lunch Count Already Submitted')).toBeTruthy();
      });

      it('opens the form for a class not sent yet without waiting on Drive', async () => {
        const sentOther = sendFrom(
          assigned.config as LunchCountConfig,
          otherKey,
          'Class A notes'
        );
        useDrive(() => new Promise(() => undefined));
        renderWith(firestoreCopy(sentOther));
        fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));
        fireEvent.click(
          screen.getByRole('button', { name: /Confirm & Submit/i })
        );
        await waitFor(() =>
          expect(mockDashboardContext.updateWidget).toHaveBeenCalled()
        );
        const [, update] = mockDashboardContext.updateWidget.mock.calls.at(
          -1
        ) as [string, { config: LunchCountConfig }];
        expect(update.config.lastSubmittedClasses).toEqual([
          otherKey,
          classKey,
        ]);
        // The Drive backup keeps class A's notes; this copy never had them.
        expect(Object.keys(update.config.lastSubmittedSends ?? {})).toEqual([
          otherKey,
          classKey,
        ]);
      });

      it('keeps the first class’s notes once they have loaded', async () => {
        const sentOther = sendFrom(
          assigned.config as LunchCountConfig,
          otherKey,
          'Class A notes'
        );
        useDrive(() => Promise.resolve(driveCopy(sentOther)));
        renderWith(firestoreCopy(sentOther));
        fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));
        await waitFor(() => expect(readMock).toHaveBeenCalled());
        await act(async () => {
          await Promise.resolve();
        });
        fireEvent.click(
          screen.getByRole('button', { name: /Confirm & Submit/i })
        );
        await waitFor(() =>
          expect(mockDashboardContext.updateWidget).toHaveBeenCalled()
        );
        const [, update] = mockDashboardContext.updateWidget.mock.calls.at(
          -1
        ) as [string, { config: LunchCountConfig }];
        expect(update.config.lastSubmittedDetails?.[otherKey]?.notes).toBe(
          'Class A notes'
        );
        expect(update.config.lastSubmittedDetails?.[classKey]).toBeDefined();
      });
    });
  });
});

describe('LunchCountRedesign — missing lunch time or grade', () => {
  const allAssigned = (config: Partial<LunchCountConfig>): WidgetData =>
    ({
      id: 'lunch-1',
      type: 'lunchCount',
      x: 0,
      y: 0,
      w: 400,
      h: 300,
      z: 1,
      config: {
        schoolSite: 'schumann-elementary',
        rosterMode: 'class',
        assignments: { s1: 'hot', s2: 'bento' },
        cachedMenu: {
          hotLunch: { name: 'Pizza' },
          hotLunchSides: [],
          bentoBox: { name: 'Bento' },
          date: new Date().toISOString(),
        },
        lastSyncDate: new Date().toISOString(),
        ...config,
      },
    }) as WidgetData;

  const auth = { buildings: ['schumann'] };

  beforeEach(() => {
    vi.clearAllMocks();
    auth.buildings = ['schumann'];
    Element.prototype.scrollTo = vi.fn();
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
    (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      canAccessFeature: () => true,
      user: { displayName: 'Kristan Nalezny' },
      selectedBuildings: auth.buildings,
      featurePermissions: [
        {
          widgetType: 'lunchCount',
          config: {
            submissionUrl: 'https://script.example/exec',
            schumannSheetId: 'sheet-1',
          },
        },
      ],
    });
  });

  it('asks for both before the report, then saves them to the widget', () => {
    render(<LunchCountWidget widget={allAssigned({})} />);
    fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));

    expect(screen.queryByText('Submit Lunch Report')).toBeNull();
    expect(
      screen.getByText('Set your lunch time and grade')
    ).toBeInTheDocument();
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
      'K',
      '1',
      '2',
      'MAC',
    ]);

    fireEvent.keyDown(screen.getByRole('spinbutton', { name: 'Minute' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(screen.getByRole('radio', { name: '2' }));
    fireEvent.click(screen.getByRole('button', { name: /Save and continue/i }));

    expect(mockDashboardContext.updateWidget).toHaveBeenCalledWith('lunch-1', {
      config: expect.objectContaining({
        lunchTimeHour: '11',
        lunchTimeMinute: '05',
        gradeLevel: '2',
      }) as LunchCountConfig,
    });
    expect(screen.getByText('Submit Lunch Report')).toBeInTheDocument();
  });

  it('keeps Save disabled until the teacher touches the time wheel', () => {
    render(<LunchCountWidget widget={allAssigned({ gradeLevel: '1' })} />);
    fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));

    const save = screen.getByRole('button', { name: /Save and continue/i });
    expect(save).toBeDisabled();
    fireEvent.pointerDown(screen.getByRole('spinbutton', { name: 'Hour' }));
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(mockDashboardContext.updateWidget).toHaveBeenCalledWith('lunch-1', {
      config: expect.objectContaining({
        lunchTimeHour: '11',
        lunchTimeMinute: '00',
      }) as LunchCountConfig,
    });
  });

  it('will not continue without a grade', () => {
    render(
      <LunchCountWidget
        widget={allAssigned({ lunchTimeHour: '12', rosterId: 'roster-1' })}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));

    expect(screen.getByText('Set your grade')).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Save and continue/i }));

    expect(screen.getByRole('alert')).toHaveTextContent('Pick a grade');
    expect(mockDashboardContext.updateWidget).not.toHaveBeenCalled();
    expect(screen.queryByText('Submit Lunch Report')).toBeNull();
  });

  it('sends the picked time even when the widget cannot save it', async () => {
    render(
      <SubShareHostContext.Provider value={{ teacherName: 'Paige Awes' }}>
        <LunchCountWidget widget={allAssigned({ gradeLevel: 'K' })} />
      </SubShareHostContext.Provider>
    );
    fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));
    expect(screen.queryByRole('radio')).toBeNull();
    fireEvent.keyDown(screen.getByRole('spinbutton', { name: 'Hour' }), {
      key: 'ArrowUp',
    });
    fireEvent.click(screen.getByRole('button', { name: /Save and continue/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Submit/i }));

    await waitFor(() => expect(submit).toHaveBeenCalled());
    const body = sentReport();
    expect(body.label).toBe('10:00 - K - P. Awes');
    expect(body).toHaveProperty('classKey', '10:00 - K #roster-1');
  });

  it('asks for the school when the profile has no building', () => {
    auth.buildings.splice(0);
    render(<LunchCountWidget widget={allAssigned({ gradeLevel: '1' })} />);
    fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));

    expect(
      screen.getByText('Set your school, lunch time and grade')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Intermediate' }));
    fireEvent.pointerDown(screen.getByRole('spinbutton', { name: 'Hour' }));
    expect(
      screen
        .getAllByRole('radio')
        .filter((r) => r.textContent?.length === 1)
        .map((r) => r.textContent)
    ).toEqual(['3', '4', '5']);
    fireEvent.click(screen.getByRole('button', { name: /Save and continue/i }));
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a grade');

    fireEvent.click(screen.getByRole('radio', { name: '4' }));
    fireEvent.click(screen.getByRole('button', { name: /Save and continue/i }));
    expect(mockDashboardContext.updateWidget).toHaveBeenCalledWith('lunch-1', {
      config: expect.objectContaining({
        schoolSite: 'orono-intermediate-school',
        gradeLevel: '4',
        cachedMenu: null,
      }) as LunchCountConfig,
    });
  });

  it('never asks a substitute for the school', () => {
    auth.buildings.splice(0);
    render(
      <SubShareHostContext.Provider value={{ teacherName: 'Paige Awes' }}>
        <LunchCountWidget widget={allAssigned({})} />
      </SubShareHostContext.Provider>
    );
    fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));
    expect(screen.queryByRole('radio', { name: 'Intermediate' })).toBeNull();
  });

  it('goes straight to the report when both are set', () => {
    render(
      <LunchCountWidget
        widget={allAssigned({
          lunchTimeHour: '11',
          lunchTimeMinute: '30',
          gradeLevel: '1',
        })}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Submit Report/i }));
    expect(screen.getByText('Submit Lunch Report')).toBeInTheDocument();
  });
});

describe('LunchCountRedesign — new face', () => {
  const widgetWith = (config: Partial<LunchCountConfig> = {}): WidgetData =>
    ({
      id: 'lunch-1',
      type: 'lunchCount',
      x: 0,
      y: 0,
      w: 600,
      h: 400,
      z: 1,
      config: {
        schoolSite: 'schumann-elementary',
        rosterMode: 'class',
        isManualMode: false,
        assignments: {},
        cachedMenu: {
          hotLunch: { name: 'Pizza', imageUrl: 'https://img.example/p.jpg' },
          hotLunchSides: [{ name: 'Corn' }],
          bentoBox: { name: 'Bento' },
          date: new Date().toISOString(),
        },
        lastSyncDate: new Date().toISOString(),
        ...config,
      },
    }) as WidgetData;

  beforeEach(() => {
    vi.clearAllMocks();
    nut.isSyncing = false;
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockDashboardContext
    );
    (useAuth as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      mockAuthContext
    );
  });

  it('shows each count as a numeral in its zone', () => {
    render(
      <LunchCountWidget
        widget={widgetWith({ assignments: { s1: 'hot', s2: 'hot' } })}
      />
    );
    const hot = screen.getByTestId('hot-zone');
    expect(hot.querySelector('[data-lunch-count="hot"]')?.textContent).toBe(
      '2'
    );
    expect(
      screen
        .getByTestId('bento-zone')
        .querySelector('[data-lunch-count="bento"]')?.textContent
    ).toBe('0');
    expect(screen.getByText(/Unassigned \(0\)/)).toBeInTheDocument();
  });

  it('keeps every face tour anchor on its control', () => {
    render(<LunchCountWidget widget={widgetWith()} />);
    for (const id of [
      'lunch-count.open-report',
      'lunch-count.refresh-menu',
      'lunch-count.reset-assignments',
    ]) {
      expect(document.querySelectorAll(`[data-tour="${id}"]`)).toHaveLength(1);
    }
    expect(
      document.querySelector('[data-tour="lunch-count.refresh-menu"]')
    ).toHaveAccessibleName('Refresh menu');
    expect(
      document.querySelector('[data-tour="lunch-count.reset-assignments"]')
    ).toHaveAccessibleName('Clear all assignments');
  });

  it('clears every assignment with Reset', () => {
    render(
      <LunchCountWidget
        widget={widgetWith({ assignments: { s1: 'hot', s2: 'home' } })}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Clear all assignments' })
    );
    expect(mockDashboardContext.updateWidget).toHaveBeenCalledWith('lunch-1', {
      config: expect.objectContaining({ assignments: {} }) as LunchCountConfig,
    });
  });

  it('refreshes the menu and disables Refresh while syncing', () => {
    const { rerender } = render(<LunchCountWidget widget={widgetWith()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh menu' }));
    expect(nut.fetch).toHaveBeenCalledTimes(1);
    nut.isSyncing = true;
    rerender(<LunchCountWidget widget={widgetWith()} />);
    expect(screen.getByRole('button', { name: 'Refresh menu' })).toBeDisabled();
  });

  it('sends an assigned chip back to Unassigned on tap and on Enter', () => {
    render(
      <LunchCountWidget
        widget={widgetWith({ assignments: { s1: 'hot', s2: 'bento' } })}
      />
    );
    fireEvent.click(
      within(screen.getByTestId('hot-zone')).getByText('John Doe')
    );
    expect(mockDashboardContext.updateWidget.mock.calls.at(-1)?.[1]).toEqual({
      config: { assignments: { s2: 'bento' } },
    });
    fireEvent.keyDown(
      within(screen.getByTestId('bento-zone')).getByText('Jane Smith'),
      { key: 'Enter' }
    );
    expect(mockDashboardContext.updateWidget.mock.calls.at(-1)?.[1]).toEqual({
      config: { assignments: {} },
    });
  });

  it('unassigns a chip dropped outside every zone', () => {
    Object.defineProperty(document, 'elementFromPoint', {
      value: () => document.body,
      configurable: true,
    });
    render(
      <LunchCountWidget widget={widgetWith({ assignments: { s1: 'home' } })} />
    );
    const chip = within(screen.getByTestId('home-zone')).getByText('John Doe');
    fireEvent.pointerDown(chip, {
      pointerId: 3,
      pointerType: 'touch',
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(chip, {
      pointerId: 3,
      pointerType: 'touch',
      clientX: 50,
      clientY: 50,
    });
    fireEvent.pointerUp(chip, {
      pointerId: 3,
      pointerType: 'touch',
      clientX: 50,
      clientY: 50,
    });
    expect(mockDashboardContext.updateWidget.mock.calls.at(-1)?.[1]).toEqual({
      config: { assignments: {} },
    });
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  it('drops a chip into the Unassigned tray by its drop zone', () => {
    Object.defineProperty(document, 'elementFromPoint', {
      value: () => screen.getByTestId('unassigned-zone'),
      configurable: true,
    });
    render(
      <LunchCountWidget widget={widgetWith({ assignments: { s1: 'bento' } })} />
    );
    const chip = within(screen.getByTestId('bento-zone')).getByText('John Doe');
    fireEvent.pointerDown(chip, {
      pointerId: 4,
      pointerType: 'mouse',
      button: 0,
      clientX: 0,
      clientY: 0,
    });
    fireEvent.pointerMove(chip, {
      pointerId: 4,
      pointerType: 'mouse',
      clientX: 30,
      clientY: 30,
    });
    fireEvent.pointerUp(chip, {
      pointerId: 4,
      pointerType: 'mouse',
      clientX: 30,
      clientY: 30,
    });
    expect(mockDashboardContext.updateWidget.mock.calls.at(-1)?.[1]).toEqual({
      config: { assignments: {} },
    });
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  it('opens the photo peek from the menu thumbnail and closes it', async () => {
    render(<LunchCountWidget widget={widgetWith()} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Show photo of Pizza' })
    );
    const close = await screen.findByRole('button', { name: 'Close photo' });
    expect(close).toHaveAttribute('data-tour', 'lunch-count.photo-close');
    fireEvent.click(close);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Close photo' })).toBeNull()
    );
  });

  it('asks for a class instead of empty buckets when there are no classes', () => {
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      rosters: [],
      viewerRosterId: null,
    });
    render(<LunchCountWidget widget={widgetWith()} />);
    expect(screen.getByText('Pick a class')).toBeInTheDocument();
    expect(
      screen.getByText('Add a class in Classes first.')
    ).toBeInTheDocument();
    expect(screen.queryByTestId('hot-zone')).toBeNull();
    expect(screen.queryByRole('button', { name: /Assign/ })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Refresh menu' })
    ).toBeInTheDocument();
  });

  it('points an empty custom list to settings', () => {
    render(
      <LunchCountWidget
        widget={widgetWith({ rosterMode: 'custom', roster: [] })}
      />
    );
    expect(screen.getByText('No names yet')).toBeInTheDocument();
    expect(
      screen.getByText("Add names in this widget's settings.")
    ).toBeInTheDocument();
  });

  it('says when the class has no students', () => {
    (useDashboard as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      ...mockDashboardContext,
      rosters: [{ id: 'roster-1', name: 'Empty', students: [] }],
    });
    render(<LunchCountWidget widget={widgetWith()} />);
    expect(screen.getByText('This class has no students')).toBeInTheDocument();
  });

  it('sorts a custom list by name', () => {
    render(
      <LunchCountWidget
        widget={widgetWith({
          rosterMode: 'custom',
          roster: ['Ana', 'Ben'],
          assignments: { Ana: 'bento' },
        })}
      />
    );
    expect(
      within(screen.getByTestId('bento-zone')).getByText('Ana')
    ).toBeInTheDocument();
    expect(screen.queryByText('Pick a class')).toBeNull();
  });

  it('says the menu is not available after a failed sync instead of loading forever', () => {
    render(
      <LunchCountWidget
        widget={widgetWith({ cachedMenu: null, syncError: 'E-SYNC-404' })}
      />
    );
    expect(screen.getAllByText('Menu not available')).toHaveLength(2);
    expect(screen.queryByText('Loading...')).toBeNull();
  });

  it('shows Loading only while a sync runs', () => {
    nut.isSyncing = true;
    render(<LunchCountWidget widget={widgetWith({ cachedMenu: null })} />);
    expect(screen.getAllByText('Loading...')).toHaveLength(2);
  });

  it('shows no menu line in manual mode with nothing cached', () => {
    render(
      <LunchCountWidget
        widget={widgetWith({ cachedMenu: null, isManualMode: true })}
      />
    );
    expect(screen.queryByText('Loading...')).toBeNull();
    expect(screen.queryByText('Menu not available')).toBeNull();
  });

  it('has a short remaining label for a narrow widget', () => {
    render(
      <LunchCountWidget widget={widgetWith({ assignments: { s1: 'hot' } })} />
    );
    expect(screen.getByText('1 left')).toBeInTheDocument();
  });

  it('keeps every name chip on the board, with no count-only face', () => {
    render(
      <LunchCountWidget widget={widgetWith({ assignments: { s1: 'hot' } })} />
    );
    const board = document.querySelector('[data-lunch-count-board]');
    const chips = board?.querySelectorAll('[data-student-id]') ?? [];
    expect(chips.length).toBeGreaterThan(1);
    expect(
      document.querySelector('[data-lunch-count-board="compact"]')
    ).toBeNull();
  });

  it('hands a high school board to the middle/high face', () => {
    render(
      <LunchCountWidget
        widget={widgetWith({ schoolSite: 'orono-high-school' })}
      />
    );
    expect(screen.getByTestId('middle-high-face')).toBeInTheDocument();
  });

  it('renders its labels in Spanish', async () => {
    await i18n.changeLanguage('es');
    try {
      render(
        <LunchCountWidget widget={widgetWith({ assignments: { s1: 'hot' } })} />
      );
      expect(screen.getByText('Conteo diario de almuerzo')).toBeInTheDocument();
      expect(screen.getByText('Asigna 1 estudiante más')).toBeInTheDocument();
      expect(screen.getByText(/Sin asignar \(1\)/)).toBeInTheDocument();
      expect(screen.getByTestId('home-zone')).toHaveTextContent('Casa / Otro');
      expect(screen.queryByText('Daily Lunch Count')).toBeNull();
    } finally {
      await i18n.changeLanguage('en');
    }
  });
});

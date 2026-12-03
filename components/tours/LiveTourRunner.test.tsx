import React, { useState, useSyncExternalStore } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { tourAttr, tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import type { GuidedLearningSet, WidgetType } from '@/types';
import { LiveTourRunner } from './LiveTourRunner';
import { TRY_HINT_MS } from '@/components/widgets/GuidedLearning/components/player/playback';
import { requestStartTour } from './tourState';
import { ANCHOR_SEARCH_MS } from './useAnchorElement';
import { AUTO_NEXT_WAIT_MS } from './autopilot';
import { tourHealthOf } from './tourHealth';
import { SAVED_TOUR_KEY } from './tourResume';
import {
  clearTourLayoutOverrides,
  clearTourWidgetPatches,
  clearTourHidden,
  getTourHidden,
  getTourLayoutOverrides,
  getTourWidgetPatches,
  useTourWidgetPatch,
} from '@/context/dashboardCanvasStore';
import { TOUR_DOCK_EVENT, type TourDockRequest } from './tourPrerequisites';
import { getTourFrame } from './tourFrame';
import { Z_INDEX } from '@/config/zIndex';
import {
  GLIDE_MS,
  LIVE_TICK_MS,
  SETTLE_CAP_MS,
  SETTLE_QUIET_MS,
  TICK_MS,
} from './playbackEngine';
// Loaded up front so the lazy picture renders within a test's fake frames.
import './TourMiniPlayer';

const h = vi.hoisted(() => {
  type Widget = {
    id: string;
    type: string;
    z?: number;
    transient?: boolean;
    minimized?: boolean;
    flipped?: boolean;
  };
  const board = {
    id: 'board-1',
    widgets: [] as Widget[],
    selectedWidgetId: null as string | null,
    transientSpawns: false,
    readOnly: false,
    zoom: 1,
    annotating: false,
    version: 0,
    listeners: new Set<() => void>(),
  };
  const emit = () => {
    board.version++;
    board.listeners.forEach((l) => l());
  };
  let n = 0;
  const actions = {
    addWidget: vi.fn((type: string) => {
      board.widgets = [
        ...board.widgets,
        {
          id: `w${++n}`,
          type,
          ...(board.transientSpawns ? { transient: true } : {}),
        },
      ];
      emit();
    }),
    setTourTransientSpawns: vi.fn((on: boolean) => {
      board.transientSpawns = on;
    }),
    removeWidgets: vi.fn((ids: string[]) => {
      board.widgets = board.widgets.filter((w) => !ids.includes(w.id));
      emit();
    }),
    addTourWidget: vi.fn((type: string, _layout?: object) => {
      const id = `t${++n}`;
      board.widgets = [...board.widgets, { id, type, transient: true }];
      emit();
      return id;
    }),
    commitTourWidgets: vi.fn((ids: readonly string[]) => {
      board.widgets = board.widgets.map((w) =>
        ids.includes(w.id) ? { id: w.id, type: w.type } : w
      );
      emit();
    }),
    discardTourWidgets: vi.fn((ids: readonly string[]) => {
      board.widgets = board.widgets.filter(
        (w) => !(w.transient && ids.includes(w.id))
      );
      emit();
    }),
    updateWidget: vi.fn((id: string, changes: Partial<Widget>) => {
      board.widgets = board.widgets.map((w) =>
        w.id === id ? { ...w, ...changes } : w
      );
      emit();
    }),
    addToast: vi.fn(),
    setZoom: vi.fn((zoom: number) => {
      board.zoom = zoom;
      emit();
    }),
    openAnnotation: vi.fn(() => {
      board.annotating = true;
      emit();
    }),
    closeAnnotation: vi.fn(() => {
      board.annotating = false;
      emit();
    }),
    setSelectedWidgetId: vi.fn((id: string | null) => {
      board.selectedWidgetId = id;
      emit();
    }),
    createNewDashboard: vi.fn((_name: string) => {
      board.id = 'practice';
      board.widgets = [];
      board.readOnly = false;
      emit();
      return Promise.resolve('practice');
    }),
  };
  type BoardRow = {
    id: string;
    name: string;
    createdAt: number;
    collectionId?: string;
  };
  type CollectionRow = {
    id: string;
    name: string;
    createdAt: number;
    linkedCollectionId?: string;
  };
  const boards: BoardRow[] = [{ id: 'board-1', name: 'Mine', createdAt: 0 }];
  const collections: CollectionRow[] = [];
  const boardActions = {
    loadDashboard: vi.fn((id: string) => {
      board.id = id;
      emit();
    }),
    deleteDashboard: vi.fn((id: string) => {
      const i = boards.findIndex((b) => b.id === id);
      if (i >= 0) boards.splice(i, 1);
      emit();
      return Promise.resolve();
    }),
    deleteCollection: vi.fn((id: string, _mode: string) => {
      const i = collections.findIndex((c) => c.id === id);
      if (i >= 0) collections.splice(i, 1);
      emit();
      return Promise.resolve();
    }),
  };
  const reset = () => {
    boards.splice(0, boards.length, {
      id: 'board-1',
      name: 'Mine',
      createdAt: 0,
    });
    collections.splice(0, collections.length);
    Object.values(boardActions).forEach((fn) => fn.mockClear());
    board.id = 'board-1';
    board.widgets = [];
    board.readOnly = false;
    board.selectedWidgetId = null;
    board.transientSpawns = false;
    board.zoom = 1;
    board.annotating = false;
    n = 0;
    Object.values(actions).forEach((fn) => fn.mockClear());
  };
  return {
    board,
    actions,
    boards,
    collections,
    boardActions,
    emit,
    reset,
    canAccess: vi.fn((_id: string) => true),
    loadTour: vi.fn(),
    loadDraft: vi.fn(),
    user: null as { uid: string } | null,
    permissions: [] as { widgetType: string; config?: object }[],
    runLog: {
      update: vi.fn(),
      miss: vi.fn(),
      end: vi.fn(),
      flush: vi.fn(),
    },
    startRunLog: vi.fn(),
    sparty: false,
    dockOpens: false,
  };
});

vi.mock('@/components/sparty/useShowSparty', () => ({
  useShowSparty: () => h.sparty,
}));

vi.mock('./tourRuns', () => ({
  startTourRunLog: (...args: unknown[]) => {
    h.startRunLog(...args);
    return h.runLog;
  },
}));

const recordFinished = vi.hoisted(() => vi.fn());
vi.mock('@/utils/gettingStartedProgress', () => ({
  recordTourFinished: recordFinished,
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessFeature: (id: string) => h.canAccess(id),
    user: h.user,
    featurePermissions: h.permissions,
  }),
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => {
    useSyncExternalStore(
      (l) => {
        h.board.listeners.add(l);
        return () => h.board.listeners.delete(l);
      },
      () => h.board.version
    );
    return {
      ...h.actions,
      isActiveBoardReadOnly: h.board.readOnly,
      zoom: h.board.zoom,
      annotationActive: h.board.annotating,
      rosters: [],
      selectedWidgetId: h.board.selectedWidgetId,
      activeDashboard: {
        id: h.board.id,
        widgets: h.board.widgets,
        defaultRosterId: 'class-1',
      },
      dashboards: [...h.boards],
      loadDashboard: h.boardActions.loadDashboard,
      deleteDashboard: h.boardActions.deleteDashboard,
      collectionsApi: {
        collections: [...h.collections],
        deleteCollection: h.boardActions.deleteCollection,
      },
    };
  },
}));

// Tour conditions as a tiny store, so a fact turning true re-renders the runner.
const conds = vi.hoisted(() => {
  const facts = new Map<string, boolean>();
  const listeners = new Set<() => void>();
  let version = 0;
  return {
    facts,
    listeners,
    get version() {
      return version;
    },
    set(ref: string, value: boolean) {
      facts.set(ref, value);
      version++;
      listeners.forEach((l) => l());
    },
  };
});
vi.mock('./useTourConditions', () => ({
  useTourConditions: () => {
    useSyncExternalStore(
      (l) => {
        conds.listeners.add(l);
        return () => conds.listeners.delete(l);
      },
      () => conds.version
    );
    return (ref: string) => conds.facts.get(ref);
  },
}));

vi.mock('@/components/gettingStarted/GettingStartedNextOffer', () => ({
  GettingStartedNextOffer: ({
    finishedSetId,
    onClose,
  }: {
    finishedSetId: string;
    onClose: () => void;
  }) => (
    <button data-testid="next-offer" onClick={onClose}>
      Offer after {finishedSetId}
    </button>
  ),
}));

vi.mock('@/hooks/useGuidedLearning', () => ({
  loadBuildingSet: h.loadDraft,
}));

vi.mock('./publishedTours', () => ({
  loadRunnableTour: h.loadTour,
}));

// jsdom can't picture the board; a test run moves on without one.
vi.mock('./stepSnapshot', () => ({
  captureStepSnapshot: () => Promise.resolve(null),
}));

// Routes the tests can override, so Take me back has a path to walk; real routes otherwise.
const routes = vi.hoisted(() => new Map<string, { path: string[] }[]>());
vi.mock('@/config/tourAnchorRoutes', async (importOriginal) => {
  const real =
    await importOriginal<typeof import('@/config/tourAnchorRoutes')>();
  return {
    ...real,
    tourAnchorRoutes: (ref: string) =>
      routes.get(ref) ?? real.tourAnchorRoutes(ref),
    tourAnchorHealRoutes: (ref: string) =>
      routes.get(ref) ?? real.tourAnchorHealRoutes(ref),
  };
});

vi.mock('./settingsTab', () => ({
  fieldSettingsTab: (_type: string, key: string) =>
    key === 'fontFamily' ? 'style' : 'settings',
}));

type Binding = {
  anchor: string;
  action:
    'click' | 'observe' | 'toggle' | 'select' | 'type' | 'drag' | 'resize';
  value?: boolean | string;
  teacherMustClick?: boolean;
  fallback?: { role: string; name: string };
  showWhen?: string[];
  doneWhen?: string;
};

// Every fixture is a tour-mode set; 'guided' turns autopilot on, as the migration did.
const makeSet = (
  steps: Binding[],
  setupWidgets: WidgetType[] = [],
  mode: GuidedLearningSet['mode'] = 'structured'
): GuidedLearningSet =>
  ({
    id: 'set-1',
    title: 'Tour',
    mode: 'tour',
    imageUrls: [],
    steps: [
      ...steps.map((tour, i) => ({
        id: `s${i}`,
        label: `Step ${i + 1}`,
        tour,
      })),
    ],
    tourSetup: {
      widgets: setupWidgets,
      useTeacherBoard: true,
      ...(mode === 'guided' ? { autopilot: true } : {}),
    },
  }) as unknown as GuidedLearningSet;

// A stand-in board that renders the anchors a tour needs.
const Fixture: React.FC = () => {
  const widgets = useSyncExternalStore(
    (l) => {
      h.board.listeners.add(l);
      return () => h.board.listeners.delete(l);
    },
    () => h.board.widgets
  );
  const [menuRow, setMenuRow] = useState(0);
  const [sideOpen, setSideOpen] = useState(false);
  return (
    <div>
      <div role="menu" aria-label="Quiz card menu">
        <button
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={sideOpen}
          {...tourTypeAttr('quiz-library.card-share-menu', 'quiz')}
          onPointerEnter={() => setSideOpen(true)}
          onPointerLeave={() => setSideOpen(false)}
        >
          Share row
        </button>
      </div>
      {sideOpen && (
        <div role="menu" aria-label="Share">
          <button
            role="menuitem"
            {...tourTypeAttr('quiz-library.card-share-plc', 'quiz')}
          >
            Share with PLC
          </button>
        </div>
      )}
      {[1, 2, 3].map((n) => (
        <button
          key={n}
          {...tourFieldAttr('library-shell.archive-menu', 'quiz', `row-${n}`)}
          onClick={() => setMenuRow(n)}
        >
          Quiz menu {n}
        </button>
      ))}
      {menuRow > 0 && (
        <button
          {...tourFieldAttr(
            'library-shell.archive-menu-item',
            'quiz',
            `row-${menuRow}-item-1`
          )}
        >
          Publish {menuRow}
        </button>
      )}
      <button
        {...tourTypeAttr('dock.item', 'dice')}
        onClick={() => {
          if (h.dockOpens) h.actions.addWidget('dice');
        }}
      >
        Dice
      </button>
      <button {...tourAttr('sidebar.boards')}>Boards</button>
      <div hidden>
        <input {...tourAttr('library.search')} aria-label="Search" />
      </div>
      <button>Elsewhere</button>
      {widgets.map((w) => (
        <div
          key={w.id}
          data-draggable-window=""
          {...tourAttr('widget.window', w.id, w.type)}
        >
          <div {...tourAttr('widget.resize-handle', w.id, w.type)}>
            Resize {w.id}
          </div>
          <button {...tourAttr('widget.settings-opener', w.id, w.type)}>
            Settings {w.id}
          </button>
          <button {...tourAttr('widget.close', w.id)}>Close {w.id}</button>
        </div>
      ))}
    </div>
  );
};

const frames = async (ms = 50) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

// A Live tour's tip comes in once the ring has settled and glided; stepped so each phase's timer gets its turn.
const tipIn = async (ms = SETTLE_CAP_MS + 100) => {
  for (let t = 0; t < ms; t += 50) await frames(50);
};

const start = async (set: GuidedLearningSet) => {
  h.loadTour.mockResolvedValue(set);
  render(
    <>
      <Fixture />
      <LiveTourRunner />
    </>
  );
  act(() => {
    requestStartTour({ setId: set.id });
  });
  await frames();
};

// The tour bar's button; the step card may show its own copy.
const barButton = (name: string) =>
  within(screen.getByTestId('tour-bar')).getByRole('button', { name });

const progress = () =>
  screen
    .getByText(/^Step \d+ of \d+$/)
    .textContent?.replace(/^Step (\d+) of (\d+)$/, '$1 / $2');

const scrollIntoView = vi.fn();

beforeEach(() => {
  // jsdom has no layout: anything under [hidden] is zero-size, the rest is a 40px box.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      const size = this.closest('[hidden]') ? 0 : 40;
      // A test moves or resizes an element by setting these.
      const x = Number(this.dataset.testX ?? 10);
      const w = Number(this.dataset.testW ?? size);
      return new DOMRect(x, 10, w, this.dataset.testW ? w : size);
    }
  );
  scrollIntoView.mockClear();
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
  h.loadTour.mockReset();
  h.loadDraft.mockReset();
  vi.useFakeTimers();
  h.reset();
  h.canAccess.mockImplementation(() => true);
  h.user = null;
  h.permissions = [];
  h.dockOpens = false;
  h.startRunLog.mockClear();
  Object.values(h.runLog).forEach((fn) => fn.mockClear());
  conds.facts.clear();
  routes.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
});

// Adds step fields (text, cursor) to a set's tour steps, in order.
const withSteps = (
  set: GuidedLearningSet,
  extras: Record<string, unknown>[]
): GuidedLearningSet => ({
  ...set,
  steps: set.steps.map((st) =>
    st.id.startsWith('s') ? { ...st, ...extras[Number(st.id.slice(1))] } : st
  ),
});

// Gives each anchored step a picture of its own control.
const withThumbnails = (
  set: GuidedLearningSet,
  url = 'https://example.com/slide.png'
): GuidedLearningSet => ({
  ...set,
  steps: set.steps.map((st) =>
    st.tour
      ? {
          ...st,
          tour: {
            ...st.tour,
            thumbnail: { url, anchor: st.tour.anchor, w: 640, h: 360 },
          },
        }
      : st
  ),
});

describe('LiveTourRunner', () => {
  it('adds a missing setup widget, anchors to it, and removes it on teardown', async () => {
    h.board.widgets = [{ id: 'mine', type: 'dice' }];
    await start(
      makeSet(
        [{ anchor: 'widget.settings-opener', action: 'observe' }],
        ['dice', 'clock']
      )
    );
    expect(h.actions.addWidget).toHaveBeenCalledTimes(1);
    expect(h.actions.addWidget).toHaveBeenCalledWith('clock');
    expect(progress()).toBe('1 / 1');
    const ring = screen.getByTestId('tour-spotlight-ring');
    expect(ring).toBeInTheDocument();

    fireEvent.click(barButton('Done'));
    expect(
      screen.getByText(/^Keep the .*from this tour\?$/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Put my board back' }));
    expect(h.actions.removeWidgets).toHaveBeenCalledWith(['w1']);
    expect(h.board.widgets.map((w) => w.id)).toEqual(['mine']);
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
  });

  it('starts every tour on a clean frame and puts it back at the end', async () => {
    h.board.zoom = 1.5;
    h.board.annotating = true;
    h.board.widgets = [{ id: 'mine', type: 'clock', flipped: true }];
    await start(
      makeSet([
        { anchor: 'dock.quick-access-2', action: 'observe' },
        { anchor: 'dock.item:poll', action: 'click' },
      ])
    );
    expect(h.board.zoom).toBe(1);
    expect(h.board.annotating).toBe(false);
    expect(h.board.widgets[0].flipped).toBe(false);
    expect(getTourFrame()).toMatchObject({
      active: true,
      dockItemTypes: ['poll'],
      quickAccess: [false, true],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    expect(getTourFrame().active).toBe(false);
    expect(h.board.zoom).toBe(1.5);
    expect(h.board.annotating).toBe(true);
    expect(h.board.widgets[0].flipped).toBe(true);
  });

  it('prefers the tour-added widget for per-widget anchors', async () => {
    h.board.widgets = [{ id: 'mine', type: 'clock' }];
    await start(
      makeSet([{ anchor: 'widget.settings-opener', action: 'click' }], ['dice'])
    );
    fireEvent.click(screen.getByText('Settings mine'));
    await frames();
    expect(progress()).toBe('1 / 1');
    fireEvent.click(screen.getByText('Settings w1'));
    await frames();
    expect(
      screen.getByText(/^Keep the .*from this tour\?$/)
    ).toBeInTheDocument();
  });

  it('tears down only the widget it added, not a same-type one added mid-tour', async () => {
    await start(
      makeSet([{ anchor: 'sidebar.boards', action: 'observe' }], ['dice'])
    );
    expect(h.board.widgets.map((w) => w.id)).toEqual(['w1']);
    act(() => h.actions.addWidget('dice'));
    await frames();
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    fireEvent.click(screen.getByRole('button', { name: 'Put my board back' }));
    expect(h.actions.removeWidgets).toHaveBeenCalledWith(['w1']);
    expect(h.board.widgets.map((w) => w.id)).toEqual(['w2']);
  });

  it('scrolls the anchor into view once, when first found', async () => {
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]));
    await frames();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenCalledWith({
      block: 'nearest',
      inline: 'nearest',
    });
    expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByText('Boards'));
  });

  it('keeps the added widgets when asked', async () => {
    await start(
      makeSet([{ anchor: 'sidebar.boards', action: 'observe' }], ['dice'])
    );
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep them' }));
    expect(h.actions.removeWidgets).not.toHaveBeenCalled();
    expect(h.board.widgets).toHaveLength(1);
  });

  it('tracks the anchor when it moves', async () => {
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]));
    const target = screen.getByText('Boards');
    let x = 100;
    vi.spyOn(target, 'getBoundingClientRect').mockImplementation(
      () => ({ x, y: 40, width: 80, height: 30 }) as DOMRect
    );
    await frames();
    const ring = () => screen.getByTestId('tour-spotlight-ring');
    expect(ring().getAttribute('x')).toBe('94');
    x = 300;
    fireEvent.scroll(window);
    await frames();
    expect(ring().getAttribute('x')).toBe('294');
  });

  it('advances on a click on the anchor but not elsewhere', async () => {
    await start(
      makeSet([
        { anchor: 'dock.item:dice', action: 'click' },
        { anchor: 'sidebar.boards', action: 'click' },
      ])
    );
    expect(progress()).toBe('1 / 2');
    fireEvent.click(screen.getByText('Elsewhere'));
    fireEvent.click(screen.getByText('Boards'));
    await frames();
    expect(progress()).toBe('1 / 2');
    fireEvent.click(screen.getByText('Dice'));
    await frames();
    expect(progress()).toBe('2 / 2');
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    await frames();
    expect(progress()).toBe('1 / 2');
  });

  it('advances a click step on a side-menu row once hovering opens its menu', async () => {
    await start(
      makeSet([
        { anchor: 'quiz-library.card-share-menu:quiz', action: 'click' },
        { anchor: 'sidebar.boards', action: 'click' },
      ])
    );
    expect(progress()).toBe('1 / 2');
    const row = screen.getByText('Share row');
    // Passing over the row on the way elsewhere doesn't count.
    fireEvent.pointerEnter(row);
    await frames(100);
    fireEvent.pointerLeave(row);
    await frames(400);
    expect(progress()).toBe('1 / 2');
    fireEvent.pointerEnter(row);
    await frames(400);
    expect(progress()).toBe('2 / 2');
  });

  it('keeps an open menu behind the dim on a step with no control', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(200, 100, 120, 40)
    );
    const set = makeSet([
      { anchor: 'sidebar.boards', action: 'observe' },
      { anchor: 'sidebar.boards', action: 'observe' },
    ]);
    const steps = set.steps.map((step, i) =>
      i === 1 ? { ...step, tour: undefined } : step
    );
    await start({ ...set, steps });
    fireEvent.click(barButton('Next'));
    await frames(400);
    expect(
      screen.getByTestId('tour-spotlight-hit').getAttribute('d')?.match(/M/g)
        ?.length
    ).toBe(1);
  });

  it('counts a side menu the teacher opened before the step began', async () => {
    await start(
      makeSet([
        { anchor: 'sidebar.boards', action: 'click' },
        { anchor: 'quiz-library.card-share-menu:quiz', action: 'click' },
        { anchor: 'dock.item:dice', action: 'click' },
      ])
    );
    fireEvent.pointerEnter(screen.getByText('Share row'));
    fireEvent.click(screen.getByText('Boards'));
    await frames(100);
    await frames(1000);
    expect(progress()).toBe('3 / 3');
  });

  it('keeps an open menu reachable while a side-menu step waits for its control', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(200, 100, 120, 40)
    );
    await start(
      makeSet([
        { anchor: 'quiz-library.card-share-plc:quiz', action: 'click' },
        { anchor: 'sidebar.boards', action: 'click' },
      ])
    );
    const row = screen.getByText('Share row');
    fireEvent.pointerEnter(row);
    await frames(400);
    const hit = () =>
      screen.getByTestId('tour-spotlight-hit').getAttribute('d');
    // The side menu closed: the dim still lets the pointer reach the open menu.
    fireEvent.pointerLeave(row);
    await frames(100);
    expect(screen.queryByText('Share with PLC')).toBeNull();
    expect(hit()?.match(/M/g)?.length).toBe(2);
    fireEvent.pointerEnter(row);
    await frames(100);
    fireEvent.click(screen.getByText('Share with PLC'));
    await frames();
    expect(progress()).toBe('2 / 2');
  });

  it('lets the teacher pick any row, then follows that row into its menu', async () => {
    await start(
      makeSet([
        { anchor: 'library-shell.archive-menu:quiz#row-*', action: 'click' },
        {
          anchor: 'library-shell.archive-menu-item:quiz#row-1-item-1',
          action: 'click',
        },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    expect(progress()).toBe('1 / 3');
    fireEvent.click(screen.getByText('Quiz menu 3'));
    await frames();
    expect(progress()).toBe('2 / 3');
    fireEvent.click(screen.getByText('Publish 3'));
    await frames();
    expect(progress()).toBe('3 / 3');
  });

  it('advances when the dock click opens the widget the step spawns', async () => {
    h.dockOpens = true;
    const set = makeSet([
      { anchor: 'dock.item:dice', action: 'click' },
      { anchor: 'sidebar.boards', action: 'click' },
    ]);
    set.steps[0].tour = {
      anchor: 'dock.item:dice',
      action: 'click',
      spawns: {
        type: 'dice',
        slot: 0,
        xProp: 0.2,
        yProp: 0.1,
        wProp: 0.5,
        hProp: 0.8,
      },
    };
    // A cleared stage, so the app's own addWidget makes an unsaved tour widget.
    set.tourSetup = { widgets: [] };
    await start(set);
    expect(progress()).toBe('1 / 2');
    fireEvent.click(screen.getByText('Dice'));
    await frames();
    expect(h.board.widgets).toHaveLength(1);
    expect(progress()).toBe('2 / 2');
  });

  it('advances a type step on change, not on the click into the field', async () => {
    await start(
      makeSet([
        { anchor: 'sidebar.boards', action: 'type', value: 'Warm up' },
        { anchor: 'dock.item:dice', action: 'click' },
      ])
    );
    fireEvent.click(screen.getByText('Boards'));
    await frames();
    expect(progress()).toBe('1 / 2');
    fireEvent.change(screen.getByText('Boards'));
    await frames();
    expect(progress()).toBe('2 / 2');
  });

  it('advances a toggle step on a click of the anchor', async () => {
    await start(
      makeSet([
        { anchor: 'dock.item:dice', action: 'toggle', value: true },
        { anchor: 'sidebar.boards', action: 'click' },
      ])
    );
    fireEvent.click(screen.getByText('Dice'));
    await frames();
    expect(progress()).toBe('2 / 2');
  });

  it('waits for Next on an observe step', async () => {
    await start(
      makeSet([
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'dock.item:dice', action: 'observe' },
      ])
    );
    fireEvent.click(screen.getByText('Boards'));
    await frames();
    expect(progress()).toBe('1 / 2');
    fireEvent.click(barButton('Next'));
    await frames();
    expect(progress()).toBe('2 / 2');
    fireEvent.click(barButton('Done'));
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
  });

  it('puts Next on the step card for steps the teacher moves on from', async () => {
    await start(
      makeSet([
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'sidebar.boards', action: 'click' },
      ])
    );
    await frames();
    fireEvent.click(screen.getByTestId('tour-tip-next'));
    await frames();
    expect(progress()).toBe('2 / 2');
    expect(screen.queryByTestId('tour-tip-next')).toBeNull();
  });

  it('keeps the line breaks the author typed in the step text', async () => {
    const set = makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]);
    (set.steps[0] as { text?: string }).text =
      'Click **Completed**.\n\n*If the quiz is live, end it.';
    await start(set);
    await frames();
    const body = screen.getByText(/If the quiz is live/, { selector: 'p' });
    expect(body).toHaveClass('whitespace-pre-line');
    expect(body.textContent).toBe(
      'Click Completed.\n\n*If the quiz is live, end it.'
    );
    expect(body.querySelector('strong')).toHaveTextContent('Completed');
  });

  it('exits on Escape and offers teardown', async () => {
    await start(
      makeSet([{ anchor: 'sidebar.boards', action: 'click' }], ['dice'])
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      screen.getByText(/^Keep the .*from this tour\?$/)
    ).toBeInTheDocument();
  });

  it('leaves Escape inside an app panel to that panel', async () => {
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'click' }]));
    const panel = document.createElement('div');
    panel.setAttribute('data-widget-portal', '');
    const input = document.createElement('input');
    panel.appendChild(input);
    document.body.appendChild(panel);
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.keyDown(panel, { key: 'Escape' });
    expect(screen.getByTestId('live-tour')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByTestId('tour-callout'), { key: 'Escape' });
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
    panel.remove();
  });

  it('exits on Escape with nothing to tear down', async () => {
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'click' }]));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
  });

  it('offers a practice board when the board is view-only', async () => {
    h.board.readOnly = true;
    await start(
      makeSet([{ anchor: 'sidebar.boards', action: 'click' }], ['dice'])
    );
    expect(h.actions.addWidget).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Start on a practice board' })
    );
    await frames();
    expect(h.actions.createNewDashboard).toHaveBeenCalledWith('Tour practice');
    expect(h.actions.addWidget).toHaveBeenCalledWith('dice');
    expect(progress()).toBe('1 / 1');
  });

  it('stops with a message if the practice board never opens', async () => {
    h.board.readOnly = true;
    h.actions.createNewDashboard.mockImplementationOnce(() =>
      Promise.resolve('practice')
    );
    await start(
      makeSet([{ anchor: 'sidebar.boards', action: 'click' }], ['dice'])
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Start on a practice board' })
    );
    await frames(2500);
    expect(h.actions.addWidget).not.toHaveBeenCalled();
    expect(h.actions.addToast).toHaveBeenCalledWith(
      "Couldn't open the practice board. Try the tour again.",
      'error'
    );
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
  });

  it('ignores a second start while a tour is open', async () => {
    await start(
      makeSet([{ anchor: 'sidebar.boards', action: 'observe' }], ['dice'])
    );
    h.loadTour.mockResolvedValue(
      makeSet([
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'dock.item:dice', action: 'observe' },
      ])
    );
    act(() => {
      requestStartTour({ setId: 'set-2' });
    });
    await frames();
    expect(h.loadTour).toHaveBeenCalledTimes(1);
    expect(progress()).toBe('1 / 1');
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    expect(
      screen.getByText(/^Keep the .*from this tour\?$/)
    ).toBeInTheDocument();
  });

  it('runs the published snapshot, never the saved draft, from a launch point', async () => {
    h.loadDraft.mockResolvedValue(
      makeSet([
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'dock.item:dice', action: 'observe' },
      ])
    );
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]));
    expect(h.loadTour).toHaveBeenCalledWith('set-1');
    expect(h.loadDraft).not.toHaveBeenCalled();
    expect(progress()).toBe('1 / 1');
  });

  it('runs the saved set for a Studio preview', async () => {
    h.loadDraft.mockResolvedValue(
      makeSet([
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'dock.item:dice', action: 'observe' },
      ])
    );
    render(
      <>
        <Fixture />
        <LiveTourRunner />
      </>
    );
    act(() => {
      requestStartTour({ setId: 'set-1', draft: true });
    });
    await frames();
    expect(h.loadTour).not.toHaveBeenCalled();
    expect(progress()).toBe('1 / 2');
  });

  it('says the tour is unavailable when nothing is published', async () => {
    h.loadTour.mockResolvedValue(null);
    render(<LiveTourRunner />);
    act(() => {
      requestStartTour({ setId: 'set-1' });
    });
    await frames();
    expect(h.actions.addToast).toHaveBeenCalledWith(
      expect.any(String),
      'error'
    );
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
  });

  it('toasts when the set has no tour steps', async () => {
    await start(makeSet([]));
    expect(h.actions.addToast).toHaveBeenCalledWith(
      "This tour isn't available right now.",
      'error'
    );
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
  });
});

describe('LiveTourRunner polish', () => {
  const cursor = () => screen.queryByTestId('gl-cursor');

  it('hints with the cursor after 5s on a click step', async () => {
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'click' }]));
    await frames();
    await frames(TRY_HINT_MS - 200);
    expect(cursor()).not.toBeInTheDocument();
    await frames(200);
    expect(cursor()).toBeInTheDocument();
  });

  it('replays the move once after Show me, not on later steps', async () => {
    await start(
      makeSet([
        { anchor: 'dock.item:dice', action: 'click' },
        { anchor: 'sidebar.boards', action: 'click' },
      ])
    );
    await frames();
    fireEvent.click(screen.getByRole('button', { name: 'Show me' }));
    await frames();
    expect(cursor()).toBeInTheDocument();
    fireEvent.click(screen.getByText('Dice'));
    await frames();
    expect(progress()).toBe('2 / 2');
    await frames();
    expect(cursor()).not.toBeInTheDocument();
  });

  it('keeps the cursor off observe steps and steps that hide it', async () => {
    await start(
      withSteps(
        makeSet([
          { anchor: 'sidebar.boards', action: 'observe' },
          { anchor: 'dock.item:dice', action: 'click' },
        ]),
        [{}, { cursor: { hide: true } }]
      )
    );
    expect(
      screen.queryByRole('button', { name: 'Show me' })
    ).not.toBeInTheDocument();
    fireEvent.click(barButton('Next'));
    await frames(TRY_HINT_MS + 100);
    expect(progress()).toBe('2 / 2');
    expect(
      screen.queryByRole('button', { name: 'Show me' })
    ).not.toBeInTheDocument();
    expect(cursor()).not.toBeInTheDocument();
  });

  it('renders bold and links in step text', async () => {
    await start(
      withSteps(makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]), [
        { text: 'Open **Boards** or [read more](https://example.com)' },
      ])
    );
    expect(screen.getByText('Boards', { selector: 'strong' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'read more' })).toHaveAttribute(
      'href',
      'https://example.com'
    );
  });

  it('reads each step aloud once turned on', async () => {
    const speak = vi.fn<(u: { text: string }) => void>();
    vi.stubGlobal('speechSynthesis', { speak, cancel: vi.fn() });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        text: string;
        constructor(text: string) {
          this.text = text;
        }
      }
    );
    await start(
      withSteps(
        makeSet([
          { anchor: 'sidebar.boards', action: 'observe' },
          { anchor: 'dock.item:dice', action: 'observe' },
        ]),
        [{ text: 'Your **boards** live here.' }, { text: 'Add dice.' }]
      )
    );
    expect(speak).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }));
    expect(speak.mock.calls[0][0].text).toBe('Step 1. Your boards live here.');
    fireEvent.click(barButton('Next'));
    await frames();
    expect(speak.mock.calls[1][0].text).toBe('Step 2. Add dice.');
  });

  it('skips the callout animation under reduced motion', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'click' }]));
    expect(screen.getByTestId('tour-callout').style.animation).toBe('');
    await frames();
    fireEvent.click(screen.getByRole('button', { name: 'Show me' }));
    await frames();
    expect(cursor()).toHaveAttribute('data-arrived', 'true');
  });

  it('animates the callout in by default', async () => {
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'click' }]));
    expect(screen.getByTestId('tour-callout').style.animation).toContain(
      'gl-callout-in'
    );
  });
});

describe('LiveTourRunner modes', () => {
  const status = () => screen.queryByTestId('tour-auto-status');
  const autopilotSwitch = () =>
    screen.getByRole('switch', { name: 'Autopilot' });
  // Steps in small slices so each render's timers get scheduled.
  const run = async (ms = 50) => {
    for (let t = 0; t < ms; t += 50) await frames(Math.min(50, ms - t));
  };
  const AUTO_TYPES = [
    'pointerover',
    'pointerdown',
    'mousedown',
    'pointerup',
    'mouseup',
    'click',
  ];
  const recordEvents = (el: HTMLElement) => {
    const seen: string[] = [];
    AUTO_TYPES.forEach((type) =>
      el.addEventListener(type, () => seen.push(type))
    );
    return seen;
  };

  it('Structured: Next always shows and advances a click step', async () => {
    await start(
      makeSet([
        { anchor: 'dock.item:dice', action: 'click' },
        { anchor: 'sidebar.boards', action: 'click' },
      ])
    );
    const clicks = recordEvents(screen.getByText('Dice'));
    await run(10_000);
    expect(clicks).toEqual([]);
    expect(progress()).toBe('1 / 2');
    expect(status()).not.toBeInTheDocument();
    expect(autopilotSwitch()).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(barButton('Next'));
    await frames();
    expect(progress()).toBe('2 / 2');
  });

  it('Guided: glides, clicks with a full pointer sequence, waits for the next anchor, continues', async () => {
    await start(
      makeSet(
        [
          { anchor: 'dock.item:dice', action: 'click' },
          { anchor: 'sidebar.boards', action: 'click' },
        ],
        [],
        'guided'
      )
    );
    const dice = recordEvents(screen.getByText('Dice'));
    await frames();
    expect(status()).toHaveTextContent('Playing each step for you');
    await run(1000);
    expect(dice).toEqual([]);
    await run(1000);
    expect(screen.getByTestId('gl-cursor')).toBeInTheDocument();
    await run(2000);
    expect(dice).toEqual(AUTO_TYPES);
    expect(progress()).toBe('2 / 2');
    const boards = recordEvents(screen.getByText('Boards'));
    await run(4000);
    expect(boards).toEqual(AUTO_TYPES);
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
  });

  it('Guided: observe steps move on at reading pace', async () => {
    await start(
      makeSet(
        [
          { anchor: 'sidebar.boards', action: 'observe' },
          { anchor: 'dock.item:dice', action: 'observe' },
        ],
        [],
        'guided'
      )
    );
    await run(2800);
    expect(progress()).toBe('1 / 2');
    await run(400);
    expect(progress()).toBe('2 / 2');
  });

  it('Guided: a destructive anchor is demonstrated, then left to the teacher', async () => {
    await start(
      makeSet(
        [
          { anchor: 'widget.close', action: 'click' },
          { anchor: 'sidebar.boards', action: 'observe' },
        ],
        ['dice'],
        'guided'
      )
    );
    const close = recordEvents(screen.getByText('Close w1'));
    await run(4000);
    expect(close).toEqual([]);
    expect(progress()).toBe('1 / 2');
    expect(status()).toHaveTextContent('Autopilot paused for your click');
    fireEvent.click(screen.getByText('Close w1'));
    await frames();
    expect(progress()).toBe('2 / 2');
  });

  it('Guided: a fallback-only step is found by role and name, then left to the teacher', async () => {
    await start(
      makeSet(
        [
          {
            anchor: '',
            action: 'click',
            fallback: { role: 'button', name: 'Elsewhere' },
          },
          { anchor: 'sidebar.boards', action: 'observe' },
        ],
        [],
        'guided'
      )
    );
    const elsewhere = recordEvents(screen.getByText('Elsewhere'));
    await run(4000);
    expect(elsewhere).toEqual([]);
    expect(progress()).toBe('1 / 2');
    expect(status()).toHaveTextContent('Autopilot paused for your click');
    fireEvent.click(screen.getByText('Elsewhere'));
    await frames();
    expect(progress()).toBe('2 / 2');
  });

  const setPolicy = (tourAutopilotPolicy: string) => {
    h.permissions = [
      { widgetType: 'guided-learning', config: { tourAutopilotPolicy } },
    ];
  };

  it('Guided: tour-safe is the default and keeps the click on a destructive step with the teacher', async () => {
    await start(
      makeSet(
        [{ anchor: 'widget.close', action: 'click', teacherMustClick: false }],
        ['clock'],
        'guided'
      )
    );
    const close = recordEvents(screen.getByText('Close w1'));
    await run(4000);
    expect(close).toEqual([]);
    expect(status()).toHaveTextContent('Autopilot paused for your click');
  });

  const confirmSet = () =>
    makeSet(
      [
        { anchor: 'widget.close', action: 'click' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ],
      ['clock'],
      'guided'
    );

  it('Guided: confirm asks before a destructive step, and Do it performs it', async () => {
    setPolicy('confirm');
    await start(confirmSet());
    const close = recordEvents(screen.getByText('Close w1'));
    await run(4000);
    expect(close).toEqual([]);
    expect(screen.getByTestId('tour-auto-confirm')).toHaveTextContent(
      'Autopilot will do this step. Go ahead?'
    );
    expect(status()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Do it' }));
    await run(500);
    expect(close).toEqual(AUTO_TYPES);
    expect(progress()).toBe('2 / 2');
  });

  it("Guided: confirm's I'll do it leaves the step to the teacher", async () => {
    setPolicy('confirm');
    await start(confirmSet());
    const close = recordEvents(screen.getByText('Close w1'));
    await run(4000);
    fireEvent.click(screen.getByRole('button', { name: "I'll do it" }));
    await run(4000);
    expect(close).toEqual([]);
    expect(screen.queryByTestId('tour-auto-confirm')).not.toBeInTheDocument();
    expect(status()).toHaveTextContent('Autopilot paused for your click');
    fireEvent.click(screen.getByText('Close w1'));
    await frames();
    expect(progress()).toBe('2 / 2');
  });

  it('Guided: teacherMustClick overrides the anchor default both ways', async () => {
    setPolicy('destructive-only');
    await start(
      makeSet(
        [
          { anchor: 'widget.close', action: 'click', teacherMustClick: false },
          { anchor: 'dock.item:dice', action: 'click', teacherMustClick: true },
          { anchor: 'sidebar.boards', action: 'observe' },
        ],
        ['clock'],
        'guided'
      )
    );
    const close = recordEvents(screen.getByText('Close w1'));
    const dice = recordEvents(screen.getByText('Dice'));
    await run(4000);
    expect(close).toEqual(AUTO_TYPES);
    expect(progress()).toBe('2 / 3');
    await run(4000);
    expect(dice).toEqual([]);
    expect(status()).toHaveTextContent('Autopilot paused for your click');
  });

  it('Guided: a type step with no recorded text is left to the teacher', async () => {
    await start(
      makeSet(
        [
          { anchor: 'dock.item:dice', action: 'type', value: '' },
          { anchor: 'sidebar.boards', action: 'observe' },
        ],
        [],
        'guided'
      )
    );
    const dice = recordEvents(screen.getByText('Dice'));
    await run(4000);
    expect(dice).toEqual([]);
    expect(progress()).toBe('1 / 2');
    expect(status()).toHaveTextContent('Autopilot paused for your click');
    expect(
      screen.queryByRole('button', { name: 'Autopilot this step' })
    ).not.toBeInTheDocument();
  });

  it('Guided: switching Autopilot off hands the rest of the run to the teacher', async () => {
    await start(
      makeSet(
        [
          { anchor: 'dock.item:dice', action: 'click' },
          { anchor: 'sidebar.boards', action: 'click' },
        ],
        [],
        'guided'
      )
    );
    const dice = recordEvents(screen.getByText('Dice'));
    const boards = recordEvents(screen.getByText('Boards'));
    fireEvent.click(autopilotSwitch());
    await run(TRY_HINT_MS + 3000);
    expect(dice).toEqual([]);
    expect(status()).not.toBeInTheDocument();
    expect(autopilotSwitch()).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('button', { name: 'Show me' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('Dice'));
    await frames();
    expect(progress()).toBe('2 / 2');
    await run(8000);
    expect(boards).toEqual([]);
    expect(progress()).toBe('2 / 2');
  });

  it('Guided: switching Autopilot off holds the step, and on continues', async () => {
    await start(
      makeSet(
        [
          { anchor: 'dock.item:dice', action: 'click' },
          { anchor: 'sidebar.boards', action: 'observe' },
        ],
        [],
        'guided'
      )
    );
    const dice = recordEvents(screen.getByText('Dice'));
    await run(1800);
    expect(screen.getByTestId('gl-cursor')).toBeInTheDocument();
    fireEvent.click(autopilotSwitch());
    await run(6000);
    expect(dice).toEqual([]);
    expect(status()).not.toBeInTheDocument();
    fireEvent.click(autopilotSwitch());
    await run(4000);
    expect(dice).toEqual(AUTO_TYPES);
    expect(progress()).toBe('2 / 2');
  });

  it('Guided: switching off after the auto-click holds the step, and on moves on', async () => {
    await start(
      makeSet(
        [
          { anchor: 'dock.item:dice', action: 'click' },
          { anchor: 'sidebar.classes', action: 'click' },
        ],
        [],
        'guided'
      )
    );
    const dice = recordEvents(screen.getByText('Dice'));
    await run(4000);
    expect(dice).toEqual(AUTO_TYPES);
    fireEvent.click(autopilotSwitch());
    await run(ANCHOR_SEARCH_MS + 1000);
    expect(progress()).toBe('1 / 2');
    expect(status()).not.toBeInTheDocument();
    fireEvent.click(autopilotSwitch());
    await frames();
    expect(progress()).toBe('2 / 2');
  });

  it('Guided: switching off after the auto-click stops the pending advance', async () => {
    await start(
      makeSet(
        [
          { anchor: 'dock.item:dice', action: 'click' },
          { anchor: 'sidebar.classes', action: 'click' },
        ],
        [],
        'guided'
      )
    );
    const dice = recordEvents(screen.getByText('Dice'));
    await run(4000);
    expect(dice).toEqual(AUTO_TYPES);
    fireEvent.click(autopilotSwitch());
    await run(ANCHOR_SEARCH_MS + 1000);
    expect(progress()).toBe('1 / 2');
    expect(status()).not.toBeInTheDocument();
  });

  it('Structured: the Autopilot switch starts off and turning it on plays the step', async () => {
    await start(
      makeSet([
        { anchor: 'dock.item:dice', action: 'click' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    const dice = recordEvents(screen.getByText('Dice'));
    expect(autopilotSwitch()).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(autopilotSwitch());
    await run(4000);
    expect(dice).toEqual(AUTO_TYPES);
    expect(progress()).toBe('2 / 2');
  });

  it('Guided: Back switches Autopilot off', async () => {
    await start(
      makeSet(
        [
          { anchor: 'sidebar.boards', action: 'observe' },
          { anchor: 'sidebar.classes', action: 'observe' },
        ],
        [],
        'guided'
      )
    );
    fireEvent.click(barButton('Next'));
    await frames();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await frames();
    expect(progress()).toBe('1 / 2');
    expect(autopilotSwitch()).toHaveAttribute('aria-checked', 'false');
  });

  it('Guided: waits past a slow save for the next anchor instead of handing the step back', async () => {
    h.dockOpens = true;
    await start(
      makeSet(
        [
          { anchor: 'dock.item:dice', action: 'click' },
          { anchor: 'widget.close', action: 'click' },
        ],
        [],
        'guided'
      )
    );
    // The widget lands 5 s after the click, past the old 3 s wait.
    h.actions.addWidget.mockImplementationOnce((type: string) => {
      setTimeout(() => h.actions.addWidget(type), 5000);
    });
    for (let i = 0; i < 200 && progress() === '1 / 2'; i++) await run(100);
    expect(progress()).toBe('2 / 2');
    expect(status()).not.toHaveTextContent('Click here to continue');
  });

  it('Guided: falls back to the teacher when the click does not bring up the next anchor', async () => {
    await start(
      makeSet(
        [
          { anchor: 'dock.item:dice', action: 'click' },
          { anchor: 'sidebar.classes', action: 'click' },
        ],
        [],
        'guided'
      )
    );
    const dice = recordEvents(screen.getByText('Dice'));
    await run(4000);
    expect(dice).toEqual(AUTO_TYPES);
    expect(progress()).toBe('1 / 2');
    await run(ANCHOR_SEARCH_MS);
    expect(progress()).toBe('1 / 2');
    expect(status()).not.toHaveTextContent('Click here to continue');
    await run(AUTO_NEXT_WAIT_MS - ANCHOR_SEARCH_MS);
    expect(progress()).toBe('1 / 2');
    expect(status()).toHaveTextContent('Click here to continue');
    await run(8000);
    expect(dice).toEqual(AUTO_TYPES);
    fireEvent.click(screen.getByText('Dice'));
    await frames();
    expect(progress()).toBe('2 / 2');
  });
});

describe('LiveTourRunner plain steps and welcome', () => {
  const run = async (ms = 50) => {
    for (let t = 0; t < ms; t += 50) await frames(Math.min(50, ms - t));
  };
  const isPlain = () =>
    screen.getByTestId('tour-callout').hasAttribute('data-plain');

  // Intro, click, question, observe, wrap-up: anchored and plain steps mixed.
  const mixedSet = (
    mode: GuidedLearningSet['mode'] = 'structured',
    extra: Record<string, unknown> = {}
  ): GuidedLearningSet =>
    ({
      id: 'set-1',
      title: 'Boards tour',
      mode: 'tour',
      imageUrls: [],
      tourSetup: {
        widgets: [],
        useTeacherBoard: true,
        ...(mode === 'guided' ? { autopilot: true } : {}),
      },
      steps: [
        {
          id: 'intro',
          label: 'Welcome aboard',
          text: 'This tour shows boards.',
        },
        {
          id: 'a1',
          label: 'Open boards',
          tour: { anchor: 'sidebar.boards', action: 'click' },
        },
        {
          id: 'q',
          label: 'Check in',
          question: { type: 'text', text: 'Which board is yours?' },
        },
        {
          id: 'a2',
          label: 'Dice step',
          tour: { anchor: 'dock.item:dice', action: 'observe' },
        },
        { id: 'wrap', label: 'All done', text: 'That is the tour.' },
      ],
      ...extra,
    }) as unknown as GuidedLearningSet;

  it('shows plain steps as centred cards on the dimmed board, counting every step', async () => {
    await start(mixedSet());
    await tipIn();
    expect(progress()).toBe('1 / 5');
    expect(isPlain()).toBe(true);
    expect(screen.getByText('Welcome aboard')).toBeInTheDocument();
    expect(screen.getByText('This tour shows boards.')).toBeInTheDocument();
    expect(screen.getByTestId('tour-spotlight')).toBeInTheDocument();
    expect(screen.queryByTestId('tour-spotlight-ring')).not.toBeInTheDocument();
    expect(screen.queryByText(/Couldn't find/)).not.toBeInTheDocument();

    fireEvent.click(barButton('Next'));
    await tipIn();
    expect(progress()).toBe('2 / 5');
    expect(isPlain()).toBe(false);
    expect(screen.getByTestId('tour-spotlight-ring')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Boards'));
    await tipIn();
    expect(progress()).toBe('3 / 5');
    expect(isPlain()).toBe(true);
    expect(screen.getByText('Which board is yours?')).toBeInTheDocument();

    fireEvent.click(barButton('Next'));
    await tipIn();
    expect(progress()).toBe('4 / 5');
    fireEvent.click(barButton('Next'));
    await tipIn();
    expect(progress()).toBe('5 / 5');
    expect(isPlain()).toBe(true);
    fireEvent.click(barButton('Done'));
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
  });

  it('shows a plain step its text without a picture', async () => {
    await start(withThumbnails(mixedSet('structured'), 'https://x/0.png'));
    await tipIn();
    expect(isPlain()).toBe(true);
    expect(screen.getByText('This tour shows boards.')).toBeInTheDocument();
    expect(screen.queryByTestId('tour-mini-player')).not.toBeInTheDocument();
    expect(screen.queryByText(/Couldn't find/)).not.toBeInTheDocument();
  });

  it('shows a plain step its legacy slide, but not a question or media slide', async () => {
    const set = mixedSet('structured', { imageUrls: ['https://x/0.png'] });
    set.steps.forEach((s) => {
      s.imageIndex = 0;
      s.interactionType = s.id === 'q' ? 'question' : 'tooltip';
    });
    set.steps[4].interactionType = 'video';
    await start(set);
    await tipIn();
    expect(isPlain()).toBe(true);
    expect(screen.getByTestId('tour-mini-player')).toBeInTheDocument();
    expect(screen.getByText('This tour shows boards.')).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't find/)).not.toBeInTheDocument();

    fireEvent.click(barButton('Next'));
    await tipIn();
    expect(screen.queryByTestId('tour-mini-player')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Boards'));
    await tipIn();
    expect(screen.getByText('Which board is yours?')).toBeInTheDocument();
    expect(screen.queryByTestId('tour-mini-player')).not.toBeInTheDocument();
    fireEvent.click(barButton('Next'));
    await tipIn();
    fireEvent.click(barButton('Next'));
    await tipIn();
    expect(progress()).toBe('5 / 5');
    expect(screen.queryByTestId('tour-mini-player')).not.toBeInTheDocument();
  });

  it('skips a stale picture taken of a different control', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const set = makeSet([{ anchor: 'sidebar.classes', action: 'click' }]);
    await start(
      withSteps(set, [
        {
          tour: {
            anchor: 'sidebar.classes',
            action: 'click',
            thumbnail: { url: 'u', anchor: 'sidebar.boards', w: 1, h: 1 },
          },
        },
      ])
    );
    await frames(ANCHOR_SEARCH_MS + 100);
    await frames();
    expect(screen.queryByTestId('tour-mini-player')).not.toBeInTheDocument();
  });

  it('numbers anchored steps the way Tour Health and the Studio do', async () => {
    const set = mixedSet();
    const health = tourHealthOf(set);
    expect(health.map((x) => x.number)).toEqual([2, 4]);
    await start(set);
    fireEvent.click(barButton('Next'));
    await frames();
    expect(progress()).toBe(`${health[0].number} / ${set.steps.length}`);
    fireEvent.click(screen.getByText('Boards'));
    await frames();
    fireEvent.click(barButton('Next'));
    await frames();
    expect(progress()).toBe(`${health[1].number} / ${set.steps.length}`);
  });

  it('Guided: plain steps move on at reading pace and a click into one does not wait', async () => {
    await start(mixedSet('guided'));
    await tipIn();
    expect(progress()).toBe('1 / 5');
    expect(screen.getByTestId('tour-auto-status')).toHaveTextContent(
      'Playing each step for you'
    );
    await run(3500);
    expect(progress()).toBe('2 / 5');
    await run(4000);
    expect(progress()).toBe('3 / 5');
    expect(isPlain()).toBe(true);
  });

  it('starts from a chosen step counted among all steps', async () => {
    const set = mixedSet();
    h.loadTour.mockResolvedValue(set);
    render(
      <>
        <Fixture />
        <LiveTourRunner />
      </>
    );
    act(() => requestStartTour({ setId: set.id, fromStep: 3 }));
    await frames();
    expect(progress()).toBe('4 / 5');
    expect(screen.getByText('Dice step')).toBeInTheDocument();
  });

  it('opens with the welcome message before touching the board', async () => {
    await start(
      mixedSet('structured', {
        welcomeEnabled: true,
        welcomeMessage: 'Hi there.\nThis takes a minute.',
        tourSetup: { widgets: ['clock'], useTeacherBoard: true },
      })
    );
    const dialog = screen.getByRole('dialog', { name: 'Boards tour' });
    expect(dialog).toHaveTextContent('Hi there.');
    expect(screen.queryByTestId('tour-callout')).not.toBeInTheDocument();
    expect(h.actions.addWidget).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Start tour' }));
    await frames();
    expect(h.actions.addWidget).toHaveBeenCalledWith('clock');
    expect(progress()).toBe('1 / 5');
  });

  it('skips the welcome when starting from a later step', async () => {
    const set = mixedSet('structured', {
      welcomeEnabled: true,
      welcomeMessage: 'Hi there.',
    });
    h.loadTour.mockResolvedValue(set);
    render(
      <>
        <Fixture />
        <LiveTourRunner />
      </>
    );
    act(() => requestStartTour({ setId: set.id, fromStep: 1 }));
    await frames();
    expect(progress()).toBe('2 / 5');
  });

  it('closes from the welcome without adding anything', async () => {
    await start(
      mixedSet('structured', {
        welcomeEnabled: true,
        welcomeMessage: 'Hi there.',
        tourSetup: { widgets: ['clock'], useTeacherBoard: true },
      })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
    expect(h.actions.addWidget).not.toHaveBeenCalled();
  });

  it('goes from the welcome to the practice offer on a view-only board', async () => {
    h.board.readOnly = true;
    await start(
      mixedSet('structured', { welcomeEnabled: true, welcomeMessage: 'Hi.' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Start tour' }));
    await frames();
    expect(screen.getByText('This board is view-only')).toBeInTheDocument();
  });

  it('skips a blank welcome', async () => {
    await start(
      mixedSet('structured', { welcomeEnabled: true, welcomeMessage: '   ' })
    );
    expect(progress()).toBe('1 / 5');
  });

  it('toasts when the set is not a live tour', async () => {
    await start(mixedSet('structured', { mode: 'structured' }));
    expect(h.actions.addToast).toHaveBeenCalledWith(
      "This tour isn't available right now.",
      'error'
    );
  });
});

describe('LiveTourRunner stacking, feedback, reload and access', () => {
  const Dock: React.FC = () => (
    <div data-role="dock" data-testid="dock">
      <button {...tourAttr('dock.open-tools')}>Tools</button>
    </div>
  );
  const mount = () =>
    render(
      <>
        <Dock />
        <Fixture />
        <LiveTourRunner />
      </>
    );
  const launch = async (set: GuidedLearningSet, draft = false) => {
    (draft ? h.loadDraft : h.loadTour).mockResolvedValue(set);
    const view = mount();
    act(() => requestStartTour({ setId: set.id, draft }));
    await frames();
    return view;
  };
  const hitLayer = () => screen.getByTestId('tour-spotlight-hit');
  const saved = () => {
    const raw = sessionStorage.getItem(SAVED_TOUR_KEY);
    return raw ? (JSON.parse(raw) as unknown) : null;
  };
  const stubAnimate = () => {
    const animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation);
    HTMLElement.prototype.animate = animate;
    return animate;
  };

  afterEach(() => {
    delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
  });

  it('dims above the dock and keeps its own layers in order', () => {
    expect(Z_INDEX.tour).toBeGreaterThan(Z_INDEX.dock);
    expect(Z_INDEX.tour).toBeGreaterThan(Z_INDEX.annotationChromeLift);
    expect(Z_INDEX.tour).toBeGreaterThan(Z_INDEX.popover);
    expect(Z_INDEX.tourLift).toBeGreaterThan(Z_INDEX.tour);
    expect(Z_INDEX.tourCallout).toBeGreaterThan(Z_INDEX.tourLift);
    expect(Z_INDEX.tourCursor).toBeGreaterThan(Z_INDEX.tourCallout);
    expect(Z_INDEX.toast).toBeGreaterThan(Z_INDEX.tourCursor);
  });

  it('lifts the dock above the dim only while a step targets it', async () => {
    await launch(
      makeSet([
        { anchor: 'dock.open-tools', action: 'observe' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    const dock = screen.getByTestId('dock');
    expect(dock.style.zIndex).toBe(String(Z_INDEX.tourLift));
    expect(screen.getByTestId('tour-spotlight').style.zIndex).toBe(
      String(Z_INDEX.tour)
    );
    expect(screen.getByTestId('tour-callout').style.zIndex).toBe(
      String(Z_INDEX.tourCallout)
    );
    // The ring draws above the lifted dock.
    const ring = screen.getByTestId('tour-spotlight-ring').closest('svg');
    expect(ring?.style.zIndex).toBe(String(Z_INDEX.tourCallout));

    fireEvent.click(barButton('Next'));
    await frames();
    expect(progress()).toBe('2 / 2');
    expect(dock.style.zIndex).toBe('');
  });

  it('drops the dock back when the tour ends', async () => {
    await launch(makeSet([{ anchor: 'dock.open-tools', action: 'observe' }]));
    const dock = screen.getByTestId('dock');
    expect(dock.style.zIndex).toBe(String(Z_INDEX.tourLift));
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    expect(dock.style.zIndex).toBe('');
  });

  it('keeps an app dialog under the callout and above the dim, then restores it', async () => {
    await launch(makeSet([{ anchor: 'dock.open-tools', action: 'observe' }]));
    const prompt = document.createElement('div');
    prompt.className = 'fixed inset-0';
    prompt.style.zIndex = String(Z_INDEX.dialog);
    prompt.appendChild(document.createElement('div'));
    act(() => {
      document.body.appendChild(prompt);
    });
    await frames();
    expect(prompt.style.zIndex).toBe(String(Z_INDEX.tourLift));
    expect(Number(prompt.style.zIndex)).toBeGreaterThan(Z_INDEX.tour);
    expect(Number(prompt.style.zIndex)).toBeLessThan(Z_INDEX.tourCallout);
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    expect(prompt.style.zIndex).toBe(String(Z_INDEX.dialog));
    prompt.remove();
  });

  it('leaves a dialog the tour itself opened above its own layers', async () => {
    await launch(makeSet([{ anchor: 'dock.open-tools', action: 'observe' }]));
    const confirm = document.createElement('div');
    confirm.style.zIndex = String(Z_INDEX.dialog);
    const panel = document.createElement('div');
    panel.setAttribute('data-tour-keep-layer', '');
    confirm.appendChild(panel);
    act(() => {
      document.body.appendChild(confirm);
    });
    await frames(300);
    expect(confirm.style.zIndex).toBe(String(Z_INDEX.dialog));
    confirm.remove();
  });

  it('shakes the callout and hints early on a click outside the cutout', async () => {
    const animate = stubAnimate();
    await launch(makeSet([{ anchor: 'sidebar.boards', action: 'click' }]));
    await frames();
    expect(screen.queryByTestId('gl-cursor')).not.toBeInTheDocument();
    fireEvent.click(hitLayer());
    await frames();
    const callout = screen.getByTestId('tour-callout');
    const shakes = animate.mock.calls.filter(
      (_, i) => animate.mock.contexts[i] === callout
    );
    expect(shakes).toHaveLength(1);
    const keyframes = (shakes[0] as unknown[])[0] as Keyframe[];
    expect(keyframes.some((k) => String(k.transform).includes('-8px'))).toBe(
      true
    );
    expect(screen.getByTestId('gl-cursor')).toBeInTheDocument();
  });

  it('flashes instead of shaking under reduced motion', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
    const animate = stubAnimate();
    await launch(makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]));
    fireEvent.click(hitLayer());
    const keyframes = (animate.mock.calls[0] as unknown[])[0] as Keyframe[];
    expect(keyframes.every((k) => k.transform === undefined)).toBe(true);
    expect(keyframes.some((k) => k.boxShadow)).toBe(true);
  });

  it('does not shake on a click through the cutout', async () => {
    const animate = stubAnimate();
    await launch(
      makeSet([
        { anchor: 'sidebar.boards', action: 'click' },
        { anchor: 'dock.open-tools', action: 'observe' },
      ])
    );
    fireEvent.click(screen.getByText('Boards'));
    await frames();
    expect(progress()).toBe('2 / 2');
    expect(animate).not.toHaveBeenCalled();
  });

  it('saves the run and offers to resume it after a reload', async () => {
    const set = makeSet(
      [
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'widget.settings-opener', action: 'observe' },
      ],
      ['dice']
    );
    const first = await launch(set);
    expect(saved()).toEqual({
      setId: 'set-1',
      index: 0,
      stepId: 's0',
      addedIds: ['w1'],
    });
    fireEvent.click(barButton('Next'));
    await frames();
    expect(saved()).toEqual({
      setId: 'set-1',
      index: 1,
      stepId: 's1',
      addedIds: ['w1'],
    });

    first.unmount();
    mount();
    expect(screen.getByText('Pick up your tour?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resume tour' }));
    await frames();
    expect(progress()).toBe('2 / 2');
    expect(h.actions.addWidget).toHaveBeenCalledTimes(1);

    // The resumed run still knows which widget it added.
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    fireEvent.click(screen.getByRole('button', { name: 'Put my board back' }));
    expect(h.actions.removeWidgets).toHaveBeenCalledWith(['w1']);
    expect(saved()).toBeNull();
  });

  it('resumes at the saved step id when a show condition flipped meanwhile', async () => {
    const set = makeSet([
      { anchor: 'sidebar.boards', action: 'observe' },
      {
        anchor: 'sidebar.boards',
        action: 'observe',
        showWhen: ['org-has-buildings'],
      },
      { anchor: 'sidebar.boards', action: 'observe' },
    ]);
    const first = await launch(set);
    fireEvent.click(barButton('Next'));
    await frames();
    fireEvent.click(barButton('Next'));
    await frames();
    expect(saved()).toMatchObject({ index: 2, stepId: 's2' });

    first.unmount();
    conds.facts.set('org-has-buildings', false);
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Resume tour' }));
    await frames();
    expect(progress()).toBe('2 / 2');
  });

  it('resumes a Studio draft run from the draft', async () => {
    h.loadDraft.mockReset();
    const set = makeSet([
      { anchor: 'sidebar.boards', action: 'observe' },
      { anchor: 'dock.open-tools', action: 'observe' },
    ]);
    const first = await launch(set, true);
    expect(saved()).toEqual({
      setId: 'set-1',
      index: 0,
      stepId: 's0',
      addedIds: [],
      draft: true,
    });
    first.unmount();
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Resume tour' }));
    await frames();
    expect(h.loadDraft).toHaveBeenCalledTimes(2);
    expect(h.loadTour).not.toHaveBeenCalled();
    expect(progress()).toBe('1 / 2');
  });

  it('stops offering the resume when the resumed tour fails to load', async () => {
    const first = await launch(
      makeSet([{ anchor: 'sidebar.boards', action: 'observe' }])
    );
    first.unmount();
    h.loadTour.mockResolvedValue(null);
    const second = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Resume tour' }));
    await frames();
    expect(saved()).toBeNull();
    second.unmount();
    mount();
    expect(screen.queryByText('Pick up your tour?')).not.toBeInTheDocument();
  });

  it('stops offering the resume when the practice board is declined', async () => {
    const first = await launch(
      makeSet([{ anchor: 'sidebar.boards', action: 'observe' }])
    );
    first.unmount();
    h.board.readOnly = true;
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Resume tour' }));
    await frames();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
    expect(saved()).toBeNull();
  });

  it('removes the added widgets instead of resuming', async () => {
    const first = await launch(
      makeSet([{ anchor: 'sidebar.boards', action: 'observe' }], ['dice'])
    );
    first.unmount();
    mount();
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove added widgets' })
    );
    expect(h.actions.removeWidgets).toHaveBeenCalledWith(['w1']);
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
    expect(saved()).toBeNull();
  });

  it('offers End tour when the run added nothing, and clears it', async () => {
    const first = await launch(
      makeSet([{ anchor: 'sidebar.boards', action: 'observe' }])
    );
    first.unmount();
    mount();
    expect(
      screen.queryByRole('button', { name: 'Remove added widgets' })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'End tour' }));
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
    expect(saved()).toBeNull();
  });

  it('clears the saved run when the tour finishes', async () => {
    await launch(makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]));
    expect(saved()).not.toBeNull();
    fireEvent.click(barButton('Done'));
    expect(saved()).toBeNull();
  });

  it('runs without storage', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await launch(makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]));
    expect(progress()).toBe('1 / 1');
    fireEvent.click(barButton('Done'));
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
  });

  it('ignores a corrupt saved run', () => {
    sessionStorage.setItem(SAVED_TOUR_KEY, '{"setId":7}');
    mount();
    expect(screen.queryByTestId('live-tour')).not.toBeInTheDocument();
  });

  it('announces each step politely', async () => {
    await launch(
      withSteps(
        makeSet([
          { anchor: 'sidebar.boards', action: 'observe' },
          { anchor: 'dock.open-tools', action: 'click' },
        ]),
        [{ text: 'Your **boards** live here.' }, {}]
      )
    );
    const announcer = screen.getByTestId('tour-announcer');
    expect(announcer).toHaveAttribute('aria-live', 'polite');
    expect(announcer.textContent).toBe(
      'Step 1 of 2. Step 1. Your boards live here.'
    );
    fireEvent.click(barButton('Next'));
    await frames();
    expect(screen.getByTestId('tour-announcer').textContent).toBe(
      'Step 2 of 2. Step 2'
    );
  });

  it('focuses the step heading on every step, click steps included', async () => {
    await launch(
      makeSet([
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'dock.open-tools', action: 'click' },
      ])
    );
    await tipIn();
    expect(document.activeElement).toBe(screen.getByTestId('tour-step-title'));
    const next = barButton('Next');
    fireEvent.click(next);
    next.blur();
    await tipIn();
    expect(progress()).toBe('2 / 2');
    expect(document.activeElement).toBe(screen.getByTestId('tour-step-title'));
    expect(document.activeElement).toHaveTextContent('Step 2');
  });
});

describe('LiveTourRunner run stats', () => {
  beforeEach(() => {
    h.user = { uid: 'teacher-1' };
  });

  const published = (steps: Binding[]) => ({
    ...makeSet(steps),
    updatedAt: 42,
  });

  it('logs a published run from the snapshot version and marks it done at the end', async () => {
    await start(
      published([
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'dock.item:dice', action: 'observe' },
      ])
    );
    expect(h.startRunLog).toHaveBeenCalledWith('set-1', 'teacher-1', {
      v: 42,
      furthest: 0,
    });
    fireEvent.click(barButton('Next'));
    expect(h.runLog.update).toHaveBeenCalledWith({ furthest: 1 });
    fireEvent.click(barButton('Done'));
    expect(h.runLog.end).toHaveBeenCalledWith({ done: true });
    expect(h.runLog.miss).not.toHaveBeenCalled();
    expect(recordFinished).toHaveBeenCalledWith('teacher-1', 'set-1');
  });

  it('does not check a tour off when the teacher leaves it', async () => {
    await start(published([{ anchor: 'sidebar.boards', action: 'observe' }]));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(recordFinished).not.toHaveBeenCalled();
  });

  it('records a missed anchor and the step the teacher left from', async () => {
    await start(
      published([
        { anchor: 'sidebar.classes', action: 'click' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    await frames(ANCHOR_SEARCH_MS + 100);
    fireEvent.click(barButton('Next'));
    expect(h.runLog.miss).toHaveBeenCalledWith('s0');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(h.runLog.end).toHaveBeenCalledWith({ done: false, exit: 1 });
    expect(h.runLog.miss).toHaveBeenCalledTimes(1);
  });

  it('does not count a late anchor as a miss', async () => {
    await start(published([{ anchor: 'sidebar.classes', action: 'observe' }]));
    await frames(ANCHOR_SEARCH_MS + 100);
    const late = document.createElement('button');
    late.setAttribute('data-tour', 'sidebar.classes');
    document.body.appendChild(late);
    await frames(500);
    fireEvent.click(barButton('Done'));
    expect(h.runLog.miss).not.toHaveBeenCalled();
    late.remove();
  });

  it('logs nothing without a signed-in user', async () => {
    h.user = null;
    await start(published([{ anchor: 'sidebar.boards', action: 'observe' }]));
    expect(progress()).toBe('1 / 1');
    expect(h.startRunLog).not.toHaveBeenCalled();
  });

  it('logs nothing for a Studio draft run', async () => {
    h.loadDraft.mockResolvedValue(
      published([{ anchor: 'sidebar.boards', action: 'observe' }])
    );
    render(
      <>
        <Fixture />
        <LiveTourRunner />
      </>
    );
    act(() => {
      requestStartTour({ setId: 'set-1', draft: true });
    });
    await frames();
    expect(progress()).toBe('1 / 1');
    expect(h.startRunLog).not.toHaveBeenCalled();
  });

  it('flushes pending stats when the page hides', async () => {
    await start(published([{ anchor: 'sidebar.boards', action: 'observe' }]));
    window.dispatchEvent(new Event('pagehide'));
    expect(h.runLog.flush).toHaveBeenCalled();
  });
});

describe('LiveTourRunner recorded layouts', () => {
  const place = (xProp: number) => ({
    xProp,
    yProp: 0.1,
    wProp: 0.2,
    hProp: 0.3,
  });
  const layoutSet = (
    steps: (Binding & Record<string, unknown>)[],
    layouts: object[],
    setupWidgets: WidgetType[] = []
  ): GuidedLearningSet =>
    ({
      ...makeSet(steps, setupWidgets),
      tourSetup: { widgets: setupWidgets, layouts, useTeacherBoard: true },
    }) as unknown as GuidedLearningSet;
  const clockAt = (slot: number, xProp: number) => ({
    slot,
    type: 'clock',
    ...place(xProp),
  });
  const overrideOf = (id: string) => getTourLayoutOverrides().get(id);

  afterEach(() => clearTourLayoutOverrides());

  it('adds a missing slot as an unsaved tour widget at its layout', async () => {
    await start(
      layoutSet(
        [{ anchor: 'sidebar.boards', action: 'observe' }],
        [clockAt(0, 0.4)],
        ['clock']
      )
    );
    expect(h.actions.addWidget).not.toHaveBeenCalled();
    expect(h.actions.addTourWidget).toHaveBeenCalledWith('clock', place(0.4));
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    fireEvent.click(screen.getByRole('button', { name: 'Put my board back' }));
    expect(h.actions.discardTourWidgets).toHaveBeenCalledWith(['t1']);
    expect(h.actions.removeWidgets).not.toHaveBeenCalled();
    expect(h.board.widgets).toEqual([]);
  });

  it('Keep saves the tour widgets', async () => {
    await start(
      layoutSet(
        [{ anchor: 'sidebar.boards', action: 'observe' }],
        [clockAt(0, 0.4)],
        ['clock']
      )
    );
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep them' }));
    expect(h.actions.commitTourWidgets).toHaveBeenCalledWith(['t1']);
    expect(h.actions.discardTourWidgets).not.toHaveBeenCalled();
    expect(h.board.widgets).toEqual([{ id: 't1', type: 'clock' }]);
  });

  it('discards the tour widgets when the runner unmounts mid-tour', async () => {
    h.loadTour.mockResolvedValue(
      layoutSet(
        [{ anchor: 'sidebar.boards', action: 'observe' }],
        [clockAt(0, 0.4)],
        ['clock']
      )
    );
    const view = render(
      <>
        <Fixture />
        <LiveTourRunner />
      </>
    );
    act(() => requestStartTour({ setId: 'set-1' }));
    await frames();
    expect(h.board.widgets.map((w) => w.id)).toEqual(['t1']);
    view.unmount();
    expect(h.actions.discardTourWidgets).toHaveBeenCalledWith(['t1']);
    expect(h.board.widgets).toEqual([]);
    expect(sessionStorage.getItem(SAVED_TOUR_KEY)).toContain('"addedIds":[]');
  });

  it("moves the teacher's widget for the tour without writing it, then puts it back", async () => {
    h.board.widgets = [{ id: 'mine', type: 'clock', z: 1 }];
    await start(
      layoutSet(
        [{ anchor: 'sidebar.boards', action: 'observe' }],
        [clockAt(0, 0.4)],
        ['clock']
      )
    );
    expect(h.actions.addTourWidget).not.toHaveBeenCalled();
    expect(overrideOf('mine')).toEqual(place(0.4));
    expect(h.board.widgets).toEqual([{ id: 'mine', type: 'clock', z: 1 }]);
    fireEvent.click(barButton('Done'));
    await frames();
    expect(screen.queryByText(/^Keep the .*from this tour\?$/)).toBeNull();
    expect(getTourLayoutOverrides().size).toBe(0);
  });

  it('binds each slot to its own widget when the board has two of a type', async () => {
    h.board.widgets = [
      { id: 'front', type: 'clock', z: 5 },
      { id: 'back', type: 'clock', z: 1 },
    ];
    await start(
      layoutSet(
        [{ anchor: 'widget.settings-opener:clock', action: 'click', slot: 1 }],
        [clockAt(0, 0.1), clockAt(1, 0.6)],
        ['clock']
      )
    );
    expect(overrideOf('back')?.xProp).toBe(0.1);
    expect(overrideOf('front')?.xProp).toBe(0.6);
    fireEvent.click(screen.getByText('Settings back'));
    await frames();
    expect(screen.getByTestId('tour-callout')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Settings front'));
    await frames();
    expect(screen.queryByTestId('tour-callout')).toBeNull();
  });

  it('applies keyframes when their step starts, and undoes them going back', async () => {
    h.board.widgets = [{ id: 'mine', type: 'clock', z: 1 }];
    await start(
      layoutSet(
        [
          { anchor: 'sidebar.boards', action: 'observe' },
          {
            anchor: 'sidebar.boards',
            action: 'observe',
            layoutKeyframes: [{ slot: 0, ...place(0.8) }],
          },
        ],
        [clockAt(0, 0.4)],
        ['clock']
      )
    );
    expect(overrideOf('mine')?.xProp).toBe(0.4);
    fireEvent.click(barButton('Next'));
    await frames();
    expect(overrideOf('mine')?.xProp).toBe(0.8);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await frames();
    expect(overrideOf('mine')?.xProp).toBe(0.4);
  });

  it('moves a widget the step opens to its recorded layout', async () => {
    await start(
      layoutSet(
        [
          {
            anchor: 'dock.item:dice',
            action: 'click',
            spawns: { slot: 1, type: 'dice', ...place(0.7) },
          },
          { anchor: 'sidebar.boards', action: 'observe' },
        ],
        [clockAt(0, 0.4)]
      )
    );
    act(() => h.actions.addWidget('dice'));
    await frames();
    expect(overrideOf('w1')).toEqual(place(0.7));
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    await frames();
    expect(getTourLayoutOverrides().size).toBe(0);
    expect(h.board.widgets.map((w) => w.id)).toEqual(['w1']);
  });
});

describe('LiveTourRunner robustness', () => {
  const layoutSet = (
    steps: Binding[],
    layouts: object[],
    setupWidgets: WidgetType[] = []
  ): GuidedLearningSet =>
    ({
      ...makeSet(steps, setupWidgets),
      tourSetup: { widgets: setupWidgets, layouts, useTeacherBoard: true },
    }) as unknown as GuidedLearningSet;
  const clockAt = (slot: number) => ({
    slot,
    type: 'clock',
    xProp: 0.4,
    yProp: 0.1,
    wProp: 0.2,
    hProp: 0.3,
  });
  const emit = () =>
    act(() => {
      h.board.version++;
      h.board.listeners.forEach((l) => l());
    });
  const reduceMotion = () =>
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );

  // A board whose toolbar shows only while selected and whose minimized widgets are faded out.
  const LiveWidget: React.FC<{ w: (typeof h.board.widgets)[number] }> = ({
    w,
  }) => {
    const patch = useTourWidgetPatch(w.id);
    const hidden = w.minimized && !patch?.restored;
    return (
      <div
        {...tourAttr('widget.window', w.id, w.type)}
        style={{ opacity: hidden ? 0 : 1 }}
      >
        {h.board.selectedWidgetId === w.id && (
          <button {...tourAttr('widget.close', w.id, w.type)}>
            Close {w.id}
          </button>
        )}
      </div>
    );
  };
  const LiveBoard: React.FC = () => {
    useSyncExternalStore(
      (l) => {
        h.board.listeners.add(l);
        return () => h.board.listeners.delete(l);
      },
      () => h.board.version
    );
    return (
      <>
        {h.board.widgets.map((w) => (
          <LiveWidget key={w.id} w={w} />
        ))}
      </>
    );
  };
  const LiveDock: React.FC = () => {
    const [open, setOpen] = React.useState(false);
    React.useEffect(() => {
      const on = (e: Event) =>
        setOpen((e as CustomEvent<TourDockRequest>).detail.expanded);
      window.addEventListener(TOUR_DOCK_EVENT, on);
      return () => window.removeEventListener(TOUR_DOCK_EVENT, on);
    }, []);
    return (
      <div data-role="dock" data-dock-expanded={open ? 'true' : 'false'}>
        <div style={{ opacity: open ? 1 : 0 }}>
          <button {...tourTypeAttr('dock.item', 'dice')}>Dice</button>
        </div>
      </div>
    );
  };
  const startOn = async (
    set: GuidedLearningSet,
    board: React.ReactNode,
    beforeStart?: () => void
  ) => {
    h.loadTour.mockResolvedValue(set);
    render(
      <>
        {board}
        <LiveTourRunner />
      </>
    );
    beforeStart?.();
    act(() => requestStartTour({ setId: set.id }));
    await frames();
  };
  const found = () => screen.queryByTestId('tour-spotlight-ring') !== null;
  const dockState = () =>
    document
      .querySelector('[data-role="dock"]')
      ?.getAttribute('data-dock-expanded');

  afterEach(() => {
    clearTourLayoutOverrides();
    clearTourWidgetPatches();
  });

  it('opens a collapsed dock for a dock step and closes it again at the end', async () => {
    await startOn(
      makeSet([{ anchor: 'dock.item:dice', action: 'observe' }]),
      <LiveDock />
    );
    await frames(500);
    expect(dockState()).toBe('true');
    expect(found()).toBe(true);
    fireEvent.click(barButton('Done'));
    await frames();
    expect(dockState()).toBe('false');
  });

  it('selects the widget for a toolbar step and clears the selection at the end', async () => {
    h.board.widgets = [{ id: 'mine', type: 'clock' }];
    await startOn(
      makeSet([{ anchor: 'widget.close:clock', action: 'observe' }]),
      <LiveBoard />
    );
    await frames(500);
    expect(h.actions.setSelectedWidgetId).toHaveBeenCalledWith('mine');
    expect(found()).toBe(true);
    fireEvent.click(barButton('Done'));
    await frames();
    expect(h.actions.setSelectedWidgetId).toHaveBeenLastCalledWith(null);
  });

  it('leaves a selection the teacher changed alone', async () => {
    h.board.widgets = [
      { id: 'mine', type: 'clock' },
      { id: 'other', type: 'dice' },
    ];
    await startOn(
      makeSet([{ anchor: 'widget.close:clock', action: 'observe' }]),
      <LiveBoard />
    );
    await frames(500);
    act(() => h.actions.setSelectedWidgetId('other'));
    await frames();
    h.actions.setSelectedWidgetId.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    await frames();
    expect(h.actions.setSelectedWidgetId).not.toHaveBeenCalledWith(null);
  });

  it('shows a minimized widget for the step without saving it, and minimizes it again at the end', async () => {
    h.board.widgets = [{ id: 'mine', type: 'clock', minimized: true }];
    await startOn(
      makeSet([{ anchor: 'widget.window:clock', action: 'observe' }]),
      <LiveBoard />
    );
    await frames(500);
    expect(getTourWidgetPatches().get('mine')?.restored).toBe(true);
    expect(found()).toBe(true);
    expect(h.board.widgets[0].minimized).toBe(true);
    fireEvent.click(barButton('Done'));
    await frames();
    expect(getTourWidgetPatches().size).toBe(0);
  });

  // A settings drawer with two tabs: the toggle on Settings, the font row on Style.
  const LiveDrawer: React.FC<{ w: (typeof h.board.widgets)[number] }> = ({
    w,
  }) => {
    const [tab, setTab] = React.useState<'settings' | 'style'>('settings');
    return (
      <div {...tourAttr('settings.root', w.id, w.type)}>
        {(['settings', 'style'] as const).map((id) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            {...tourAttr(`settings.tab-${id}`, w.id, w.type)}
          >
            {id}
          </button>
        ))}
        <div data-testid="drawer-body" style={{ overflowY: 'auto' }}>
          {tab === 'settings' ? (
            <>
              <button
                role="switch"
                {...tourFieldAttr('settings.toggle', w.type, 'showSeconds')}
              >
                Seconds
              </button>
              <input aria-label="Find" {...tourAttr('library.search')} />
            </>
          ) : (
            <div {...tourFieldAttr('settings.field', w.type, 'fontFamily')}>
              Font
            </div>
          )}
        </div>
      </div>
    );
  };
  const DrawerBoard: React.FC = () => {
    useSyncExternalStore(
      (l) => {
        h.board.listeners.add(l);
        return () => h.board.listeners.delete(l);
      },
      () => h.board.version
    );
    return (
      <>
        {h.board.widgets.map((w) => (
          <div key={w.id} {...tourAttr('widget.window', w.id, w.type)}>
            {w.flipped && <LiveDrawer w={w} />}
          </div>
        ))}
      </>
    );
  };
  const flips = () =>
    h.actions.updateWidget.mock.calls
      .filter(([, changes]) => 'flipped' in changes)
      .map(([id, changes]) => `${id}:${String(changes.flipped)}`);

  it('opens the settings drawer on the tab that holds the field, and closes it at the end', async () => {
    h.board.widgets = [{ id: 'mine', type: 'clock' }];
    await startOn(
      makeSet([
        { anchor: 'settings.field:clock#fontFamily', action: 'observe' },
      ]),
      <DrawerBoard />
    );
    await frames(800);
    expect(h.actions.setSelectedWidgetId).toHaveBeenCalledWith('mine');
    expect(flips()).toEqual(['mine:true']);
    expect(screen.getByRole('tab', { name: 'style' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(found()).toBe(true);
    fireEvent.click(barButton('Done'));
    await frames();
    expect(flips()).toEqual(['mine:true', 'mine:false']);
  });

  it('keeps the drawer open across its steps, closes it on leaving, and reopens it going back', async () => {
    h.board.widgets = [{ id: 'mine', type: 'clock' }];
    await startOn(
      makeSet([
        { anchor: 'settings.toggle:clock#showSeconds', action: 'observe' },
        { anchor: 'settings.field:clock#fontFamily', action: 'observe' },
        { anchor: 'widget.window:clock', action: 'observe' },
      ]),
      <DrawerBoard />
    );
    await frames(800);
    expect(found()).toBe(true);
    fireEvent.click(barButton('Next'));
    await frames(800);
    expect(found()).toBe(true);
    expect(flips()).toEqual(['mine:true']);
    fireEvent.click(barButton('Next'));
    await frames(800);
    expect(flips()).toEqual(['mine:true', 'mine:false']);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await frames(800);
    expect(flips()).toEqual(['mine:true', 'mine:false', 'mine:true']);
    expect(found()).toBe(true);
  });

  it('keeps the drawer open for a step whose anchor sits in it without requiring it', async () => {
    h.board.widgets = [{ id: 'mine', type: 'clock' }];
    await startOn(
      makeSet([
        { anchor: 'settings.toggle:clock#showSeconds', action: 'observe' },
        { anchor: 'library.search', action: 'observe' },
        { anchor: 'widget.window:clock', action: 'observe' },
      ]),
      <DrawerBoard />
    );
    await frames(800);
    fireEvent.click(barButton('Next'));
    await frames(800);
    expect(flips()).toEqual(['mine:true']);
    expect(found()).toBe(true);
    fireEvent.click(barButton('Next'));
    await frames(800);
    expect(flips()).toEqual(['mine:true', 'mine:false']);
  });

  it('centres a drawer row once the drawer settles, then pulses it once', async () => {
    h.board.widgets = [{ id: 'mine', type: 'clock', flipped: true }];
    // The clean start closes the teacher's drawer and the step reopens it, so spy on every element.
    const scrollTo = vi.fn();
    const proto = Element.prototype as { scrollTo?: unknown };
    const had = proto.scrollTo;
    proto.scrollTo = scrollTo;
    try {
      await startOn(
        makeSet([
          { anchor: 'settings.toggle:clock#showSeconds', action: 'observe' },
        ]),
        <DrawerBoard />
      );
      await frames(800);
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(scrollTo.mock.instances[0]).toBe(
        screen.getByTestId('drawer-body')
      );
      expect(scrollTo.mock.calls[0][0]).toMatchObject({ behavior: 'smooth' });
    } finally {
      proto.scrollTo = had;
    }
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(screen.getByTestId('tour-spotlight-pulse')).toBeInTheDocument();
    // The teacher's own open drawer is open again after the tour.
    fireEvent.click(barButton('Done'));
    await frames();
    expect(h.board.widgets[0].flipped).toBe(true);
  });

  it('scrolls an off-screen anchor into view before spotlighting it', async () => {
    let x = 5000;
    const scrolled = vi.fn(() => {
      x = 10;
      window.dispatchEvent(new Event('scroll'));
    });
    await startOn(
      makeSet([{ anchor: 'library.item:dice', action: 'observe' }]),
      <button {...tourTypeAttr('library.item', 'dice')}>Dice tile</button>,
      () => {
        const tile = screen.getByText('Dice tile');
        Object.defineProperty(tile, 'getBoundingClientRect', {
          value: () => new DOMRect(x, 10, 40, 40),
        });
        tile.scrollIntoView = scrolled;
      }
    );
    await frames(800);
    expect(scrolled).toHaveBeenCalledWith({
      block: 'nearest',
      inline: 'nearest',
    });
    expect(found()).toBe(true);
  });

  it('raises the step widget above the others for now', async () => {
    h.board.widgets = [
      { id: 'top', type: 'clock', z: 5 },
      { id: 'mine', type: 'dice', z: 1 },
    ];
    await start(
      makeSet([{ anchor: 'widget.settings-opener:dice', action: 'observe' }])
    );
    await frames();
    expect(getTourWidgetPatches().get('mine')?.z).toBe(6);
    expect(h.board.widgets.find((w) => w.id === 'mine')?.z).toBe(1);
  });

  it('ends the tour on a board switch, discarding only its own widgets and asking nothing', async () => {
    await start(
      layoutSet(
        [{ anchor: 'sidebar.boards', action: 'observe' }],
        [clockAt(0)],
        ['clock']
      )
    );
    expect(h.board.widgets.map((w) => w.id)).toEqual(['t1']);
    h.board.id = 'board-2';
    h.board.widgets = [
      { id: 'teacher', type: 'clock' },
      { id: 't1', type: 'clock', transient: true },
    ];
    emit();
    await frames();
    expect(screen.queryByTestId('tour-callout')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/^Keep the .*from this tour\?$/)
    ).not.toBeInTheDocument();
    expect(h.actions.discardTourWidgets).toHaveBeenCalledWith(['t1']);
    expect(h.actions.removeWidgets).not.toHaveBeenCalled();
    expect(h.board.widgets.map((w) => w.id)).toEqual(['teacher']);
  });

  it('follows a board-navigation step to the new board instead of ending', async () => {
    await startOn(
      makeSet([
        { anchor: 'board-nav.next', action: 'click' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ]),
      <button
        {...tourAttr('board-nav.next')}
        onClick={() => {
          h.board.id = 'board-2';
          h.board.widgets = [];
          emit();
        }}
      >
        Next board
      </button>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Next board' }));
    await tipIn();
    expect(screen.getByTestId('tour-callout')).toBeInTheDocument();
    expect(h.actions.discardTourWidgets).not.toHaveBeenCalled();
  });

  it('stops re-opening the dock once a dock step is reported missing', async () => {
    await startOn(
      makeSet([{ anchor: 'dock.item:timer', action: 'observe' }]),
      <LiveDock />
    );
    await frames(ANCHOR_SEARCH_MS + 500);
    act(() => {
      window.dispatchEvent(
        new CustomEvent<TourDockRequest>(TOUR_DOCK_EVENT, {
          detail: { expanded: false },
        })
      );
    });
    await frames(2000);
    expect(dockState()).toBe('false');
  });

  it('Esc on the keep-or-remove prompt keeps the widgets', async () => {
    await start(
      layoutSet(
        [{ anchor: 'sidebar.boards', action: 'observe' }],
        [clockAt(0)],
        ['clock']
      )
    );
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    await frames();
    const keep = screen.getByRole('button', { name: 'Keep them' });
    expect(document.activeElement).toBe(keep);
    fireEvent.keyDown(keep, { key: 'Escape' });
    await frames();
    expect(h.actions.commitTourWidgets).toHaveBeenCalledWith(['t1']);
    expect(h.actions.discardTourWidgets).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('traps Tab inside the prompt', async () => {
    await start(
      layoutSet(
        [{ anchor: 'sidebar.boards', action: 'observe' }],
        [clockAt(0)],
        ['clock']
      )
    );
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    await frames();
    const remove = screen.getByRole('button', { name: 'Put my board back' });
    const keep = screen.getByRole('button', { name: 'Keep them' });
    fireEvent.keyDown(keep, { key: 'Tab' });
    expect(document.activeElement).toBe(remove);
    fireEvent.keyDown(remove, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(keep);
  });

  it('Esc on the practice-board offer cancels without making a board', async () => {
    h.board.readOnly = true;
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]));
    const practice = screen.getByRole('button', {
      name: 'Start on a practice board',
    });
    expect(document.activeElement).toBe(practice);
    fireEvent.keyDown(practice, { key: 'Escape' });
    await frames();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(h.actions.createNewDashboard).not.toHaveBeenCalled();
  });

  it('re-places the callout when the window resizes', async () => {
    const set = withSteps(
      makeSet([
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ]),
      [{ tour: undefined }]
    );
    await start(set);
    await tipIn();
    const callout = screen.getByTestId('tour-callout');
    expect(callout.style.left).toBe(`${(window.innerWidth - 400) / 2}px`);
    vi.stubGlobal('innerWidth', 700);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    await frames();
    expect(callout.style.left).toBe(`${(700 - 400) / 2}px`);
  });

  it('keeps the callout off the dock and FABs', async () => {
    await startOn(
      makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]),
      <>
        <Fixture />
        <div data-tour-obstacle="" data-testid="obstacle" />
      </>,
      () => {
        Object.defineProperty(
          screen.getByTestId('obstacle'),
          'getBoundingClientRect',
          { value: () => new DOMRect(0, 60, 1024, 300) }
        );
      }
    );
    await frames();
    const callout = screen.getByTestId('tour-callout');
    expect(callout.style.top).not.toBe('66px');
    expect(callout.style.left).toBe('66px');
  });

  it('tethers the tip to its target and leaves a plain step untethered', async () => {
    const set = withSteps(
      makeSet([
        { anchor: 'sidebar.boards', action: 'click' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ]),
      [{}, { tour: undefined }]
    );
    await start(set);
    expect(screen.getByTestId('tour-callout')).toHaveAttribute(
      'data-tether',
      'top'
    );
    expect(screen.getByTestId('tour-tip-arrow')).toBeInTheDocument();
    const autoStep = screen.getByRole('button', {
      name: 'Autopilot this step',
    });
    expect(autoStep).not.toHaveAttribute('aria-disabled');
    fireEvent.click(barButton('Next'));
    await tipIn();
    expect(screen.getByTestId('tour-callout')).not.toHaveAttribute(
      'data-tether'
    );
    expect(screen.queryByTestId('tour-tip-arrow')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Autopilot this step' })
    ).toBeNull();
  });

  it('keeps the tour controls in a bar the tip stays clear of', async () => {
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]));
    const bar = screen.getByRole('toolbar', { name: 'Tour controls' });
    expect(bar).toHaveAttribute('data-tour-obstacle');
    expect(bar.style.zIndex).toBe(String(Z_INDEX.tourCallout));
    expect(bar).not.toContainElement(screen.getByTestId('tour-callout'));
  });

  it('places the callout below the target with nothing in the way', async () => {
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]));
    expect(screen.getByTestId('tour-callout').style.top).toBe('66px');
  });

  it('skips the autopilot glide under reduced motion but still clicks', async () => {
    reduceMotion();
    await start(
      makeSet(
        [
          { anchor: 'sidebar.boards', action: 'click' },
          { anchor: 'dock.item:dice', action: 'observe' },
        ],
        [],
        'guided'
      )
    );
    const clicks = vi.fn();
    screen.getByText('Boards').addEventListener('click', clicks);
    for (let i = 0; i < 80 && clicks.mock.calls.length === 0; i++) {
      await frames(50);
      expect(screen.queryByTestId('gl-cursor')).not.toBeInTheDocument();
    }
    expect(clicks).toHaveBeenCalled();
  });

  it('shows a still hint instead of the cursor glide under reduced motion', async () => {
    reduceMotion();
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'click' }]));
    await frames();
    await frames(TRY_HINT_MS + 100);
    expect(screen.queryByTestId('gl-cursor')).not.toBeInTheDocument();
    expect(screen.getByTestId('tour-static-hint')).toHaveTextContent(
      'Your turn: click the highlighted spot'
    );
  });
});

describe('LiveTourRunner cleared stage', () => {
  const emit = () =>
    act(() => {
      h.board.version++;
      h.board.listeners.forEach((l) => l());
    });
  const place = { xProp: 0.4, yProp: 0.1, wProp: 0.2, hProp: 0.3 };
  const stageSet = (
    steps: (Binding & Record<string, unknown>)[],
    setup: Record<string, unknown>
  ): GuidedLearningSet => ({
    ...makeSet(steps),
    tourSetup: { widgets: [], ...setup },
  });
  const diceStep = {
    anchor: 'widget.settings-opener:dice',
    action: 'observe' as const,
  };
  const hidden = () => [...getTourHidden()].sort();

  // Hidden widgets render like minimized ones: faded out and click-through.
  const StageWidget: React.FC<{ w: (typeof h.board.widgets)[number] }> = ({
    w,
  }) => {
    const off = useTourWidgetPatch(w.id)?.hidden;
    return (
      <div
        {...tourAttr('widget.window', w.id, w.type)}
        style={off ? { opacity: 0, pointerEvents: 'none' } : undefined}
      >
        <button {...tourAttr('widget.settings-opener', w.id, w.type)}>
          Settings {w.id}
        </button>
      </div>
    );
  };
  const StageBoard: React.FC = () => {
    useSyncExternalStore(
      (l) => {
        h.board.listeners.add(l);
        return () => h.board.listeners.delete(l);
      },
      () => h.board.version
    );
    return (
      <>
        <button {...tourAttr('sidebar.boards')}>Boards</button>
        {h.board.widgets.map((w) => (
          <StageWidget key={w.id} w={w} />
        ))}
      </>
    );
  };
  const mount = () =>
    render(
      <>
        <StageBoard />
        <LiveTourRunner />
      </>
    );
  const startStage = async (set: GuidedLearningSet) => {
    h.loadTour.mockResolvedValue(set);
    const view = mount();
    act(() => requestStartTour({ setId: set.id }));
    await frames();
    return view;
  };

  afterEach(() => {
    clearTourLayoutOverrides();
    clearTourWidgetPatches();
    clearTourHidden();
  });

  it('hides every teacher widget and adds a fresh one even when they have that type', async () => {
    const mine = { id: 'mine', type: 'dice', z: 1 };
    h.board.widgets = [mine, { id: 'other', type: 'clock', z: 2 }];
    await startStage(
      stageSet([{ ...diceStep, action: 'click' }], { widgets: ['dice'] })
    );
    expect(hidden()).toEqual(['mine', 'other']);
    expect(h.actions.addTourWidget).toHaveBeenCalledWith(
      'dice',
      expect.anything()
    );
    expect(h.actions.addWidget).not.toHaveBeenCalled();
    expect(getTourWidgetPatches().get('mine')).toEqual({ hidden: true });
    // Hiding is render-only: the saved widget is untouched.
    expect(h.board.widgets.find((w) => w.id === 'mine')).toBe(mine);
    // The step points at the tour's widget, never the hidden one.
    fireEvent.click(screen.getByText('Settings mine'));
    await frames();
    expect(progress()).toBe('1 / 1');
    fireEvent.click(screen.getByText('Settings t1'));
    await frames();
    expect(
      screen.getByText('Keep the widget from this tour?')
    ).toBeInTheDocument();
  });

  it('lays out a tour with no recorded layouts around its first widget', async () => {
    await startStage(
      stageSet([{ ...diceStep, action: 'click' }], {
        widgets: ['clock', 'dice'],
      })
    );
    const placed = new Map(
      h.actions.addTourWidget.mock.calls.map(([type, layout]) => [
        type,
        layout as { wProp: number },
      ])
    );
    expect([...placed.keys()].sort()).toEqual(['clock', 'dice']);
    expect(placed.get('dice')?.wProp).toBeGreaterThan(
      placed.get('clock')?.wProp ?? 1
    );
  });

  it('binds recorded slots only to tour widgets', async () => {
    h.board.widgets = [{ id: 'mine', type: 'clock', z: 1 }];
    await startStage(
      stageSet([{ anchor: 'sidebar.boards', action: 'observe', slot: 0 }], {
        widgets: ['clock'],
        layouts: [{ slot: 0, type: 'clock', ...place }],
      })
    );
    expect(h.actions.addTourWidget).toHaveBeenCalledWith('clock', place);
    expect(getTourLayoutOverrides().has('mine')).toBe(false);
    expect(hidden()).toEqual(['mine']);
  });

  it('names the count and puts the board back', async () => {
    h.board.widgets = [{ id: 'mine', type: 'dice' }];
    await startStage(stageSet([diceStep], { widgets: ['dice', 'clock'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    expect(
      screen.getByText('Keep the 2 widgets from this tour?')
    ).toBeInTheDocument();
    // Still cleared while the teacher decides.
    expect(hidden()).toEqual(['mine']);
    fireEvent.click(screen.getByRole('button', { name: 'Put my board back' }));
    expect(h.actions.discardTourWidgets).toHaveBeenCalledWith(['t1', 't2']);
    expect(hidden()).toEqual([]);
    expect(h.board.widgets.map((w) => w.id)).toEqual(['mine']);
  });

  it('brings the board back when the tour widgets are kept', async () => {
    h.board.widgets = [{ id: 'mine', type: 'dice' }];
    await startStage(stageSet([diceStep], { widgets: ['dice'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    expect(
      screen.getByText('Keep the widget from this tour?')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep them' }));
    expect(h.actions.commitTourWidgets).toHaveBeenCalledWith(['t1']);
    expect(hidden()).toEqual([]);
  });

  it.each([
    ['Done', () => fireEvent.click(barButton('Done'))],
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    [
      'a board switch',
      () => {
        h.board.id = 'board-2';
        h.board.widgets = [];
        emit();
      },
    ],
  ])('brings the board back on %s', async (_name, end) => {
    h.board.widgets = [{ id: 'mine', type: 'dice' }];
    await startStage(
      stageSet([{ anchor: 'sidebar.boards', action: 'observe' }], {})
    );
    expect(hidden()).toEqual(['mine']);
    end();
    await frames();
    expect(screen.queryByTestId('tour-callout')).not.toBeInTheDocument();
    expect(hidden()).toEqual([]);
  });

  it('brings the board back when the runner unmounts mid-tour', async () => {
    h.board.widgets = [{ id: 'mine', type: 'dice' }];
    const view = await startStage(
      stageSet([{ anchor: 'sidebar.boards', action: 'observe' }], {})
    );
    expect(hidden()).toEqual(['mine']);
    view.unmount();
    expect(hidden()).toEqual([]);
  });

  it('hides the board again when a tour resumes after a reload', async () => {
    h.board.widgets = [{ id: 'mine', type: 'dice' }];
    const set = stageSet(
      [
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ],
      { widgets: ['dice'] }
    );
    const first = await startStage(set);
    fireEvent.click(barButton('Next'));
    await frames();
    first.unmount();
    expect(hidden()).toEqual([]);
    // Unsaved tour widgets do not survive the reload.
    h.board.widgets = h.board.widgets.filter((w) => !w.transient);
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Resume tour' }));
    await frames();
    expect(progress()).toBe('2 / 2');
    expect(hidden()).toEqual(['mine']);
    expect(h.actions.addTourWidget).toHaveBeenCalledTimes(2);
  });

  it('makes widgets the app adds mid-tour unsaved tour widgets', async () => {
    h.board.widgets = [{ id: 'mine', type: 'dice' }];
    await startStage(stageSet([diceStep], { widgets: ['dice'] }));
    expect(h.board.transientSpawns).toBe(true);
    act(() => h.actions.addWidget('clock'));
    await frames();
    expect(h.board.widgets.find((w) => w.id === 'w2')?.transient).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    expect(
      screen.getByText('Keep the 2 widgets from this tour?')
    ).toBeInTheDocument();
    expect(h.board.transientSpawns).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Put my board back' }));
    expect(h.actions.discardTourWidgets).toHaveBeenCalledWith(['t1', 'w2']);
    expect(h.board.widgets.map((w) => w.id)).toEqual(['mine']);
  });

  it('keeps a widget opened mid-tour when the teacher keeps the tour widgets', async () => {
    await startStage(stageSet([diceStep], { widgets: ['dice'] }));
    act(() => h.actions.addWidget('clock'));
    await frames();
    fireEvent.click(screen.getByRole('button', { name: 'Exit tour' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep them' }));
    expect(h.actions.commitTourWidgets).toHaveBeenCalledWith(['t1', 'w2']);
  });

  it.each([
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ['an unmount', null],
  ])('stops making unsaved widgets after %s', async (_name, end) => {
    const view = await startStage(
      stageSet([{ anchor: 'sidebar.boards', action: 'observe' }], {})
    );
    expect(h.board.transientSpawns).toBe(true);
    if (end) end();
    else view.unmount();
    await frames();
    expect(h.board.transientSpawns).toBe(false);
  });

  it('adds ordinary widgets when the set keeps the teacher board', async () => {
    await startStage(
      stageSet([{ anchor: 'sidebar.boards', action: 'observe' }], {
        useTeacherBoard: true,
      })
    );
    expect(h.board.transientSpawns).toBe(false);
    act(() => h.actions.addWidget('clock'));
    expect(h.board.widgets[0].transient).toBeUndefined();
  });

  it("keeps the teacher's board as-is when the set opts out", async () => {
    h.board.widgets = [{ id: 'mine', type: 'clock', z: 1 }];
    await startStage(
      stageSet([{ anchor: 'sidebar.boards', action: 'observe', slot: 0 }], {
        widgets: ['clock'],
        layouts: [{ slot: 0, type: 'clock', ...place }],
        useTeacherBoard: true,
      })
    );
    expect(hidden()).toEqual([]);
    expect(h.actions.addTourWidget).not.toHaveBeenCalled();
    expect(getTourLayoutOverrides().get('mine')).toEqual(place);
  });
});

describe('LiveTourRunner Autopilot performer', () => {
  // Real React state, so a performed value only counts if onChange saw it.
  const Controls: React.FC = () => {
    const [on, setOn] = useState(false);
    const [pick, setPick] = useState('a');
    const [text, setText] = useState('');
    return (
      <div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Seconds"
          onClick={() => setOn((v) => !v)}
          {...tourAttr('sidebar.fullscreen')}
        />
        <select
          aria-label="Font"
          value={pick}
          onChange={(e) => setPick(e.target.value)}
          {...tourAttr('board-nav.select-board')}
        >
          <option value="a">A</option>
          <option value="b">B</option>
        </select>
        <input
          aria-label="Name"
          value={text}
          onChange={(e) => setText(e.target.value)}
          {...tourAttr('dock.open-tools')}
        />
        <div {...tourAttr('sidebar.annotate')}>
          <button type="button" role="combobox" aria-label="Size">
            Size
          </button>
          <div role="listbox">
            <div role="option" data-value="lg" onClick={() => setPick('lg')}>
              Large
            </div>
          </div>
        </div>
        <span data-testid="picked">{pick}</span>
        <button type="button" {...tourAttr('sidebar.boards')}>
          Boards
        </button>
      </div>
    );
  };
  const begin = async (set: GuidedLearningSet) => {
    h.loadTour.mockResolvedValue(set);
    render(
      <>
        <Controls />
        <LiveTourRunner />
      </>
    );
    act(() => {
      requestStartTour({ setId: set.id });
    });
    await frames();
  };
  const run = async (ms = 50) => {
    for (let t = 0; t < ms; t += 50) await frames(Math.min(50, ms - t));
  };
  const toggle = () => screen.getByRole('switch', { name: 'Seconds' });
  const font = () => screen.getByRole('combobox', { name: 'Font' });
  const name = () => screen.getByRole('textbox', { name: 'Name' });
  const autoStep = () =>
    screen.queryByRole('button', { name: 'Autopilot this step' });
  const clicks = (el: HTMLElement) => {
    const seen: string[] = [];
    el.addEventListener('click', () => seen.push('click'));
    return seen;
  };

  it('Guided: performs toggle, select and type steps so React sees each value', async () => {
    await begin(
      makeSet(
        [
          { anchor: 'sidebar.fullscreen', action: 'toggle', value: true },
          { anchor: 'board-nav.select-board', action: 'select', value: 'b' },
          { anchor: 'dock.open-tools', action: 'type', value: 'Hello' },
          { anchor: 'sidebar.boards', action: 'observe' },
        ],
        [],
        'guided'
      )
    );
    const until = async (step: string) => {
      for (let i = 0; i < 200 && progress() !== step; i++) await frames(50);
      expect(progress()).toBe(step);
    };
    await until('2 / 4');
    expect(toggle()).toHaveAttribute('aria-checked', 'true');
    await until('3 / 4');
    expect(font()).toHaveValue('b');
    expect(screen.getByTestId('picked')).toHaveTextContent('b');
    await until('4 / 4');
    expect(name()).toHaveValue('Hello');
  });

  it('keeps a clicked dropdown focused so its list stays open for the next step', async () => {
    await begin(
      makeSet([
        { anchor: 'board-nav.select-board', action: 'click' },
        { anchor: 'board-nav.select-board', action: 'select', value: 'b' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    await run(200);
    fireEvent.pointerDown(font());
    font().focus();
    fireEvent.click(font());
    await run(200);
    expect(progress()).toBe('2 / 3');
    expect(document.activeElement).toBe(font());
    // Once an option is chosen, the next step takes focus as usual.
    fireEvent.change(font(), { target: { value: 'b' } });
    await tipIn();
    expect(progress()).toBe('3 / 3');
    expect(document.activeElement).toBe(screen.getByTestId('tour-step-title'));
  });

  it('leaves an empty text box the last step opened focused, so it stays open', async () => {
    // Like the library's new folder box: it closes when it loses focus while empty.
    const FolderBox: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button
            type="button"
            onClick={() => setOpen(true)}
            {...tourAttr('library-shell.new-folder')}
          >
            New folder
          </button>
          {open && (
            <input
              aria-label="Folder name"
              autoFocus
              onBlur={(e) => {
                if (!e.currentTarget.value) setOpen(false);
              }}
              {...tourAttr('library-shell.new-folder-input')}
            />
          )}
        </div>
      );
    };
    h.loadTour.mockResolvedValue(
      makeSet([
        { anchor: 'library-shell.new-folder', action: 'click' },
        { anchor: 'library-shell.new-folder-input', action: 'type' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    render(
      <>
        <FolderBox />
        <Controls />
        <LiveTourRunner />
      </>
    );
    act(() => {
      requestStartTour({
        setId: 'set-1',
      });
    });
    await frames();
    await tipIn();
    fireEvent.click(screen.getByRole('button', { name: 'New folder' }));
    await tipIn();
    expect(progress()).toBe('2 / 3');
    const box = screen.getByRole('textbox', { name: 'Folder name' });
    expect(document.activeElement).toBe(box);
    // Pressing Next keeps the empty box focused instead of closing it.
    expect(fireEvent.mouseDown(barButton('Next'))).toBe(false);
    expect(box).toBeInTheDocument();
    // The step is still read out for screen reader users.
    expect(screen.getByTestId('tour-announcer').textContent).toMatch(
      /^Step 2 of 3/
    );
  });

  it('keeps focus in the box a type step is filling, then hands it to the next heading', async () => {
    await begin(
      makeSet([
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'dock.open-tools', action: 'type' },
        { anchor: 'sidebar.annotate', action: 'observe' },
      ])
    );
    await tipIn();
    name().focus();
    fireEvent.change(name(), { target: { value: 'Hi' } });
    fireEvent.click(barButton('Next'));
    await tipIn();
    expect(progress()).toBe('2 / 3');
    expect(document.activeElement).toBe(name());
    // Once that step is done, a filled box gives focus back to the step heading.
    fireEvent.change(name(), { target: { value: 'Hi there' } });
    await tipIn();
    expect(progress()).toBe('3 / 3');
    expect(document.activeElement).toBe(screen.getByTestId('tour-step-title'));
  });

  it('advances a type step once the field holds the text, without a blur', async () => {
    await begin(
      makeSet([
        { anchor: 'dock.open-tools', action: 'type', value: 'Hello' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    await run(200);
    fireEvent.input(name(), { target: { value: 'Hel' } });
    await run(1000);
    expect(progress()).toBe('1 / 2');
    fireEvent.input(name(), { target: { value: 'Hello' } });
    await run(200);
    expect(progress()).toBe('1 / 2');
    await run(500);
    expect(progress()).toBe('2 / 2');
  });

  it('Guided: skips the click on a toggle already in its recorded state', async () => {
    await begin(
      makeSet(
        [
          { anchor: 'sidebar.fullscreen', action: 'toggle', value: false },
          { anchor: 'sidebar.boards', action: 'observe' },
        ],
        [],
        'guided'
      )
    );
    const seen = clicks(toggle());
    await run(5000);
    expect(seen).toEqual([]);
    expect(toggle()).toHaveAttribute('aria-checked', 'false');
    expect(progress()).toBe('2 / 2');
  });

  it('Guided: opens a custom listbox and picks the recorded option', async () => {
    await begin(
      makeSet(
        [
          { anchor: 'sidebar.annotate', action: 'select', value: 'lg' },
          { anchor: 'sidebar.boards', action: 'observe' },
        ],
        [],
        'guided'
      )
    );
    await run(5000);
    expect(screen.getByTestId('picked')).toHaveTextContent('lg');
    expect(progress()).toBe('2 / 2');
  });

  it("advances a toggle step on the teacher's click only once it shows the recorded value", async () => {
    await begin(
      makeSet([
        { anchor: 'sidebar.fullscreen', action: 'toggle', value: false },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    fireEvent.click(toggle());
    await run(1000);
    expect(progress()).toBe('1 / 2');
    fireEvent.click(toggle());
    await run(200);
    expect(progress()).toBe('2 / 2');
  });

  it('Autopilot this step performs one step and leaves the switch off', async () => {
    await begin(
      makeSet([
        { anchor: 'dock.open-tools', action: 'type', value: 'Hi' },
        { anchor: 'sidebar.fullscreen', action: 'toggle', value: true },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Autopilot this step' })
    );
    await run(3000);
    expect(name()).toHaveValue('Hi');
    expect(progress()).toBe('2 / 3');
    expect(screen.getByRole('switch', { name: 'Autopilot' })).toHaveAttribute(
      'aria-checked',
      'false'
    );
    await run(5000);
    expect(toggle()).toHaveAttribute('aria-checked', 'false');
    expect(progress()).toBe('2 / 3');
  });

  it('hides Autopilot this step on observe steps and steps left to the teacher', async () => {
    await begin(
      makeSet([
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'sidebar.boards', action: 'click', teacherMustClick: true },
      ])
    );
    expect(autoStep()).not.toBeInTheDocument();
    fireEvent.click(barButton('Next'));
    await frames();
    expect(progress()).toBe('2 / 2');
    expect(autoStep()).not.toBeInTheDocument();
  });

  it('switching Autopilot off mid-typing hands the field back', async () => {
    await begin(
      makeSet(
        [
          { anchor: 'dock.open-tools', action: 'type', value: 'Hello there' },
          { anchor: 'sidebar.boards', action: 'observe' },
        ],
        [],
        'guided'
      )
    );
    for (let i = 0; i < 200 && !(name() as HTMLInputElement).value; i++)
      await frames(20);
    fireEvent.click(screen.getByRole('switch', { name: 'Autopilot' }));
    const typed = (name() as HTMLInputElement).value;
    await run(2000);
    expect(typed.length).toBeLessThan('Hello there'.length);
    expect(name()).toHaveValue(typed);
    expect(progress()).toBe('1 / 2');
  });
});

describe('LiveTourRunner with Sparty', () => {
  afterEach(() => {
    h.sparty = false;
  });

  it('waves on the welcome and cheers once the last step is done', async () => {
    h.sparty = true;
    await start({
      ...makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]),
      welcomeEnabled: true,
      welcomeMessage: 'Hi.',
    });
    expect(
      screen.getByRole('dialog').querySelector('svg.sparty-wave')
    ).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Start tour' }));
    await frames();
    fireEvent.click(barButton('Done'));
    const cheer = screen.getByRole('dialog', { name: 'Tour complete' });
    expect(cheer.querySelector('svg.sparty-cheer')).not.toBeNull();

    fireEvent.click(within(cheer).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows no Sparty and no extra prompt when he is off', async () => {
    await start({
      ...makeSet([{ anchor: 'sidebar.boards', action: 'observe' }]),
      welcomeEnabled: true,
      welcomeMessage: 'Hi.',
    });
    expect(screen.getByRole('dialog').querySelector('svg.sparty')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start tour' }));
    await frames();
    fireEvent.click(barButton('Done'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('LiveTourRunner DEV browser run', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('refuses to start on a real Firebase project', () => {
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'spartboard-dev');
    render(<LiveTourRunner />);
    expect(() =>
      window.__liveTourRun?.start({ set_id: 'run-0', steps: [] })
    ).toThrow(/dummy/);
    expect(window.__liveTourRun?.state()).not.toMatchObject({
      setId: 'run-0',
    });
  });

  it('performs every step it can, records each one and moves past a missing control', async () => {
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'dummy');
    h.board.widgets = [{ id: 'mine', type: 'dice' }];
    const closed: string[] = [];
    render(
      <>
        <Fixture />
        <LiveTourRunner />
      </>
    );
    screen
      .getByRole('button', { name: 'Close mine' })
      .addEventListener('click', () => closed.push('mine'));
    act(() => {
      window.__liveTourRun?.start({
        set_id: 'run-1',
        steps: [
          {
            id: 'a',
            text: 'Boards',
            tour: { anchor: 'sidebar.boards', action: 'click' },
          },
          {
            id: 'b',
            text: 'Search',
            tour: { anchor: 'library.search', action: 'observe' },
          },
          {
            id: 'c',
            text: 'Close',
            tour: { anchor: 'widget.close', action: 'click' },
          },
          {
            id: 'd',
            text: 'Type',
            tour: { anchor: 'sidebar.boards', action: 'type', value: '' },
          },
        ],
        use_teacher_board: true,
      });
    });
    for (let i = 0; i < 1200 && !window.__liveTourRun?.state()?.done; i++)
      await frames(50);
    const state = window.__liveTourRun?.state();
    expect(state?.done).toBe(true);
    expect(state?.finished).toBe(true);
    expect(
      state?.results.map((r) => [r.stepId, r.status, !!r.handedBack])
    ).toEqual([
      ['a', 'found', false],
      ['b', 'missing', false],
      ['c', 'found', false],
      ['d', 'found', true],
    ]);
    // A destructive click a teacher run leaves alone; the test run performs it.
    expect(closed).toEqual(['mine']);
    expect(h.loadTour).not.toHaveBeenCalled();
  });
});

describe('LiveTourRunner conditions', () => {
  it('drops steps whose show conditions fail when the tour starts', async () => {
    conds.facts.set('org-has-buildings', false);
    await start(
      makeSet([
        { anchor: 'sidebar.boards', action: 'click' },
        {
          anchor: 'dock.item:dice',
          action: 'click',
          showWhen: ['org-has-buildings'],
        },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    expect(progress()).toBe('1 / 2');
  });

  it('keeps a step whose condition is still loading', async () => {
    await start(
      makeSet([
        { anchor: 'sidebar.boards', action: 'click' },
        {
          anchor: 'dock.item:dice',
          action: 'click',
          showWhen: ['org-has-buildings'],
        },
      ])
    );
    expect(progress()).toBe('1 / 2');
  });

  it('waits for the real result instead of its own click, then moves on', async () => {
    conds.facts.set('building-saved', false);
    await start(
      makeSet([
        {
          anchor: 'sidebar.boards',
          action: 'click',
          doneWhen: 'building-saved',
        },
        { anchor: 'dock.item:dice', action: 'click' },
      ])
    );
    expect(screen.getByTestId('tour-step-waiting')).toBeInTheDocument();
    expect(screen.getByTestId('tour-tip-skip')).toBeInTheDocument();
    expect(screen.queryByTestId('tour-tip-next')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Boards'));
    await frames(2000);
    expect(progress()).toBe('1 / 2');
    act(() => conds.set('building-saved', true));
    await frames();
    expect(screen.getByTestId('tour-step-done')).toHaveTextContent('Done');
    expect(progress()).toBe('1 / 2');
    await frames(1300);
    expect(progress()).toBe('2 / 2');
  });

  it('Skip for now moves past a step still waiting', async () => {
    conds.facts.set('drive-connected', false);
    await start(
      makeSet([
        {
          anchor: 'sidebar.boards',
          action: 'click',
          doneWhen: 'drive-connected',
        },
        { anchor: 'dock.item:dice', action: 'click' },
      ])
    );
    fireEvent.click(screen.getByTestId('tour-tip-skip'));
    await frames();
    expect(progress()).toBe('2 / 2');
  });

  it('a result already in place says so and waits for Next', async () => {
    conds.facts.set('class-added', true);
    await start(
      makeSet([
        { anchor: 'sidebar.boards', action: 'click', doneWhen: 'class-added' },
        { anchor: 'dock.item:dice', action: 'click' },
      ])
    );
    expect(screen.getByTestId('tour-step-done')).toHaveTextContent(
      'Already done'
    );
    expect(screen.queryByTestId('tour-tip-skip')).not.toBeInTheDocument();
    await frames(3000);
    expect(progress()).toBe('1 / 2');
    fireEvent.click(screen.getByTestId('tour-tip-next'));
    await frames();
    expect(progress()).toBe('2 / 2');
  });

  it('going Back to a step done since then shows it without moving on', async () => {
    conds.facts.set('building-saved', false);
    await start(
      makeSet([
        {
          anchor: 'sidebar.boards',
          action: 'click',
          doneWhen: 'building-saved',
        },
        { anchor: 'dock.item:dice', action: 'click' },
      ])
    );
    act(() => conds.set('building-saved', true));
    await frames(1300);
    expect(progress()).toBe('2 / 2');
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    await frames(3000);
    expect(progress()).toBe('1 / 2');
    expect(screen.getByTestId('tour-step-done')).toHaveTextContent(
      'Already done'
    );
  });

  it('Autopilot leaves a step waiting on a result to the teacher', async () => {
    conds.facts.set('building-saved', false);
    await start(
      makeSet(
        [
          {
            anchor: 'sidebar.boards',
            action: 'click',
            doneWhen: 'building-saved',
          },
          { anchor: 'dock.item:dice', action: 'click' },
        ],
        [],
        'guided'
      )
    );
    await frames(AUTO_NEXT_WAIT_MS + 5000);
    expect(progress()).toBe('1 / 2');
  });
});

describe('LiveTourRunner Getting Started chaining', () => {
  const finishTwoSteps = async (chain?: 'getting-started') => {
    const set = makeSet([
      { anchor: 'sidebar.boards', action: 'observe' },
      { anchor: 'sidebar.boards', action: 'observe' },
    ]);
    h.loadTour.mockResolvedValue(set);
    render(
      <>
        <Fixture />
        <LiveTourRunner />
      </>
    );
    act(() => {
      requestStartTour({ setId: set.id, ...(chain ? { chain } : {}) });
    });
    await frames();
    fireEvent.click(screen.getByTestId('tour-tip-next'));
    await frames();
    fireEvent.click(screen.getByTestId('tour-tip-next'));
    await frames();
  };

  it('offers the next tour when a Getting Started tour finishes', async () => {
    await finishTwoSteps('getting-started');
    expect(screen.getByTestId('next-offer')).toHaveTextContent('set-1');
    fireEvent.click(screen.getByTestId('next-offer'));
    expect(screen.queryByTestId('next-offer')).not.toBeInTheDocument();
  });

  it('offers nothing for a tour started anywhere else', async () => {
    await finishTwoSteps();
    expect(screen.queryByTestId('next-offer')).not.toBeInTheDocument();
  });

  it('offers nothing when a Getting Started tour is left early', async () => {
    const set = makeSet([
      { anchor: 'sidebar.boards', action: 'observe' },
      { anchor: 'sidebar.boards', action: 'observe' },
    ]);
    h.loadTour.mockResolvedValue(set);
    render(
      <>
        <Fixture />
        <LiveTourRunner />
      </>
    );
    act(() => {
      requestStartTour({ setId: set.id, chain: 'getting-started' });
    });
    await frames();
    expect(progress()).toBe('1 / 2');
    fireEvent.click(barButton('Exit tour'));
    await frames();
    expect(screen.queryByTestId('next-offer')).not.toBeInTheDocument();
  });
});

describe('LiveTourRunner drag and resize steps', () => {
  const windowOf = (id: string): HTMLElement => {
    const el = document.querySelector<HTMLElement>(
      `[data-tour="widget.window"][data-tour-widget="${id}"]`
    );
    if (!el) throw new Error(`No window for ${id}`);
    return el;
  };

  it('a drag step moves on once the widget is let go somewhere else', async () => {
    h.board.widgets = [{ id: 'w1', type: 'dice' }];
    await start(
      makeSet([
        { anchor: 'widget.window:dice', action: 'drag' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    expect(progress()).toBe('1 / 2');
    expect(screen.queryByTestId('tour-tip-next')).not.toBeInTheDocument();
    const win = windowOf('w1');
    // A tap that doesn't move it isn't a drag.
    fireEvent.pointerDown(win);
    fireEvent.pointerUp(window);
    await frames(700);
    expect(progress()).toBe('1 / 2');
    fireEvent.pointerDown(win);
    win.dataset.testX = '200';
    fireEvent.pointerUp(window);
    await frames(700);
    expect(progress()).toBe('2 / 2');
  });

  it('a resize step measures the widget, not the handle', async () => {
    h.board.widgets = [{ id: 'w1', type: 'dice' }];
    await start(
      makeSet([
        { anchor: 'widget.resize-handle:dice', action: 'resize' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    const handle = screen.getByText('Resize w1');
    fireEvent.pointerDown(handle);
    windowOf('w1').dataset.testW = '120';
    fireEvent.pointerUp(window);
    await frames(700);
    expect(progress()).toBe('2 / 2');
  });

  it('Autopilot leaves a drag to the teacher', async () => {
    h.board.widgets = [{ id: 'w1', type: 'dice' }];
    await start(
      makeSet(
        [
          { anchor: 'widget.window:dice', action: 'drag' },
          { anchor: 'sidebar.boards', action: 'observe' },
        ],
        [],
        'guided'
      )
    );
    await frames(AUTO_NEXT_WAIT_MS + 5000);
    expect(progress()).toBe('1 / 2');
  });
});

describe('LiveTourRunner boards a tour made', () => {
  const twoSteps = () =>
    makeSet([
      { anchor: 'sidebar.boards', action: 'observe' },
      { anchor: 'sidebar.boards', action: 'observe' },
    ]);
  const finishTour = async () => {
    fireEvent.click(screen.getByTestId('tour-tip-next'));
    await frames();
    fireEvent.click(screen.getByTestId('tour-tip-next'));
    await frames();
  };
  const makeBoard = (id: string, extra: Record<string, unknown> = {}) => {
    act(() => {
      h.boards.push({
        id,
        name: `Board ${id}`,
        createdAt: Date.now(),
        ...extra,
      });
      h.emit();
    });
  };

  it('asks to keep a board the run made, and Remove deletes only that board', async () => {
    await start(twoSteps());
    makeBoard('new-1');
    // A switch to the run's own board keeps the tour going.
    act(() => h.boardActions.loadDashboard('new-1'));
    await frames();
    expect(progress()).toBe('1 / 2');
    await finishTour();
    expect(screen.getByText('Keep the board you made?')).toBeInTheDocument();
    expect(screen.getByText('Board new-1')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('tour-remove-boards'));
    await frames();
    expect(h.boardActions.loadDashboard).toHaveBeenLastCalledWith('board-1');
    expect(h.boardActions.deleteDashboard.mock.calls).toEqual([['new-1']]);
    expect(screen.queryByTestId('tour-keep-boards')).not.toBeInTheDocument();
  });

  it('Keep leaves the boards alone', async () => {
    await start(twoSteps());
    makeBoard('new-1');
    await finishTour();
    fireEvent.click(screen.getByTestId('tour-keep-boards'));
    await frames();
    expect(h.boardActions.deleteDashboard).not.toHaveBeenCalled();
    expect(screen.queryByTestId('tour-keep-boards')).not.toBeInTheDocument();
  });

  it('removes a new collection by moving its boards up, and never counts a shared one', async () => {
    await start(twoSteps());
    act(() => {
      h.collections.push(
        { id: 'c-new', name: 'Unit 1', createdAt: Date.now() },
        {
          id: 'c-shared',
          name: 'From a teammate',
          createdAt: Date.now(),
          linkedCollectionId: 'l1',
        }
      );
      h.boards.push({
        id: 'shared-board',
        name: 'Shared',
        createdAt: Date.now(),
        collectionId: 'c-shared',
      });
      h.emit();
    });
    await finishTour();
    expect(screen.getByText('Unit 1')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('tour-remove-boards'));
    await frames();
    expect(h.boardActions.deleteCollection.mock.calls).toEqual([
      ['c-new', 'move-to-parent'],
    ]);
    expect(h.boardActions.deleteDashboard).not.toHaveBeenCalled();
  });

  it('keeps removing after one delete fails, and says so', async () => {
    await start(twoSteps());
    makeBoard('new-1');
    makeBoard('new-2');
    h.boardActions.deleteDashboard.mockImplementationOnce(() =>
      Promise.reject(new Error('offline'))
    );
    await finishTour();
    fireEvent.click(screen.getByTestId('tour-remove-boards'));
    await frames();
    expect(h.boardActions.deleteDashboard.mock.calls).toEqual([
      ['new-1'],
      ['new-2'],
    ]);
    expect(h.actions.addToast).toHaveBeenCalledWith(
      expect.stringContaining("Couldn't remove"),
      'error'
    );
  });

  it('deletes the boards before moving a new collection up', async () => {
    await start(twoSteps());
    const order: string[] = [];
    h.boardActions.deleteDashboard.mockImplementationOnce((id: string) => {
      order.push(`board ${id}`);
      return Promise.resolve();
    });
    h.boardActions.deleteCollection.mockImplementationOnce((id: string) => {
      order.push(`collection ${id}`);
      return Promise.resolve();
    });
    act(() => {
      h.collections.push({
        id: 'c-new',
        name: 'Unit 1',
        createdAt: Date.now(),
      });
      h.boards.push({
        id: 'new-1',
        name: 'Board new-1',
        createdAt: Date.now(),
        collectionId: 'c-new',
      });
      h.emit();
    });
    await finishTour();
    fireEvent.click(screen.getByTestId('tour-remove-boards'));
    await frames();
    expect(order).toEqual(['board new-1', 'collection c-new']);
  });

  it('asks nothing when the run made no boards', async () => {
    await start(twoSteps());
    await finishTour();
    expect(screen.queryByTestId('tour-keep-boards')).not.toBeInTheDocument();
  });
});

describe('LiveTourRunner Sparty on the tip', () => {
  afterEach(() => {
    h.sparty = false;
  });

  const pose = () =>
    screen.queryByTestId('tour-tip-sparty')?.getAttribute('data-pose');

  it('points on a step to do, thinks on one to read, and cheers at the end', async () => {
    h.sparty = true;
    await start(
      makeSet([
        { anchor: 'sidebar.boards', action: 'click' },
        { anchor: 'sidebar.boards', action: 'observe' },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    expect(pose()).toBe('point');
    fireEvent.click(screen.getByText('Boards'));
    await frames();
    expect(pose()).toBe('think');
    fireEvent.click(screen.getByTestId('tour-tip-next'));
    await frames();
    expect(pose()).toBe('cheer');
  });

  it('cheers when a waiting step gets its result', async () => {
    h.sparty = true;
    conds.facts.set('building-saved', false);
    await start(
      makeSet([
        {
          anchor: 'sidebar.boards',
          action: 'click',
          doneWhen: 'building-saved',
        },
        { anchor: 'sidebar.boards', action: 'observe' },
      ])
    );
    expect(pose()).toBe('point');
    act(() => conds.set('building-saved', true));
    await frames();
    expect(pose()).toBe('cheer');
  });

  it('stays off when Sparty is off for the teacher', async () => {
    h.sparty = false;
    await start(makeSet([{ anchor: 'sidebar.boards', action: 'click' }]));
    expect(screen.queryByTestId('tour-tip-sparty')).not.toBeInTheDocument();
  });
});

// Tour pacing (TOURS_10X.md P2, P7): catch-up for a learner who gets ahead of a Live tour.
describe('LiveTourRunner with tour pacing', () => {
  // Each step's tip is mounted once per visit; records the title of every tip that mounts.
  const watchTips = () => {
    const mounted: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes) {
          if (!(n instanceof Element)) continue;
          const tip = n.matches('[data-testid="tour-callout"]')
            ? n
            : n.querySelector('[data-testid="tour-callout"]');
          const title = tip?.querySelector('[data-testid="tour-step-title"]');
          if (title) mounted.push(title.textContent ?? '');
        }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return { mounted, stop: () => observer.disconnect() };
  };

  // Catch-up lands once the board settles, then the ring glides and the tip comes in.
  // Stepped, so each phase's timer, set by an effect, gets its turn.
  const settled = async (ms = SETTLE_QUIET_MS + GLIDE_MS + 150) => {
    for (let t = 0; t < ms; t += 50) await frames(50);
  };

  // A widget step to look at, then controls inside it, then controls elsewhere.
  const aheadSet = () =>
    makeSet(
      [
        { anchor: 'widget.window', action: 'observe' },
        { anchor: 'widget.settings-opener', action: 'click' },
        { anchor: 'widget.resize-handle', action: 'click' },
        { anchor: 'widget.close', action: 'click' },
        { anchor: 'sidebar.boards', action: 'click' },
        { anchor: 'dock.item:dice', action: 'click' },
      ],
      ['dice']
    );

  const skipped = () =>
    screen.getByTestId('live-tour').getAttribute('data-skipped-steps');

  it.each([
    [1, 'Settings w1', '3 / 6', 's0'],
    [2, 'Resize w1', '4 / 6', 's0 s1'],
    [3, 'Close w1', '5 / 6', 's0 s1 s2'],
  ])(
    'a click-ahead of %i step(s) ends on the right step, with no fallback or repeated tip',
    async (_n, control, landed, passed) => {
      await start(aheadSet());
      expect(progress()).toBe('1 / 6');
      const tips = watchTips();
      fireEvent.click(screen.getByText(control));
      await settled();
      tips.stop();
      expect(progress()).toBe(landed);
      expect(skipped()).toBe(passed);
      expect(
        screen.queryByTestId('tour-anchor-missing')
      ).not.toBeInTheDocument();
      expect(screen.getByTestId('tour-spotlight-ring')).toBeInTheDocument();
      // Only the landing step's tip was drawn, once.
      expect(tips.mounted).toEqual([`Step ${landed.split(' ')[0]}`]);
      expect(h.runLog.miss).not.toHaveBeenCalled();
    }
  );

  it('waits for the board to settle, so a quick burst lands once on the furthest step', async () => {
    await start(aheadSet());
    const tips = watchTips();
    fireEvent.click(screen.getByText('Settings w1'));
    await frames(SETTLE_QUIET_MS / 2);
    expect(progress()).toBe('1 / 6');
    fireEvent.click(screen.getByText('Close w1'));
    await settled();
    tips.stop();
    expect(progress()).toBe('5 / 6');
    expect(tips.mounted).toEqual(['Step 5']);
  });

  it('resolves a control used by two steps to the earlier one', async () => {
    await start(
      makeSet(
        [
          { anchor: 'widget.window', action: 'observe' },
          { anchor: 'widget.close', action: 'click' },
          { anchor: 'sidebar.boards', action: 'click' },
          { anchor: 'widget.close', action: 'click' },
        ],
        ['dice']
      )
    );
    fireEvent.click(screen.getByText('Close w1'));
    await settled();
    expect(progress()).toBe('3 / 4');
    expect(skipped()).toBe('s0');
  });

  it('ignores a step more than three ahead', async () => {
    await start(
      makeSet(
        [
          { anchor: 'widget.window', action: 'observe' },
          { anchor: 'sidebar.boards', action: 'observe' },
          { anchor: 'dock.item:dice', action: 'observe' },
          { anchor: 'widget.resize-handle', action: 'observe' },
          { anchor: 'widget.close', action: 'click' },
        ],
        ['dice']
      )
    );
    fireEvent.click(screen.getByText('Close w1'));
    await settled();
    expect(progress()).toBe('1 / 5');
    expect(skipped()).toBeNull();
  });

  it('lands within the cap on a board that never stops changing', async () => {
    await start(aheadSet());
    const ticker = screen.getByText('Close w1');
    let n = 0;
    const id = setInterval(() => {
      ticker.style.width = `${++n}px`;
    }, 40);
    fireEvent.click(screen.getByText('Resize w1'));
    await frames(SETTLE_QUIET_MS * 2);
    expect(progress()).toBe('1 / 6');
    await frames(SETTLE_CAP_MS);
    clearInterval(id);
    expect(progress()).toBe('4 / 6');
  });

  it('draws a late control’s tip once when catch-up lands on it before it renders', async () => {
    await start(
      makeSet(
        [
          { anchor: 'widget.window', action: 'observe' },
          { anchor: 'widget.close', action: 'click' },
          { anchor: 'sidebar.classes', action: 'click' },
          { anchor: 'sidebar.boards', action: 'click' },
        ],
        ['dice']
      )
    );
    const tips = watchTips();
    fireEvent.click(screen.getByText('Close w1'));
    await settled();
    expect(progress()).toBe('3 / 4');
    await frames(600);
    const late = document.createElement('button');
    late.setAttribute('data-tour', 'sidebar.classes');
    late.textContent = 'My Classes';
    act(() => {
      document.body.appendChild(late);
    });
    await frames(300);
    tips.stop();
    expect(screen.getByTestId('tour-spotlight-ring')).toBeInTheDocument();
    expect(tips.mounted).toEqual(['Step 3']);
    fireEvent.click(late);
    await settled(SETTLE_QUIET_MS + TICK_MS + 150);
    expect(progress()).toBe('4 / 4');
    late.remove();
  });

  it('a skipped step visited with Back is no longer skipped', async () => {
    await start(aheadSet());
    fireEvent.click(screen.getByText('Resize w1'));
    await settled();
    expect(skipped()).toBe('s0 s1');
    // Back returns to the nearest skipped step first (P3).
    fireEvent.click(barButton('Back'));
    await frames();
    expect(progress()).toBe('2 / 6');
    expect(skipped()).toBe('s0');
    fireEvent.click(barButton('Back'));
    await frames();
    expect(progress()).toBe('1 / 6');
    expect(skipped()).toBeNull();
  });
});

// Tour pacing (TOURS_10X.md P1, P3, P4, P5): the rhythm, the step dots and the waiting chip.
describe('LiveTourRunner pacing feel', () => {
  const steps = async (ms: number) => {
    for (let t = 0; t < ms; t += 25) await frames(25);
  };
  const tick = () => screen.queryByTestId('tour-spotlight-tick');
  const tip = () => screen.queryByTestId('tour-callout');
  const chip = () => screen.queryByTestId('tour-waiting-chip');
  const hiddenBox = () => {
    const box = document.querySelector<HTMLElement>('div[hidden]');
    if (!box) throw new Error('no hidden box');
    return box;
  };

  it('moves on the moment the step is done: the next control takes clicks at once, the tick stays behind and the tip comes with the ring', async () => {
    await start(
      makeSet([
        { anchor: 'dock.item:dice', action: 'click' },
        { anchor: 'sidebar.boards', action: 'click' },
      ])
    );
    fireEvent.click(screen.getByText('Dice'));
    await steps(50);
    expect(progress()).toBe('2 / 2');
    // The finished control keeps its tick while the ring glides away.
    expect(tick()).toBeInTheDocument();
    // Clicks already reach the next control; only the drawn cutout is still moving.
    expect(screen.getByTestId('tour-spotlight-hit').getAttribute('d')).toMatch(
      / M/
    );
    expect(tip()).toBeInTheDocument();
    await steps(LIVE_TICK_MS + 50);
    expect(tick()).toBeNull();
  });

  it('does not let the second click of a double-click finish the step it opened', async () => {
    await start(
      makeSet([
        { anchor: 'dock.item:dice', action: 'click' },
        { anchor: 'dock.item:dice', action: 'click' },
        { anchor: 'sidebar.boards', action: 'click' },
      ])
    );
    fireEvent.click(screen.getByText('Dice'), { detail: 1 });
    await steps(50);
    expect(progress()).toBe('2 / 3');
    fireEvent.click(screen.getByText('Dice'), { detail: 2 });
    await steps(50);
    expect(progress()).toBe('2 / 3');
  });

  it('drops the tick and glide under reduced motion', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    );
    await start(
      makeSet([
        { anchor: 'dock.item:dice', action: 'click' },
        { anchor: 'sidebar.boards', action: 'click' },
      ])
    );
    fireEvent.click(screen.getByText('Dice'));
    let ticked = false;
    for (let t = 0; t < 200; t += 25) {
      await frames(25);
      ticked ||= tick() !== null;
    }
    expect(ticked).toBe(false);
    expect(progress()).toBe('2 / 2');
    expect(tip()).toBeInTheDocument();
  });

  it('draws skipped steps as hollow dots after a two-step click-ahead', async () => {
    await start(
      makeSet(
        [
          { anchor: 'widget.window', action: 'observe' },
          { anchor: 'widget.settings-opener', action: 'click' },
          { anchor: 'widget.resize-handle', action: 'click' },
          { anchor: 'sidebar.boards', action: 'click' },
        ],
        ['dice']
      )
    );
    expect(screen.getByTestId('tour-bar-dots').children).toHaveLength(4);
    fireEvent.click(screen.getByText('Resize w1'));
    await steps(SETTLE_QUIET_MS + GLIDE_MS + 100);
    expect(progress()).toBe('4 / 4');
    const dots = [...screen.getByTestId('tour-bar-dots').children];
    expect(dots.map((d) => d.hasAttribute('data-skipped'))).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(screen.getByText('2 skipped')).toBeInTheDocument();
  });

  it('folds the tip into a calm waiting chip, and reopens it when the control appears', async () => {
    routes.set('library.search', []);
    await import('@/config/tourAnchorRoutes');
    await start(
      makeSet([
        { anchor: 'library.search', action: 'click' },
        { anchor: 'sidebar.boards', action: 'click' },
      ])
    );
    await frames(ANCHOR_SEARCH_MS + 100);
    expect(chip()).toHaveTextContent('Step 1 is waiting');
    expect(tip()).toBeNull();
    expect(screen.queryByTestId('tour-anchor-missing')).toBeNull();
    expect(
      within(screen.getByTestId('tour-bar')).queryByRole('button', {
        name: 'Try again',
      })
    ).toBeNull();
    // No picture and no known way back: nothing but the note.
    expect(screen.queryByTestId('tour-show-me-where')).toBeNull();
    expect(screen.queryByTestId('tour-take-me-back')).toBeNull();
    act(() => {
      hiddenBox().hidden = false;
    });
    await steps(600);
    expect(chip()).toBeNull();
    expect(tip()).toBeInTheDocument();
    expect(screen.getByTestId('tour-spotlight-ring')).toBeInTheDocument();
  });

  it('shows the step picture behind Show me where', async () => {
    routes.set('library.search', []);
    await import('@/config/tourAnchorRoutes');
    await start(
      withThumbnails(
        makeSet([
          { anchor: 'library.search', action: 'click' },
          { anchor: 'sidebar.boards', action: 'click' },
        ])
      )
    );
    await frames(ANCHOR_SEARCH_MS + 100);
    expect(screen.queryByTestId('tour-where-picture')).toBeNull();
    fireEvent.click(screen.getByTestId('tour-show-me-where'));
    await frames();
    expect(screen.getByTestId('tour-where-picture')).toBeInTheDocument();
    expect(screen.getByTestId('tour-where-image').getAttribute('src')).toBe(
      'https://example.com/slide.png'
    );
    // An older picture with no stored target is shown alone.
    expect(screen.queryByTestId('step-picture-ring')).toBeNull();
  });

  it('rings the control on a picture that knows where it is', async () => {
    routes.set('library.search', []);
    await import('@/config/tourAnchorRoutes');
    const set = withThumbnails(
      makeSet([
        { anchor: 'library.search', action: 'click' },
        { anchor: 'sidebar.boards', action: 'click' },
      ])
    );
    const target = { x: 0.2, y: 0.3, w: 0.25, h: 0.1 };
    const steps = set.steps.map((st) =>
      st.tour?.thumbnail
        ? {
            ...st,
            tour: { ...st.tour, thumbnail: { ...st.tour.thumbnail, target } },
          }
        : st
    );
    await start({ ...set, steps });
    await frames(ANCHOR_SEARCH_MS + 100);
    fireEvent.click(screen.getByTestId('tour-show-me-where'));
    await frames();
    const ring = screen.getByTestId('step-picture-ring');
    expect(ring.style.left).toBe('20%');
    expect(ring.style.width).toBe('25%');
  });

  // A step whose control sits in a panel the previous step didn't leave open.
  const panelTour = () =>
    makeSet([
      { anchor: 'dock.item:dice', action: 'observe' },
      { anchor: 'library.search', action: 'click' },
      { anchor: 'sidebar.boards', action: 'observe' },
    ]);
  const withOpener = () => {
    routes.set('library.search', [{ path: ['dock.item:dice'] }]);
    const box = hiddenBox();
    const open = vi.fn(() => {
      box.hidden = false;
    });
    screen.getByText('Dice').addEventListener('click', open);
    return { box, open };
  };

  it('opens a control the tour moves forward to quietly, as today, with no chip', async () => {
    await import('@/config/tourAnchorRoutes');
    await start(panelTour());
    const { box, open } = withOpener();
    fireEvent.click(barButton('Next'));
    let chipSeen = false;
    for (let t = 0; t < ANCHOR_SEARCH_MS + 1500; t += 100) {
      await frames(100);
      chipSeen ||= chip() !== null;
    }
    expect(open).toHaveBeenCalledTimes(1);
    expect(chipSeen).toBe(false);
    expect(screen.queryByTestId('tour-anchor-missing')).toBeNull();
    expect(progress()).toBe('2 / 3');
    expect(tip()).toBeInTheDocument();
    expect(screen.getByTestId('tour-spotlight-ring')).toBeInTheDocument();
    // Closed by the teacher afterwards: now the chip, and Take me back is still theirs to use once.
    act(() => {
      box.hidden = true;
    });
    await frames(ANCHOR_SEARCH_MS + 100);
    await frames();
    expect(chip()).toBeInTheDocument();
    expect(screen.getByTestId('tour-take-me-back')).toBeInTheDocument();
  });

  it('shows the chip with Take me back only for a control that was on screen and then went away', async () => {
    await import('@/config/tourAnchorRoutes');
    await start(panelTour());
    const { box, open } = withOpener();
    act(() => {
      box.hidden = false;
    });
    fireEvent.click(barButton('Next'));
    await steps(GLIDE_MS + 200);
    expect(tip()).toBeInTheDocument();
    // The teacher closes the panel.
    act(() => {
      box.hidden = true;
    });
    await frames(ANCHOR_SEARCH_MS + 100);
    await frames();
    expect(open).not.toHaveBeenCalled();
    expect(chip()).toHaveTextContent('Step 2 is waiting');
    fireEvent.click(screen.getByTestId('tour-take-me-back'));
    await steps(600);
    expect(open).toHaveBeenCalledTimes(1);
    expect(chip()).toBeNull();
    expect(tip()).toBeInTheDocument();
    // Once per step: closed again, the chip comes back without Take me back.
    act(() => {
      box.hidden = true;
    });
    await frames(ANCHOR_SEARCH_MS + 100);
    expect(chip()).toBeInTheDocument();
    expect(screen.queryByTestId('tour-take-me-back')).toBeNull();
  });

  it('shows the chip when the quiet self-heal could not bring the control back', async () => {
    routes.set('library.search', []);
    await import('@/config/tourAnchorRoutes');
    await start(panelTour());
    fireEvent.click(barButton('Next'));
    await frames(ANCHOR_SEARCH_MS + 300);
    await frames();
    expect(chip()).toHaveTextContent('Step 2 is waiting');
    expect(screen.queryByTestId('tour-take-me-back')).toBeNull();
  });
});

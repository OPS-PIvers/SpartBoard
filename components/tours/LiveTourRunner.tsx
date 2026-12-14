import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type {
  GuidedLearningSet,
  GuidedLearningStep,
  TourAutopilotPolicy,
  TourStepStart,
  TourWidgetLayout,
  WidgetType,
} from '@/types';
import {
  endTourSandbox,
  keepableSandboxItems,
  keepSandboxItem,
  startTourSandbox,
  useTourSandbox,
} from '@/utils/tourSandbox';
import {
  checkpointAt,
  resolveOpenMaterial,
  seedTourMaterials,
} from './tourMaterialSeed';
import { getOpenTourMaterials, requestOpenTourMaterial } from './tourMaterials';
import { TourMaterialPicks } from './TourMaterialPicks';
import { useTourConditions } from './useTourConditions';
import { GettingStartedNextOffer } from '@/components/gettingStarted/GettingStartedNextOffer';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import {
  clearTourHidden,
  clearTourLayoutOverrides,
  clearTourWidgetPatches,
  setTourHidden,
  setTourLayoutOverrides,
  setTourWidgetPatches,
  type TourWidgetPatch,
} from '@/context/dashboardCanvasStore';
import { loadBuildingSet } from '@/hooks/useGuidedLearning';
import { loadRunnableTour } from './publishedTours';
import { Z_INDEX } from '@/config/zIndex';
import { isEscapeFromWidgetInput } from '@/utils/domHelpers';
import {
  placeCallout,
  tetherFor,
} from '@/components/widgets/GuidedLearning/utils/calloutPlacement';
import { cursorMs } from '@/components/widgets/GuidedLearning/utils/motion';
import { renderStepText } from '@/components/widgets/GuidedLearning/utils/richText';
import { AnimatedCursor } from '@/components/widgets/GuidedLearning/components/player/AnimatedCursor';
import { TRY_HINT_MS } from '@/components/widgets/GuidedLearning/components/player/playback';
import {
  speechAvailable,
  useReadAloud,
} from '@/components/widgets/GuidedLearning/components/player/useReadAloud';
import {
  isTourRunning,
  setTourRunning,
  TOUR_START_EVENT,
  type TourStartRequest,
} from './tourState';
import {
  claimSpawns,
  claimTourWidgets,
  hasStepSlide,
  isActedStep,
  liveTourStepsOf,
  missingSetupWidgets,
  planTourSetup,
  autopilotGate,
  replayGate,
  DEFAULT_TOUR_AUTOPILOT_POLICY,
  resolveTourAutopilotPolicy,
  tourLayoutOverridesAt,
  tourWelcome,
  tourWidgetIds,
  type SpawnWatch,
  type TourSlots,
  type TourWidgetClaims,
  tourClickedTypes,
  tourQuickAccess,
} from './tourSession';
import { endTourFrame, startTourFrame, useTourFrameHold } from './tourFrame';
import { ANCHOR_SEARCH_MS, inRow, useAnchorElement } from './useAnchorElement';
import {
  findTourAnchor,
  findTourAnchors,
  isAnchorReachable,
  notePickedRow,
} from './resolveTourAnchor';
import {
  prerequisiteWidgetId,
  satisfyPrerequisite,
  settingsUndoKey,
} from './tourPrerequisites';
import { fieldSettingsTab } from './settingsTab';
import {
  anchorPrerequisite,
  isCreatesAnchor,
  isRowWildcardRef,
  WHOLE_BOARD_ANCHOR,
} from '@/config/tourAnchors';
import { markSettingsOpenedLocally } from '@/components/settings/settingsOpenSignal';
import { TourDialog } from './TourDialog';
import { useShowSparty } from '@/components/sparty/useShowSparty';
import type { SpartyPose } from '@/components/sparty/spartyFrames';
import {
  AUTO_NEXT_WAIT_MS,
  autoLeadMs,
  autoObserveMs,
  canPerform,
  isSettled,
  performStep,
  stepValueMet,
  waitFor,
} from './autopilot';
import { TourSpotlight } from './TourSpotlight';
import { TourTip, type TourTipStatus } from './TourTip';
import { TourBar } from './TourBar';
import type { TourWaiting } from './TourWaitingChip';
import { TourWherePicture } from './TourWherePicture';
import {
  freshTourPictureUrl,
  freshTourThumbnail,
} from '@/components/widgets/GuidedLearning/utils/liveTour';
import { centreTip } from './tipPlacement';
import { primaryBtn, secondaryBtn } from './tourButtons';
import {
  clearSavedTour,
  readSavedTour,
  resumeIndex,
  writeSavedTour,
  type SavedTour,
} from './tourResume';
import { recordTourFinished } from '@/utils/gettingStartedProgress';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import {
  isInPopup,
  isBlankField,
  isTypingField,
  openPopupBoxes,
  shieldTourUi,
  withLabel,
  withNearbyPopups,
} from './popups';
import { startTourRunLog, type TourRunLog } from './tourRuns';
import { autoStage as stageTour, needsAutoStage } from './tourAutoStage';
import { canHeal, healAnchor } from './tourSelfHeal';
import {
  backTarget,
  catchUp,
  enterRun,
  rhythmOf,
  skippedIndices,
  matchLookahead,
  waitForSettle,
  type SettleWait,
} from './playbackEngine';
import { domSettleHost } from './settleDom';
import { useStepRhythm } from './useStepRhythm';
import { useDialogLift } from './useDialogLift';
import { revealTourAnchors } from './tourReveal';
import {
  endTestRun,
  installTestRunHook,
  reportTestStep,
  SAMPLE_CLASS_NAME,
  sampleStudents,
  takePlayTour,
  takeTestTour,
  testStepFound,
} from './tourTestRun';
import {
  clearTourEdit,
  getTourEdit,
  reportTourEditPlayback,
  reportTourEditShot,
  selectTourEditStep,
  useTourEditTarget,
} from './editor/tourEditStore';

const TourMiniPlayer = lazy(() => import('./TourMiniPlayer'));

type Phase =
  | 'welcome'
  | 'materials'
  | 'practice-offer'
  | 'running'
  | 'keep'
  | 'boards'
  | 'teardown';

interface LaunchOptions {
  /** Widgets a reloaded run had already added, so teardown can still remove them. */
  claimIds?: readonly string[];
  skipWelcome?: boolean;
  /** Runs the saved set instead of the published snapshot. */
  draft?: boolean;
  /** The board editor's draft, played step by step from the outline. */
  edit?: boolean;
  /** Starts from this step's saved board instead of the tour's setup. */
  start?: TourStepStart;
  /** Tour material id to the teacher's item picked for it. */
  picks?: Readonly<Record<string, string>>;
  /** A DEV browser run: Autopilot does every step it can and each step is recorded. */
  test?: boolean;
}

interface ActiveTour {
  set: GuidedLearningSet;
  /** Every step in the set, so counts match the Studio; plain ones have no anchor. */
  steps: GuidedLearningStep[];
  phase: Phase;
  index: number;
  /** The board setup ran on; claims never match widgets on another board. */
  boardId?: string;
  beforeIds: ReadonlySet<string>;
  addedTypes: WidgetType[];
  /** Tours without recorded layouts: the saved widgets setup added, by type. */
  claims: TourWidgetClaims;
  /** Unsaved widgets the tour added; Keep saves them, anything else discards them. */
  tourIds: string[];
  slots: TourSlots;
  /** The teacher's widgets the tour moves for now, by slot. */
  moved: Record<number, TourWidgetLayout>;
  spawnWatch: SpawnWatch[];
  /** Minimized widgets a step showed for now; they minimize again when the tour ends. */
  restored: string[];
  /** The admin's Autopilot policy, read when the tour started. */
  policy: TourAutopilotPolicy;
  /** The teacher's widgets cleared off the stage until the tour ends. */
  hidden: string[];
  /** A cleared stage: widgets the app adds while the tour runs are tour widgets. */
  clearStage?: boolean;
  draft?: boolean;
  edit?: boolean;
  /** Live tour editing v2 is on for this run. */
  v2?: boolean;
  /** Library writes stay in memory for this run. */
  sandboxed?: boolean;
  /** The teacher's items picked for the tour's materials. */
  picks?: Readonly<Record<string, string>>;
  test?: boolean;
  /** What the run made, captured when the boards prompt opens. */
  made?: RunMade;
  /** Steps a catch-up passed over (TOURS_10X.md P3). */
  skipped?: readonly string[];
  /** Where wildcard row steps left out for an empty list sat in the full run, ascending. */
  dropped?: readonly number[];
}

interface RunMade {
  boards: { id: string; name: string }[];
  collections: { id: string; name: string }[];
}

/** A test run's step picture as a data URL, with its size. */
async function testPicture(index: number, frame: Blob) {
  const { width: w, height: h } = await createImageBitmap(frame);
  const picture = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('No picture.'));
    reader.readAsDataURL(frame);
  });
  return { index, picture, w, h };
}

/** How long a step keeps asking its widget to open a material. */
const OPEN_MATERIAL_MS = 4000;
const OPEN_MATERIAL_RETRY_MS = 250;

const EMPTY_LAYER = {
  tourIds: [] as string[],
  slots: {} as TourSlots,
  moved: {} as Record<number, TourWidgetLayout>,
  spawnWatch: [] as SpawnWatch[],
  restored: [] as string[],
  hidden: [] as string[],
};

/** A step that opens a widget watches for it from the board it starts on. */
const watchSpawn = (
  tour: Pick<ActiveTour, 'steps' | 'slots' | 'spawnWatch'>,
  index: number,
  boardIds: readonly string[]
): SpawnWatch[] => {
  const layout = tour.steps[index]?.tour?.spawns;
  if (
    !layout ||
    tour.slots[layout.slot] ||
    tour.spawnWatch.some((w) => w.layout.slot === layout.slot)
  )
    return tour.spawnWatch;
  return [...tour.spawnWatch, { layout, seen: boardIds }];
};

interface Point {
  x: number;
  y: number;
}

interface CursorCue {
  key: number;
  index: number;
  attempt: number;
  from: Point;
  to: Point;
  /** Autopilot's glide, which clicks when it lands. */
  auto: boolean;
}

/** Where autopilot is on the current step. */
type AutoStage = 'demo' | 'waiting' | 'confirm' | 'blocked' | 'fallback';

const BOARD_WAIT_MS = 2000;
/** How long a teacher's toggle or choice has to show the recorded value. */
const VALUE_SETTLE_MS = 600;
/** Pause after the last keystroke before a matching type step moves on. */
const TYPE_SETTLE_MS = 500;
/** Allows for clock skew between this device and the server's createdAt stamps. */
const RUN_CLOCK_SLACK_MS = 5000;
/** How far a widget has to move, or its size change, for a drag or resize step to count. */
const MOVE_MIN_PX = 24;
/** How long a step's "Done" shows before the tour moves on by itself. */
const DONE_PAUSE_MS = 1200;
// A repeat click this soon after the last step's click is a double-click, not a new step.
const DOUBLE_CLICK_MS = 500;
/** While the step's control is away, an open menu stays reachable so hovering its row can bring a side menu back. */
const openMenusHole = (): {
  x: number;
  y: number;
  width: number;
  height: number;
} | null => {
  const [first, ...rest] = openPopupBoxes();
  if (!first) return null;
  // Only menus beside the first one, so a popover across the screen doesn't open up everything between.
  const box = withNearbyPopups(first, rest);
  return { x: box.x, y: box.y, width: box.w, height: box.h };
};

/** How long a hover-opened side menu stays open before its step counts as done. */
const HOVER_OPEN_SETTLE_MS = 300;

/** A row inside an open menu whose side menu opens on hover. */
const isHoverMenuOpener = (el: Element): boolean =>
  el.getAttribute('role') === 'menuitem' &&
  el.getAttribute('aria-haspopup') === 'menu' &&
  el.hasAttribute('aria-expanded');

/** How often a step re-applies its anchor's prerequisite while the anchor is missing. */
const PREREQ_RETRY_MS = 400;
// A board switch this soon after a step's click is that step's own navigation.
const FOLLOW_BOARD_MS = 3000;
/** A new board waits on its first save before the app opens it, so a Create step follows for longer. */
const FOLLOW_CREATE_MS = 20_000;
const CALLOUT_WIDTH = 320;
/** Lets a scrolled or opened control settle before its picture is taken. */
const SNAPSHOT_SETTLE_MS = 300;

/** A plain step's centred card reads wider than a pointing callout. */
const PLAIN_WIDTH = 400;
/** The 480px mini-player plus the callout's padding. */
const PREVIEW_WIDTH = 512;
const PLAIN_SLIDE_SKIP: ReadonlySet<string> = new Set([
  'question',
  'audio',
  'video',
]);
const VIEWPORT_GUTTER = 16;

/** The widget whose settings drawer holds `el`, if it sits in one. */
const drawerWidgetOf = (el: Element | null): string | null =>
  el
    ?.closest('[data-tour="settings.root"]')
    ?.getAttribute('data-tour-widget') ?? null;

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

// Native controls whose browser popup closes when they lose focus.
const NATIVE_POPUP =
  'select, input[type="color"], input[type="date"], input[type="time"], input[type="datetime-local"], input[type="month"], input[type="week"]';

/** Tracks the native dropdown or picker the teacher just pressed, until they choose or leave it. */
function watchNativePopups(onOpen: (el: HTMLElement | null) => void) {
  let open: HTMLElement | null = null;
  const set = (el: HTMLElement | null) => {
    open = el;
    onOpen(el);
  };
  const down = (e: Event) => {
    const el =
      e.target instanceof Element
        ? e.target.closest<HTMLElement>(NATIVE_POPUP)
        : null;
    set(el && !el.closest('[data-tour-ignore]') ? el : null);
  };
  const done = (e: Event) => {
    if (open && e.target === open) set(null);
  };
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('change', done, true);
  window.addEventListener('focusout', done, true);
  return () => {
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('change', done, true);
    window.removeEventListener('focusout', done, true);
  };
}

// The tour's own bar, tip and chip never count as the page moving.
const inTourUi = (el: Element) => el.closest('[data-tour-ignore]') !== null;

const readViewport = () =>
  typeof window === 'undefined'
    ? { w: 0, h: 0 }
    : { w: window.innerWidth, h: window.innerHeight };

/** The dock, Sidebar pill, FABs and open menus, which the callout keeps clear of. */
const tourObstacles = (inside?: Element | null) => [
  ...Array.from(document.querySelectorAll('[data-tour-obstacle]'))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })),
  ...openPopupBoxes(inside),
];

const SHAKE: Keyframe[] = [
  { transform: 'translateX(0)' },
  { transform: 'translateX(-8px)' },
  { transform: 'translateX(8px)' },
  { transform: 'translateX(-5px)' },
  { transform: 'translateX(5px)' },
  { transform: 'translateX(0)' },
];
// Reduced motion gets a still ring flash in place of the shake.
const FLASH: Keyframe[] = [
  { boxShadow: '0 0 0 0 rgb(255 255 255 / 0)' },
  { boxShadow: '0 0 0 4px rgb(255 255 255 / 0.85)' },
  { boxShadow: '0 0 0 0 rgb(255 255 255 / 0)' },
];

/** Claims keyed by type for widgets a reloaded run added that are still on the board. */
const claimsFromIds = (
  widgets: readonly { id: string; type: WidgetType }[],
  ids: readonly string[] = []
): TourWidgetClaims => {
  const claims: TourWidgetClaims = {};
  for (const w of widgets) {
    if (ids.includes(w.id) && !claims[w.type]) claims[w.type] = w.id;
  }
  return claims;
};

/** A step's index in the full run, counting the dropped steps (full-run indices, ascending) back in. */
function fullRunIndex(index: number, dropped: readonly number[] = []): number {
  let at = index;
  for (const d of dropped) if (d <= at) at++;
  return at;
}

/** Runs a Guided Learning set's live-tour steps against the real app. */
export const LiveTourRunner: React.FC = () => {
  const { t } = useTranslation();
  const { canAccessFeature, user, featurePermissions } = useAuth();
  const dashboard = useDashboard();
  const { activeDashboard, removeWidgets } = dashboard;
  const checkCondition = useTourConditions();
  const [tour, setTour] = useState<ActiveTour | null>(null);
  const showSparty = useShowSparty();
  // Set when a run reaches its last step, so the closing prompt can cheer.
  const [finished, setFinished] = useState(false);
  const [cheering, setCheering] = useState(false);
  // The set a Getting Started launch started; finishing it offers the next tour there.
  const chainRef = useRef<string | null>(null);
  // What the teacher had when the run began; Remove deletes only what the run made since (D11).
  const runStart = useRef<{
    at: number;
    boardId: string | null;
    boards: ReadonlySet<string>;
    collections: ReadonlySet<string>;
  } | null>(null);
  const [chainOffer, setChainOffer] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Counts step entries, so going Back to a step opens it afresh.
  const [visit, setVisit] = useState(0);
  // The editor's visit whose last step was just finished; the stage stops looking for its control.
  const [editEnd, setEditEnd] = useState<{
    visit: number;
    step: GuidedLearningStep;
  } | null>(null);
  const [box, setBox] = useState({ w: CALLOUT_WIDTH, h: 140 });
  // The bar's Autopilot switch; handsOn marks a teacher who turned it off this run.
  const [autoOn, setAutoOn] = useState(false);
  const [handsOn, setHandsOn] = useState(false);
  const [auto, setAuto] = useState<{ key: string; stage: AutoStage } | null>(
    null
  );
  const autoClicking = useRef(false);
  // The step key "Autopilot this step" was pressed on, so it runs with the switch off.
  const manualStep = useRef<string | null>(null);
  const autoWait = useRef<AbortController | null>(null);
  const [readAloud, setReadAloud] = useState(false);
  const [cue, setCue] = useState<CursorCue | null>(null);
  const cueSeq = useRef(0);
  const startingRef = useRef(false);
  const lastStepClickAt = useRef(0);
  // The row each wildcard step was answered with, so a replayed route reopens that row.
  const rowPicks = useRef<Record<string, string>>({});
  const [pickedRows, setPickedRows] = useState<Record<string, string>>({});
  const notePick = useEffectEvent((ref: string, el: Element) => {
    if (notePickedRow(rowPicks.current, ref, el))
      setPickedRows({ ...rowPicks.current });
  });
  const lastStepCreated = useRef(false);
  const reducedMotion = usePrefersReducedMotion();
  const [resumeOffer, setResumeOffer] = useState<SavedTour | null>(
    readSavedTour
  );
  const calloutRef = useRef<HTMLDivElement | null>(null);
  const runLog = useRef<TourRunLog | null>(null);

  // Async setup reads the newest dashboard actions, not the ones captured when it started.
  const latest = useRef({
    dashboard,
    canAccessFeature,
    t,
    uid: user?.uid,
    featurePermissions,
    checkCondition,
  });
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  latest.current = {
    dashboard,
    canAccessFeature,
    t,
    uid: user?.uid,
    featurePermissions,
    checkCondition,
  };

  // Steps of this run that self-heal already tried.
  const healTried = useRef(new Set<number>());
  // Steps whose Take me back was used; it walks the route once per step (P5).
  const takeBackUsed = useRef(new Set<number>());

  // Edit mode: the board editor's draft, with its selection driving playback.
  const editTarget = useTourEditTarget();
  const [ffTarget, setFfTarget] = useState<number | null>(null);
  const editHandled = useRef<{ selected: number; replay: number } | null>(null);
  // Unsaved edits play as soon as they are made.
  if (tour?.edit && editTarget && editTarget.set !== tour.set) {
    setTour({
      ...tour,
      set: editTarget.set,
      steps: liveTourStepsOf(editTarget.set),
    });
  }
  // A saved starting board's widgets join the stage's slots.
  const [adoptedN, setAdoptedN] = useState(0);
  const adopt = tour?.edit ? editTarget?.adopt : undefined;
  if (adopt && adopt.n !== adoptedN && tour) {
    setAdoptedN(adopt.n);
    setTour({ ...tour, slots: { ...tour.slots, ...adopt.slots } });
  }
  // Recording, picking a control or a paused stage: the tour stands aside.
  const standAside =
    !!tour?.edit &&
    !!editTarget &&
    (!!editTarget.recording || !!editTarget.picking || !!editTarget.paused);
  if (
    ffTarget !== null &&
    tour?.phase === 'running' &&
    (!tour.edit || tour.index >= ffTarget)
  ) {
    setFfTarget(null);
  }
  // Fast-forward: earlier steps play themselves with no lead time or cursor glide.
  const jumping =
    !!tour?.edit &&
    tour.phase === 'running' &&
    ffTarget !== null &&
    tour.index < ffTarget;

  const widgets = activeDashboard?.widgets ?? [];
  const onTourBoard = !!tour && activeDashboard?.id === tour.boardId;
  if (tour && onTourBoard) {
    const claims = claimTourWidgets(
      widgets,
      tour.beforeIds,
      tour.addedTypes,
      tour.claims
    );
    const setupIds = new Set(Object.values(claims));
    const spawned = claimSpawns(
      widgets.filter((w) => !setupIds.has(w.id)),
      tour.spawnWatch,
      tour.slots
    );
    // Unsaved widgets the app opened mid-tour join the Keep/Remove list.
    const opened = widgets
      .filter(
        (w) =>
          w.transient &&
          !tour.beforeIds.has(w.id) &&
          !tour.tourIds.includes(w.id)
      )
      .map((w) => w.id);
    if (
      claims !== tour.claims ||
      spawned.bound.length > 0 ||
      opened.length > 0
    ) {
      const moved = { ...tour.moved };
      for (const layout of spawned.bound) moved[layout.slot] = layout;
      setTour({
        ...tour,
        claims,
        slots: spawned.slots,
        moved,
        spawnWatch: spawned.watches,
        ...(opened.length > 0 ? { tourIds: [...tour.tourIds, ...opened] } : {}),
      });
    }
  }
  // Saved widgets from a tour without layouts; Remove deletes these.
  const legacyAdded =
    tour && onTourBoard ? tourWidgetIds(widgets, tour.claims) : [];
  const tourAdded = tour
    ? widgets.filter((w) => w.transient && tour.tourIds.includes(w.id))
    : [];
  const added = [...legacyAdded, ...tourAdded.map((w) => w.id)];
  const tourIdsRef = useRef<string[]>([]);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  tourIdsRef.current = tour?.tourIds ?? [];

  // Temporary layouts live in the canvas store only while a step is showing.
  const overrides =
    tour?.phase === 'running'
      ? tourLayoutOverridesAt(tour.steps, tour.index, tour.slots, tour.moved)
      : null;
  // A paused stage lets the admin drag the tour's own widgets.
  if (overrides && tour?.edit && editTarget?.paused) {
    for (const w of widgets) if (w.transient) overrides.delete(w.id);
  }
  const overridesKey = overrides ? JSON.stringify([...overrides]) : '';
  const overridesRef = useRef(overrides);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  overridesRef.current = overrides;
  useEffect(() => {
    if (overridesRef.current) setTourLayoutOverrides(overridesRef.current);
    else clearTourLayoutOverrides();
  }, [overridesKey]);

  // The teacher's widgets stay off the stage through teardown; any ending brings them back.
  const hiddenIds =
    tour?.phase === 'running' || tour?.phase === 'teardown' ? tour.hidden : [];
  const hiddenKey = hiddenIds.join(',');
  useEffect(() => {
    if (hiddenKey) setTourHidden(hiddenKey.split(','));
    else clearTourHidden();
  }, [hiddenKey]);

  // The app's own addWidget makes unsaved tour widgets while a cleared-stage tour runs.
  const transientSpawns = tour?.phase === 'running' && !!tour.clearStage;
  useEffect(() => {
    latest.current.dashboard.setTourTransientSpawns?.(transientSpawns);
  }, [transientSpawns]);

  // Undo for each prerequisite a step set up, run when the tour ends.
  const prereqUndos = useRef(new Map<string, () => void>());
  const undoPrerequisites = useCallback(() => {
    const undos = [...prereqUndos.current.values()];
    prereqUndos.current.clear();
    undos.forEach((undo) => undo());
  }, []);

  // Every tour starts at 100% zoom with annotation and settings drawers closed, put back at the end (C1).
  useTourFrameHold(() => {
    const d = latest.current.dashboard;
    const boardId = d.activeDashboard?.id;
    const zoom = d.zoom;
    const annotating = d.annotationActive;
    const flipped = (d.activeDashboard?.widgets ?? [])
      .filter((w) => w.flipped)
      .map((w) => w.id);
    if (zoom !== 1) d.setZoom(1);
    if (annotating) d.closeAnnotation();
    for (const id of flipped) d.updateWidget(id, { flipped: false });
    return () => {
      const now = latest.current.dashboard;
      // A board switch already reset zoom and annotation.
      if (!boardId || now.activeDashboard?.id !== boardId) return;
      if (zoom !== 1) now.setZoom(zoom);
      if (annotating) now.openAnnotation();
      const onBoard = new Set(now.activeDashboard.widgets.map((w) => w.id));
      for (const id of flipped)
        if (onBoard.has(id)) now.updateWidget(id, { flipped: true });
    };
  });

  // Unmounting mid-tour leaves the board as it was.
  useEffect(
    () => () => {
      latest.current.dashboard.setTourTransientSpawns?.(false);
      latest.current.dashboard.discardTourWidgets?.(tourIdsRef.current);
      endTourSandbox();
      clearTourLayoutOverrides();
      clearTourWidgetPatches();
      clearTourHidden();
      undoPrerequisites();
      endTourFrame();
    },
    [undoPrerequisites]
  );

  // A running tour survives a reload as {setId, index, addedIds}.
  const saved: SavedTour | null =
    tour?.phase === 'running' && !tour.edit
      ? {
          setId: tour.set.id,
          // A reload rebuilds the full step list, so the dropped steps count again.
          index: fullRunIndex(tour.index, tour.dropped),
          ...(tour.steps[tour.index]?.id
            ? { stepId: tour.steps[tour.index].id }
            : {}),
          // Unsaved tour widgets do not survive a reload, so only saved ones are listed.
          addedIds: legacyAdded,
          ...(tour.draft ? { draft: true } : {}),
        }
      : null;
  const savedKey = saved ? JSON.stringify(saved) : null;
  const savedRun = useRef(saved);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  savedRun.current = saved;
  const wroteSaved = useRef(false);
  const ended = tour === null;
  useEffect(() => {
    if (savedKey && savedRun.current) {
      writeSavedTour(savedRun.current);
      wroteSaved.current = true;
    } else if (ended && wroteSaved.current) {
      clearSavedTour();
      wroteSaved.current = false;
    }
  }, [savedKey, ended]);
  const step =
    tour?.phase === 'running' ? (tour.steps[tour.index] ?? null) : null;
  // A draft edit swaps the step objects, so any change to the steps searches again.
  const editAtEnd =
    !!tour?.edit &&
    tour.phase === 'running' &&
    editEnd?.visit === visit &&
    editEnd.step === step &&
    tour.index + 1 === tour.steps.length;
  const anchor = useAnchorElement(
    editAtEnd ? null : (step?.tour ?? null),
    { widgetIds: added, slots: tour?.slots, picks: pickedRows },
    attempt
  );

  // A step aimed at the dock lifts the dock above the dim.
  const liftEl =
    anchor.status === 'found'
      ? (anchor.element?.closest<HTMLElement>('[data-role="dock"]') ?? null)
      : null;
  // eslint-disable-next-line react-hooks/immutability -- lifts a DOM element's z-index and restores it on cleanup
  useEffect(() => {
    if (!liftEl) return;
    const prev = liftEl.style.zIndex;
    liftEl.style.zIndex = String(Z_INDEX.tourLift);
    return () => {
      liftEl.style.zIndex = prev;
    };
  }, [liftEl]);

  const binding = step?.tour ?? null;

  const rect = anchor.status === 'found' ? anchor.rect : null;
  const bare = rect
    ? { x: rect.x, y: rect.y, w: rect.width, h: rect.height }
    : null;
  // A checkbox in a menu is lit and clickable with its label, so a click on the name counts.
  const target =
    bare && tour && anchor.element && isInPopup(anchor.element)
      ? withLabel(bare, anchor.element)
      : bare;
  // A menu the step's control opened is lit along with it; a menu the control sits in is not.
  const spot = target
    ? withNearbyPopups(target, tour ? openPopupBoxes(anchor.element, true) : [])
    : null;
  // The tip still keeps clear of the whole menu the control sits in.
  const tipTarget =
    target && tour
      ? withNearbyPopups(target, openPopupBoxes(anchor.element))
      : spot;
  // Settle, tick, glide, tip on a paced run (P1); editor and test runs keep their own pace.
  const paced = tour?.phase === 'running' && !tour.edit && !tour.test;
  const rhythm = useStepRhythm({
    enabled: paced,
    reducedMotion,
    stepKey: `${tour?.index ?? 0}:${visit}`,
    rect: spot && { x: spot.x, y: spot.y, width: spot.w, height: spot.h },
    ignore: inTourUi,
    immediate: true,
  });
  const rhythmAct = rhythm.act;

  // The editor pictures the step it stops on when it has no current picture or a Retake was asked.
  const [shotIds, setShotIds] = useState<ReadonlySet<string>>(() => new Set());
  const editRetake =
    tour?.edit && step && editTarget?.retake?.stepId === step.id
      ? editTarget.retake.n
      : 0;
  const shotKey =
    step && binding ? `${step.id}:${binding.anchor}:${editRetake}` : '';
  const snapStepId =
    tour?.phase === 'running' &&
    (tour.edit || tour.test) &&
    !standAside &&
    !jumping &&
    step &&
    binding &&
    binding.anchor !== WHOLE_BOARD_ANCHOR &&
    anchor.status === 'found' &&
    !shotIds.has(shotKey) &&
    (tour.test || editRetake > 0 || !hasStepSlide(step))
      ? step.id
      : null;
  const snapElement = snapStepId ? anchor.element : null;
  const testShot = !!tour?.test;
  const snapIndex = tour?.index ?? 0;
  useEffect(() => {
    if (!snapStepId || !snapElement || !binding) return;
    let live = true;
    const markShot = () => setShotIds((prev) => new Set(prev).add(shotKey));
    const people = (latest.current.dashboard.rosters ?? []).flatMap(
      (r) => r.students
    );
    const timer = window.setTimeout(() => {
      void import('./stepSnapshot')
        .then((m) => m.captureStepSnapshot(snapElement, people))
        .then(async (shot) => {
          if (!live) return;
          if (testShot) {
            if (shot) reportTestStep(await testPicture(snapIndex, shot.frame));
            markShot();
            return;
          }
          if (!shot) return;
          reportTourEditShot({
            stepId: snapStepId,
            tour: binding,
            frame: shot.frame,
            placement: shot.placement,
          });
          markShot();
        })
        .catch((err: unknown) => {
          console.warn('Live tour step picture failed', err);
          // A test run moves on without the picture rather than waiting forever.
          if (live && testShot) markShot();
        });
    }, SNAPSHOT_SETTLE_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [snapStepId, snapElement, binding, shotKey, testShot, snapIndex]);
  const anchorScope = {
    widgetIds: added,
    slots: tour?.slots,
    picks: pickedRows,
  };
  const onStage = hiddenIds.length
    ? widgets.filter((w) => !hiddenIds.includes(w.id))
    : widgets;
  const stepWidgetId = binding
    ? prerequisiteWidgetId(binding, onStage, anchorScope)
    : null;

  // The anchor's widget comes to the front for the step, and restored widgets show; neither is saved.
  const foundWidgetId =
    anchor.status === 'found'
      ? (anchor.element
          ?.closest('[data-tour-widget]')
          ?.getAttribute('data-tour-widget') ?? null)
      : null;
  const raiseId = foundWidgetId ?? stepWidgetId;
  const patches = new Map<string, TourWidgetPatch>();
  if (tour?.phase === 'running') {
    for (const id of tour.restored) patches.set(id, { restored: true });
    const raised = raiseId ? widgets.find((w) => w.id === raiseId) : undefined;
    const top = Math.max(
      0,
      ...widgets.filter((w) => w.id !== raiseId).map((w) => w.z ?? 0)
    );
    if (raised && (raised.z ?? 0) <= top) {
      patches.set(raised.id, { ...patches.get(raised.id), z: top + 1 });
    }
  }
  const patchesKey = JSON.stringify([...patches]);
  const patchesRef = useRef(patches);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  patchesRef.current = patches;
  useEffect(() => {
    if (patchesRef.current.size > 0) setTourWidgetPatches(patchesRef.current);
    else clearTourWidgetPatches();
  }, [patchesKey]);

  const satisfy = useEffectEvent(() => {
    if (!binding) return;
    // Undo runs at teardown, so each check reads the newest dashboard, not this one.
    const d = () => latest.current.dashboard;
    const onBoard = (id: string) =>
      d().activeDashboard?.widgets.find((w) => w.id === id);
    const undos = satisfyPrerequisite({
      binding,
      scope: anchorScope,
      widgetId: stepWidgetId,
      isMinimized: (id) => !!onBoard(id)?.minimized,
      isSelected: (id) => d().selectedWidgetId === id,
      select: (id) => d().setSelectedWidgetId(id),
      restore: (id) =>
        setTour((t) =>
          t && !t.restored.includes(id)
            ? { ...t, restored: [...t.restored, id] }
            : t
        ),
      isSettingsOpen: (id) => !!onBoard(id)?.flipped,
      setSettingsOpen: (id, open) => {
        if (open) markSettingsOpenedLocally(id);
        d().updateWidget(id, { flipped: open });
      },
      fieldTab: fieldSettingsTab,
    });
    for (const undo of undos) {
      if (!prereqUndos.current.has(undo.key)) {
        prereqUndos.current.set(undo.key, undo.undo);
      }
    }
  });
  // A drawer the tour opened stays open across its widget's drawer steps and closes on a step aimed elsewhere.
  const drawerWidgetId =
    binding && anchorPrerequisite(binding.anchor) === 'settings-open'
      ? stepWidgetId
      : null;
  const leavesDrawer = !!binding && tour?.phase === 'running';
  const drawerStep = tour?.index ?? 0;
  // An anchor without `requires` that still sits in an open drawer keeps that drawer.
  const anchorSettled =
    anchor.status === 'found' || anchor.status === 'missing';
  const holdingDrawerId =
    anchor.status === 'found' ? drawerWidgetOf(anchor.element) : null;
  const latestScope = useRef(anchorScope);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  latestScope.current = anchorScope;
  useEffect(() => {
    if (!leavesDrawer || !binding) return;
    let holder = drawerWidgetId ?? holdingDrawerId;
    if (!holder && !anchorSettled) {
      const now = findTourAnchor(binding, latestScope.current);
      // Not on screen yet: decide once the search settles.
      if (!now) return;
      holder = drawerWidgetOf(now);
    }
    const keep = holder ? settingsUndoKey(holder) : null;
    for (const [key, undo] of prereqUndos.current) {
      if (key.startsWith(settingsUndoKey('')) && key !== keep) {
        prereqUndos.current.delete(key);
        undo();
      }
    }
  }, [
    leavesDrawer,
    binding,
    drawerWidgetId,
    holdingDrawerId,
    anchorSettled,
    drawerStep,
  ]);
  // Sets up what the anchor needs before and while it is searched for.
  // Once the anchor has shown, a teacher who undoes the setup is not overridden until Retry.
  const prereqStep = tour?.index ?? 0;
  const prereqKey = `${prereqStep}:${attempt}`;
  const [prereqDone, setPrereqDone] = useState<string | null>(null);
  // Missing also ends the retries, so a step that never resolves stops fighting the teacher.
  const prereqSettled =
    anchor.status === 'found' || anchor.status === 'missing';
  if (prereqSettled && prereqDone !== prereqKey) {
    setPrereqDone(prereqKey);
  }
  const needsPrereq =
    tour?.phase === 'running' &&
    !!binding &&
    !handsOn &&
    !standAside &&
    !prereqSettled &&
    prereqDone !== prereqKey;
  useEffect(() => {
    if (!needsPrereq) return;
    satisfy();
    const id = setInterval(() => satisfy(), PREREQ_RETRY_MS);
    return () => clearInterval(id);
  }, [needsPrereq, prereqStep, attempt]);

  const runSetup = (
    rawSet: GuidedLearningSet,
    rawSteps: GuidedLearningStep[],
    from = 0,
    opts: LaunchOptions = {}
  ) => {
    const { dashboard: d } = latest.current;
    // Without recorded layouts, the tour arranges its own widgets (D10).
    const { set, steps } =
      !opts.edit && needsAutoStage(rawSet)
        ? stageTour(rawSet, rawSteps)
        : { set: rawSet, steps: rawSteps };
    healTried.current.clear();
    takeBackUsed.current.clear();
    rowPicks.current = {};
    setPickedRows({});
    const v2 = opts.edit
      ? !!getTourEdit()?.v2
      : latest.current.canAccessFeature('live-tour-editing-v2');
    const materials = set.tourSetup?.materials ?? [];
    // Editor runs, and teacher runs of a tour with materials, never write real items.
    const sandboxed = v2 && (!!opts.edit || materials.length > 0);
    if (sandboxed) {
      startTourSandbox();
      seedTourMaterials(materials, { edit: !!opts.edit, picks: opts.picks });
    } else endTourSandbox();
    // A run that starts mid-tour starts from that step's saved board.
    const start =
      opts.start ?? (v2 && from > 0 ? steps[from]?.tour?.start : undefined);
    const planSet: GuidedLearningSet = start
      ? {
          ...set,
          tourSetup: {
            ...set.tourSetup,
            widgets: [...new Set(start.layouts.map((l) => l.type))],
            layouts: start.layouts,
          },
        }
      : set;
    // Keep or Remove and following a run's own boards are Getting Started behaviour.
    runStart.current = opts.edit
      ? null
      : {
          at: Date.now(),
          boardId: d.activeDashboard?.id ?? null,
          boards: new Set(d.dashboards.map((b) => b.id)),
          collections: new Set(d.collectionsApi.collections.map((c) => c.id)),
        };
    const current = d.activeDashboard?.widgets ?? [];
    const claims = claimsFromIds(current, opts.claimIds);
    const beforeIds = new Set(current.map((w) => w.id));
    const tourIds: string[] = [];
    const slots: Record<number, string> = {};
    const moved: Record<number, TourWidgetLayout> = {};
    let missing: WidgetType[] = [];
    // A cleared stage hides the teacher's widgets and always adds fresh tour widgets.
    const clearStage = !set.tourSetup?.useTeacherBoard && !!d.addTourWidget;
    const hidden = clearStage
      ? current.filter((w) => !w.transient).map((w) => w.id)
      : [];
    if (clearStage) setTourHidden(hidden);
    if ((clearStage || planSet.tourSetup?.layouts?.length) && d.addTourWidget) {
      // Recorded layouts: unsaved tour widgets, and the teacher's own moved for now.
      const plan = planTourSetup(planSet, steps, clearStage ? [] : current);
      for (const { layout, widgetId } of plan.bind) {
        slots[layout.slot] = widgetId;
        moved[layout.slot] = layout;
      }
      for (const layout of plan.add) {
        const { slot: _slot, type, ...place } = layout;
        const id = d.addTourWidget(type, place);
        if (id) {
          slots[layout.slot] = id;
          tourIds.push(id);
        }
      }
      for (const type of plan.addTypes) {
        const id = d.addTourWidget(type);
        if (id) tourIds.push(id);
      }
    } else {
      missing = missingSetupWidgets(set, current);
      missing.forEach((type) => d.addWidget(type));
    }
    const index = Math.min(Math.max(from, 0), steps.length - 1);
    runLog.current?.end({ done: false });
    // Studio test runs of a draft are not field data.
    const uid = latest.current.uid;
    runLog.current =
      uid && !opts.draft && !opts.edit
        ? startTourRunLog(set.id, uid, { v: set.updatedAt, furthest: index })
        : null;
    setAttempt(0);
    // A new run opens its first step afresh, never with the last run's "done at open".
    setVisit((n) => n + 1);
    setAutoOn(
      !opts.edit &&
        (!!opts.test ||
          set.mode === 'guided' ||
          set.tourSetup?.autopilot === true)
    );
    setHandsOn(false);
    setAuto(null);
    setCue(null);
    setTour({
      set,
      steps,
      phase: 'running',
      index,
      boardId: d.activeDashboard?.id,
      beforeIds,
      addedTypes: missing,
      claims,
      tourIds,
      slots,
      moved,
      spawnWatch: watchSpawn({ steps, slots, spawnWatch: [] }, index, [
        ...beforeIds,
        ...tourIds,
      ]),
      restored: [],
      policy: resolveTourAutopilotPolicy(latest.current.featurePermissions),
      hidden,
      clearStage,
      draft: opts.draft,
      edit: opts.edit,
      v2,
      sandboxed,
      picks: opts.picks,
      test: opts.test,
    });
  };

  // Welcome first, then a practice board if this one is view-only, then setup.
  const begin = (
    set: GuidedLearningSet,
    steps: GuidedLearningStep[],
    from: number,
    phase: 'welcome' | null = null,
    opts: LaunchOptions = {}
  ) => {
    const pending = (p: Phase): ActiveTour => ({
      set,
      steps,
      phase: p,
      index: from,
      beforeIds: new Set(),
      addedTypes: [],
      claims: {},
      ...EMPTY_LAYER,
      policy: DEFAULT_TOUR_AUTOPILOT_POLICY,
      draft: opts.draft,
      edit: opts.edit,
      picks: opts.picks,
      test: opts.test,
    });
    setCheering(false);
    setFinished(false);
    // The fixed starting frame comes before the welcome card and staging.
    startTourFrame({
      dockItemTypes: tourClickedTypes(steps, 'dock.item'),
      quickAccess: tourQuickAccess(steps),
    });
    const asksPicks =
      !opts.edit &&
      !opts.test &&
      !opts.picks &&
      latest.current.canAccessFeature('live-tour-editing-v2') &&
      (set.tourSetup?.materials ?? []).some((m) => m.source === 'teacher');
    if (phase === 'welcome') setTour(pending('welcome'));
    else if (asksPicks) setTour(pending('materials'));
    else if (latest.current.dashboard.isActiveBoardReadOnly)
      setTour(pending('practice-offer'));
    else runSetup(set, steps, from, opts);
  };
  const beginRef = useRef(begin);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  beginRef.current = begin;

  const launch = (req: TourStartRequest, opts: LaunchOptions = {}) => {
    const { dashboard: d, t: tr } = latest.current;
    if (!req?.setId || startingRef.current || isTourRunning()) return;
    startingRef.current = true;
    setResumeOffer(null);
    setChainOffer(null);
    chainRef.current = req.chain === 'getting-started' ? req.setId : null;
    // A failed launch drops any saved run, so it does not come back later.
    const launchFailed = () => {
      clearSavedTour();
      d.addToast(tr('tours.unavailable'), 'error');
    };
    void (async () => {
      try {
        const played = import.meta.env.DEV ? takePlayTour(req.setId) : null;
        const test =
          import.meta.env.DEV && !played ? takeTestTour(req.setId) : null;
        const set =
          played ??
          test ??
          (req.draft
            ? await loadBuildingSet(req.setId)
            : await loadRunnableTour(req.setId));
        // Widgets that need students start on the board's class: the first one, or a made-up one.
        if (test && !d.activeDashboard?.defaultRosterId) {
          d.updateDashboard({
            defaultRosterId:
              d.rosters.find((r) => r.students.length > 0)?.id ??
              (await d.addRoster(SAMPLE_CLASS_NAME, sampleStudents())),
          });
        }
        // Steps that can't apply to this teacher drop out; a test run plays them all.
        const steps = set
          ? liveTourStepsOf(
              set,
              test ? undefined : latest.current.checkCondition
            )
          : [];
        if (!set || steps.length === 0) {
          launchFailed();
          return;
        }
        // The welcome opens a tour from the start, not a run from a chosen step.
        const from = req.fromStepId
          ? resumeIndex(steps, {
              index: req.fromStep ?? 0,
              stepId: req.fromStepId,
            })
          : (req.fromStep ?? 0);
        beginRef.current(
          set,
          steps,
          from,
          from === 0 && !opts.skipWelcome && !test && tourWelcome(set) !== null
            ? 'welcome'
            : null,
          {
            ...opts,
            draft: req.draft,
            test: !!test,
          }
        );
      } catch (err) {
        console.error('LiveTourRunner: could not load tour', err);
        launchFailed();
      } finally {
        startingRef.current = false;
      }
    })();
  };
  const launchRef = useRef(launch);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  launchRef.current = launch;

  useEffect(() => installTestRunHook(), []);

  useEffect(() => {
    const onStart = (e: Event) =>
      launchRef.current((e as CustomEvent<TourStartRequest>).detail);
    window.addEventListener(TOUR_START_EVENT, onStart);
    return () => window.removeEventListener(TOUR_START_EVENT, onStart);
  }, []);

  const resumeTour = () => {
    if (!resumeOffer) return;
    const { setId, index, stepId, addedIds, draft } = resumeOffer;
    launch(
      { setId, fromStep: index, fromStepId: stepId, draft },
      { claimIds: addedIds, skipWelcome: true }
    );
  };
  const dismissResume = (removeAdded: boolean) => {
    if (!resumeOffer) return;
    if (removeAdded) {
      const onBoard = new Set(
        (latest.current.dashboard.activeDashboard?.widgets ?? []).map(
          (w) => w.id
        )
      );
      const ids = resumeOffer.addedIds.filter((id) => onBoard.has(id));
      if (ids.length > 0) removeWidgets(ids);
    }
    clearSavedTour();
    setResumeOffer(null);
  };

  // Keep saves the tour's widgets; every other ending discards them.
  const endTour = (keep = false) => {
    if (tour?.edit) clearTourEdit();
    setShotIds(new Set());
    if (tour) {
      const d = latest.current.dashboard;
      if (keep) d.commitTourWidgets?.(tour.tourIds);
      else d.discardTourWidgets?.(tour.tourIds);
    }
    undoPrerequisites();
    endTourSandbox();
    endTourFrame();
    chainRef.current = null;
    runStart.current = null;
    setTour(null);
  };

  // Leaving before the run starts also drops a resumed run's saved state.
  const abandon = () => {
    clearSavedTour();
    endTour();
  };

  const startOnPracticeBoard = async () => {
    if (!tour) return;
    const { set, steps, index, draft, edit, picks } = tour;
    const id = await latest.current.dashboard.createNewDashboard(
      latest.current.t('tours.practiceBoardName')
    );
    if (!id) {
      abandon();
      return;
    }
    const deadline = performance.now() + BOARD_WAIT_MS;
    while (
      latest.current.dashboard.activeDashboard?.id !== id &&
      performance.now() < deadline
    ) {
      await nextFrame();
    }
    if (latest.current.dashboard.activeDashboard?.id !== id) {
      latest.current.dashboard.addToast(
        latest.current.t('tours.practiceFailed'),
        'error'
      );
      abandon();
      return;
    }
    runSetup(set, steps, index, { draft, edit, picks });
  };

  // A step left while its anchor was still missing counts as a field miss.
  const noteMiss = () => {
    if (step?.tour && anchor.status === 'missing' && !doneNow)
      runLog.current?.miss(step.id);
  };

  const finish = (done = false) => {
    if (!tour) return;
    if (tour.test) endTestRun(done);
    if (tour.phase === 'running') {
      noteMiss();
      runLog.current?.end(done ? { done } : { done, exit: tour.index });
      runLog.current = null;
      const { uid } = latest.current;
      if (done && uid && !tour.draft && !tour.edit && !tour.test) {
        void recordTourFinished(uid, tour.set.id);
      }
      if (
        done &&
        chainRef.current === tour.set.id &&
        !tour.draft &&
        !tour.edit &&
        !tour.test
      ) {
        setChainOffer(tour.set.id);
      }
    }
    setFinished(done);
    // Items the tour made or loaded are offered to keep before anything is torn down.
    if (
      tour.phase === 'running' &&
      tour.sandboxed &&
      !tour.edit &&
      keepableSandboxItems().length > 0
    ) {
      setTour({ ...tour, phase: 'keep' });
      return;
    }
    closeOut(done);
  };

  // The boards prompt, then the widget prompt, or the end, after any keep prompt.
  const closeOut = (done: boolean, boardsAsked = false) => {
    if (!tour) return;
    if (!boardsAsked && !tour.test) {
      const made = runMade();
      if (made.total > 0) {
        setTour({ ...tour, phase: 'boards', made });
        return;
      }
    }
    if (added.length > 0) {
      setTour({ ...tour, phase: 'teardown' });
      return;
    }
    endTour();
    if (done && showSparty) setCheering(true);
  };

  // Boards and collections this run made; never one shared with the teacher meanwhile.
  const runMade = () => {
    const start = runStart.current;
    const d = latest.current.dashboard;
    if (!start) return { boards: [], collections: [], total: 0 };
    const madeNow = (createdAt: number) =>
      createdAt >= start.at - RUN_CLOCK_SLACK_MS;
    const collections = d.collectionsApi.collections.filter(
      (c) =>
        !start.collections.has(c.id) &&
        !c.linkedCollectionId &&
        madeNow(c.createdAt)
    );
    const shared = new Set(
      d.collectionsApi.collections
        .filter((c) => c.linkedCollectionId)
        .map((c) => c.id)
    );
    const boards = d.dashboards.filter(
      (b) =>
        !start.boards.has(b.id) &&
        madeNow(b.createdAt) &&
        !(b.collectionId && shared.has(b.collectionId))
    );
    return { boards, collections, total: boards.length + collections.length };
  };

  const [removingBoards, setRemovingBoards] = useState(false);
  const removeRunBoards = async () => {
    const start = runStart.current;
    const made = tour?.made ?? { boards: [], collections: [] };
    const d = latest.current.dashboard;
    setRemovingBoards(true);
    // Back to where the tour started before its own boards go.
    if (
      start?.boardId &&
      made.boards.some((b) => b.id === d.activeDashboard?.id)
    ) {
      d.loadDashboard(start.boardId);
    }
    // Boards first, so a collection's move-up never touches one being deleted; one failure doesn't stop the rest.
    const boardResults = await Promise.allSettled(
      made.boards.map((board) => d.deleteDashboard(board.id))
    );
    // Moving children up keeps a board the teacher filed in a new collection.
    const collectionResults = await Promise.allSettled(
      made.collections.map((collection) =>
        d.collectionsApi.deleteCollection(collection.id, 'move-to-parent')
      )
    );
    const failed = [...boardResults, ...collectionResults].filter(
      (r) => r.status === 'rejected'
    );
    if (failed.length > 0) {
      console.error('Live tour: could not remove boards', failed);
      d.addToast(latest.current.t('tours.removeBoardsFailed'), 'error');
    }
    setRemovingBoards(false);
    closeOut(finished, true);
  };

  const [keeping, setKeeping] = useState(false);
  const keepItems = async () => {
    setKeeping(true);
    let kept = 0;
    for (const item of keepableSandboxItems()) {
      try {
        if (await keepSandboxItem(item.kind, item.id)) kept += 1;
      } catch (err) {
        console.error('Live tour: could not keep item', err);
      }
    }
    setKeeping(false);
    const total = keepableSandboxItems().length;
    latest.current.dashboard.addToast(
      latest.current.t(kept === total ? 'tours.kept' : 'tours.keepFailed', {
        count: kept,
      }),
      kept === total ? 'success' : 'error'
    );
    closeOut(finished);
  };

  // `caught` is the skipped list a catch-up lands with; a step passed over is skipped, not missed.
  const goTo = (index: number, caught?: readonly string[]) => {
    if (!tour) return;
    autoWait.current?.abort();
    manualStep.current = null;
    setAuto(null);
    if (index >= tour.steps.length) {
      if (!tour.edit) finish(true);
      else {
        const last = tour.steps[tour.index];
        if (last) setEditEnd({ visit, step: last });
      }
      return;
    }
    if (caught === undefined) noteMiss();
    runLog.current?.update({ furthest: index });
    setAttempt(0);
    setVisit((n) => n + 1);
    const next = Math.max(index, 0);
    // The outline follows playback; a fast-forward already shows where it is heading.
    if (tour.edit && (ffTarget === null || next > ffTarget)) {
      editHandled.current = {
        selected: next,
        replay: editHandled.current?.replay ?? 0,
      };
      selectTourEditStep(next);
    }
    const boardIds = (
      latest.current.dashboard.activeDashboard?.widgets ?? []
    ).map((w) => w.id);
    const skipped =
      caught ??
      (tour.skipped ? enterRun(tour, tour.steps, next).skipped : undefined);
    setTour({
      ...tour,
      index: next,
      spawnWatch: watchSpawn(tour, next, boardIds),
      ...(skipped ? { skipped } : {}),
    });
  };

  const advanceRef = useRef(goTo);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  advanceRef.current = goTo;
  const stepIndex = tour?.index ?? 0;

  // Edit mode: rebuilds the stage, and the start effect below replays up to the selection.
  const resetEdit = () => {
    if (!tour) return;
    autoWait.current?.abort();
    autoClicking.current = false;
    setAuto(null);
    setCue(null);
    latest.current.dashboard.discardTourWidgets?.(tour.tourIds);
    undoPrerequisites();
    setFfTarget(null);
    setTour(null);
  };
  // Stops a fast-forward where it is; the outline selects that step.
  const stopJump = () => {
    if (!tour || !jumping) return;
    autoWait.current?.abort();
    autoClicking.current = false;
    setAuto(null);
    setFfTarget(null);
    editHandled.current = {
      selected: tour.index,
      replay: editHandled.current?.replay ?? 0,
    };
    selectTourEditStep(tour.index);
  };

  // The editor's draft plays from step 1 on a fresh stage, then fast-forwards to the selection.
  const editIdle =
    !!editTarget && editTarget.set.steps.length > 0 && tour === null;
  const startEdit = useEffectEvent(() => {
    const req = getTourEdit();
    if (!req || startingRef.current) return;
    const steps = liveTourStepsOf(req.set);
    if (steps.length === 0) return;
    const selected = Math.min(req.selected, steps.length - 1);
    editHandled.current = { selected, replay: req.replay };
    setResumeOffer(null);
    // v2 starts from the nearest saved board at or before the selection.
    const from = req.v2 ? checkpointAt(steps, selected) : 0;
    const start = from > 0 ? steps[from]?.tour?.start : undefined;
    beginRef.current(req.set, steps, from, null, {
      edit: true,
      ...(start ? { start } : {}),
    });
    setFfTarget(selected > from ? selected : null);
  });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts the editor stage once the board is idle
    if (editIdle) startEdit();
  }, [editIdle]);

  // Leaving the editor tears the stage down.
  const editEnded = !editTarget && !!tour?.edit;
  const endEdit = useEffectEvent(() => endTour());
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tears the stage down when the editor closes
    if (editEnded) endEdit();
  }, [editEnded]);

  // A later step fast-forwards from here; an earlier one, or a reorder, replays from step 1.
  const followEdit = useEffectEvent(() => {
    const req = getTourEdit();
    const handled = editHandled.current;
    if (!req || !handled || !tour?.edit || tour.phase !== 'running') return;
    if (req.selected === handled.selected && req.replay === handled.replay)
      return;
    editHandled.current = { selected: req.selected, replay: req.replay };
    if (req.replay === handled.replay && req.selected >= tour.index) {
      autoWait.current?.abort();
      autoClicking.current = false;
      manualStep.current = null;
      setAuto(null);
      setCue(null);
      setFfTarget(req.selected > tour.index ? req.selected : null);
      return;
    }
    resetEdit();
  });
  const editSelected = editTarget?.selected;
  const editReplay = editTarget?.replay;
  useEffect(() => {
    followEdit();
  }, [editSelected, editReplay]);

  // Record from here captures real clicks; the stage stays but the tour stands aside.
  const editRecording = standAside;
  // A step with a done fact waits for the real result; the editor and test runs can't produce one.
  const doneFact =
    tour?.phase === 'running' && !tour.edit && !tour.test
      ? step?.tour?.doneWhen
      : undefined;
  const doneNow = !!doneFact && checkCondition(doneFact) === true;
  // Already true when the step opened (a replay): it says so and offers Next instead of moving on.
  const [doneAtOpen, setDoneAtOpen] = useState<{
    visit: number;
    met: boolean;
  } | null>(null);
  if (doneFact && doneAtOpen?.visit !== visit) {
    setDoneAtOpen({ visit, met: doneNow });
  }
  const metAtOpen = !!doneFact && doneAtOpen?.visit === visit && doneAtOpen.met;
  const justDone = doneNow && !metAtOpen;
  useEffect(() => {
    if (!justDone) return;
    const index = stepIndex;
    const id = setTimeout(() => advanceRef.current(index + 1), DONE_PAUSE_MS);
    return () => clearTimeout(id);
  }, [justDone, stepIndex]);
  const acted = isActedStep(step?.tour) && !editRecording;
  const action = step?.tour?.action;
  const stepValue = step?.tour?.value;
  const stepCreates = isCreatesAnchor(step?.tour?.anchor ?? '');
  const stepAnchor = step?.tour?.anchor ?? '';
  const stepMatches = anchor.matches;
  // A click on the anchor advances once the app has handled it; typing and native selects advance on change.
  const advanceFrom = useEffectEvent((from: number) => {
    if (tour?.phase !== 'running' || tour.index !== from) return;
    if (!paced) {
      goTo(from + 1);
      return;
    }
    // Settle, tick, then move on; the step change glides (P1).
    const el = anchor.element;
    rhythmAct(
      () => (el?.isConnected ? el : null),
      () => advanceRef.current(from + 1),
      () => !el?.isConnected
    );
  });
  // A pending advance outlives the anchor re-search a click's own widget can cause.
  const clickWait = useRef<AbortController | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    clickWait.current = ctrl;
    return () => ctrl.abort();
  }, [stepIndex, ended]);
  useEffect(() => {
    const el = anchor.element;
    if (!el || !acted || !action || doneFact) return;
    // Drag and resize move on once the widget, let go, has moved or changed size enough to see.
    if (action === 'drag' || action === 'resize') {
      const box =
        action === 'drag'
          ? el
          : (el.closest<HTMLElement>('[data-draggable-window]') ?? el);
      let from: DOMRect | null = null;
      const onDown = () => {
        from = box.getBoundingClientRect();
      };
      const onUp = () => {
        const start = from;
        from = null;
        const signal = clickWait.current?.signal;
        if (!start || !signal || signal.aborted) return;
        const moved = () => {
          if (!box.isConnected) return false;
          const now = box.getBoundingClientRect();
          return action === 'drag'
            ? Math.hypot(now.x - start.x, now.y - start.y) >= MOVE_MIN_PX
            : Math.hypot(now.width - start.width, now.height - start.height) >=
                MOVE_MIN_PX;
        };
        void waitFor(moved, VALUE_SETTLE_MS, signal).then((ok) => {
          if (ok) advanceFrom(stepIndex);
        });
      };
      el.addEventListener('pointerdown', onDown, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
      return () => {
        el.removeEventListener('pointerdown', onDown, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onUp, true);
      };
    }
    const onChange =
      action === 'type' ||
      (action === 'select' &&
        (el instanceof HTMLSelectElement || !!el.querySelector('select')));
    const eventName = onChange ? 'change' : 'click';
    const binding = { action, value: stepValue };
    const onClick = (e: Event) => {
      // The second click of a double-click never finishes the step it just opened.
      if (
        e instanceof MouseEvent &&
        e.detail > 1 &&
        Date.now() - lastStepClickAt.current < DOUBLE_CLICK_MS
      )
        return;
      lastStepClickAt.current = Date.now();
      lastStepCreated.current = stepCreates;
      if (e.currentTarget instanceof Element)
        notePick(stepAnchor, e.currentTarget);
      // Autopilot's own click waits for the next anchor instead.
      if (autoClicking.current) return;
      const signal = clickWait.current?.signal;
      if (!signal || signal.aborted) return;
      // Toggle and select steps wait for the recorded value; a control that can't say counts any click.
      const met = () =>
        (action !== 'toggle' && action !== 'select') ||
        !el.isConnected ||
        stepValueMet(el, binding) !== false;
      requestAnimationFrame(() => {
        if (signal.aborted) return;
        if (met()) advanceFrom(stepIndex);
        else
          void waitFor(met, VALUE_SETTLE_MS, signal).then((ok) => {
            if (ok) advanceFrom(stepIndex);
          });
      });
    };
    // A wildcard step answers to a click on any of its rows.
    const targets = stepMatches?.length ? stepMatches : [el];
    for (const t of targets) t.addEventListener(eventName, onClick, true);
    // A type step with a recorded value also moves on once the field holds it, without a blur.
    const typed =
      action === 'type' && stepValue !== undefined && String(stepValue) !== '';
    let typing: ReturnType<typeof setTimeout> | undefined;
    const onInput = () => {
      clearTimeout(typing);
      if (autoClicking.current) return;
      typing = setTimeout(() => {
        const signal = clickWait.current?.signal;
        if (!signal || signal.aborted || !el.isConnected) return;
        if (stepValueMet(el, binding) === true) advanceFrom(stepIndex);
      }, TYPE_SETTLE_MS);
    };
    if (typed) el.addEventListener('input', onInput, true);
    // A menu row that opens its side menu on hover is done once the side menu shows, with no click.
    const sideOpeners =
      action === 'click' ? targets.filter(isHoverMenuOpener) : [];
    const isOpen = () =>
      sideOpeners.some((t) => t.getAttribute('aria-expanded') === 'true');
    let hovering: ReturnType<typeof setTimeout> | undefined;
    // A pointer passing over the row on its way elsewhere opens the side menu only for a moment.
    const onExpand = () => {
      clearTimeout(hovering);
      if (autoClicking.current || !isOpen()) return;
      hovering = setTimeout(() => {
        const signal = clickWait.current?.signal;
        if (signal && !signal.aborted && isOpen()) advanceFrom(stepIndex);
      }, HOVER_OPEN_SETTLE_MS);
    };
    const expanded = new MutationObserver(onExpand);
    for (const t of sideOpeners)
      expanded.observe(t, {
        attributes: true,
        attributeFilter: ['aria-expanded'],
      });
    // A side menu the teacher opened before this step began counts too.
    onExpand();
    return () => {
      clearTimeout(typing);
      clearTimeout(hovering);
      expanded.disconnect();
      for (const t of targets) t.removeEventListener(eventName, onClick, true);
      el.removeEventListener('input', onInput, true);
    };
  }, [
    anchor.element,
    acted,
    action,
    stepValue,
    stepIndex,
    doneFact,
    stepCreates,
    stepAnchor,
    stepMatches,
  ]);

  // The lit area spans every row, so a press between rows on some other control is held back.
  const holdOffRow = useEffectEvent((e: Event) => {
    const rows = anchor.matches;
    const box = anchor.status === 'found' ? anchor.rect : null;
    if (!rows || rows.length < 2 || !box || !(e instanceof MouseEvent)) return;
    const hit = e.target instanceof Element ? e.target : null;
    if (!hit || hit.closest('[data-tour-ignore]') || isInPopup(hit)) return;
    if (rows.some((r) => inRow(r, hit))) return;
    const { clientX: x, clientY: y } = e;
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return;
    e.preventDefault();
    e.stopPropagation();
  });
  const guardRows = (stepMatches?.length ?? 0) > 1;
  useEffect(() => {
    if (!guardRows) return;
    const types = ['pointerdown', 'mousedown', 'click'] as const;
    const on = (e: Event) => holdOffRow(e);
    types.forEach((t) => window.addEventListener(t, on, true));
    return () => types.forEach((t) => window.removeEventListener(t, on, true));
  }, [guardRows]);

  // Tour pacing (TOURS_10X.md P2): a learner who acts on a later step is caught up once the board settles.
  const lookahead =
    tour?.phase === 'running' && !tour.edit && !tour.test && !editRecording;
  const pendingCatch = useRef<{
    from: number;
    matched: number;
    el: Element;
    wait: SettleWait;
  } | null>(null);
  const landCatchUp = useEffectEvent(() => {
    const p = pendingCatch.current;
    pendingCatch.current = null;
    if (!p || tour?.phase !== 'running' || tour.index !== p.from) return;
    const run = catchUp(tour, tour.steps, p.matched);
    goTo(run.index, run.skipped);
  });
  const onAheadAct = useEffectEvent((e: Event) => {
    if (tour?.phase !== 'running' || autoClicking.current) return;
    const hit = e.target instanceof Element ? e.target : null;
    if (!hit || hit.closest('[data-tour-ignore]')) return;
    const inAnchor = (
      anchor.matches ?? (anchor.element ? [anchor.element] : [])
    ).some((m) => inRow(m, hit));
    // The current step's own listener handles its control, even when a later step reuses it.
    if (inAnchor && tour.steps[tour.index]?.tour?.action !== 'observe') return;
    // While a step is lit the dim swallows clicks outside its control and any menu beside it.
    if (anchor.status === 'found' && !inAnchor && !isInPopup(hit)) return;
    const kinds: readonly string[] =
      e.type === 'change' ? ['type', 'select'] : ['click', 'toggle', 'select'];
    const scope = {
      widgetIds: added,
      slots: tour.slots,
      picks: rowPicks.current,
    };
    const found: { el?: Element } = {};
    const matched = matchLookahead(tour.steps, tour.index, (s, i) => {
      const b = s.tour;
      if (!b || b.doneWhen || !kinds.includes(b.action)) return false;
      if (i === tour.index && anchor.status === 'found') return false;
      const at = findTourAnchors(b, scope).find((m) => m.contains(hit));
      if (!at) return false;
      found.el = at;
      return true;
    });
    const el = found.el;
    if (matched === null || !el) return;
    notePick(tour.steps[matched]?.tour?.anchor ?? '', el);
    const p = pendingCatch.current;
    if (p && p.from === tour.index) {
      // A quick burst lands once, on the step after the furthest one done.
      if (matched > p.matched) pendingCatch.current = { ...p, matched, el };
      return;
    }
    p?.wait.cancel();
    const near = () => pendingCatch.current?.el ?? null;
    const wait = waitForSettle(
      domSettleHost(document, {
        near,
        ignore: (n) => n.closest('[data-tour-ignore]') !== null,
      })
    );
    pendingCatch.current = { from: tour.index, matched, el, wait };
    void wait.done.then(() => {
      if (pendingCatch.current?.wait === wait) landCatchUp();
    });
  });
  useEffect(() => {
    if (!lookahead) return;
    const onEvent = (e: Event) => onAheadAct(e);
    document.addEventListener('click', onEvent, true);
    document.addEventListener('change', onEvent, true);
    return () => {
      document.removeEventListener('click', onEvent, true);
      document.removeEventListener('change', onEvent, true);
      pendingCatch.current?.wait.cancel();
      pendingCatch.current = null;
    };
  }, [lookahead]);

  const sandbox = useTourSandbox();
  // A teacher's own picked item takes real writes, so only a run without one autopilots sandboxed saves.
  const inSandbox = !!tour?.sandboxed && sandbox.passthrough.size === 0;
  const running = tour?.phase === 'running';
  const dialogBoxes = useDialogLift(running);
  const offeringResume = !tour && resumeOffer !== null && !!activeDashboard;
  // The editor keeps Escape for its own controls, except to stop a fast-forward.
  const escapable =
    (tour !== null && (!tour.edit || jumping)) || offeringResume;
  const active = tour !== null;
  useEffect(() => {
    setTourRunning(active);
    return () => setTourRunning(false);
  }, [active]);
  // Next and the bar never close a menu the step is about.
  useEffect(() => (active ? shieldTourUi() : undefined), [active]);
  const revealKey = (tour?.steps ?? [])
    .map((s) => s.tour?.anchor ?? '')
    .join('\n');
  // A step can't hover, so the tour's hover-only controls stay shown while it runs.
  useEffect(
    () => (revealKey ? revealTourAnchors(revealKey.split('\n')) : undefined),
    [revealKey]
  );
  // A dropdown or picker the teacher just opened keeps focus when the step moves on.
  const openPopup = useRef<HTMLElement | null>(null);
  useEffect(
    () =>
      active
        ? watchNativePopups((el) => {
            openPopup.current = el;
          })
        : undefined,
    [active]
  );
  // Escape never destroys work: Keep on teardown, Cancel on the practice offer.
  const finishRef = useRef(finish);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  finishRef.current = !tour
    ? () => dismissResume(false)
    : tour.edit
      ? () => stopJump()
      : tour.phase === 'teardown'
        ? () => endTour(true)
        : tour.phase === 'practice-offer' || tour.phase === 'materials'
          ? abandon
          : tour.phase === 'keep' || tour.phase === 'boards'
            ? () => undefined
            : () => finish();

  // Switching boards ends the tour with no prompt; its unsaved widgets go with it.
  const boardSwitched =
    !!tour?.boardId &&
    (tour.phase === 'running' || tour.phase === 'teardown') &&
    !!activeDashboard &&
    activeDashboard.id !== tour.boardId;
  const endOnBoardSwitch = useEffectEvent(() => {
    const board = latest.current.dashboard.activeDashboard;
    const sinceClick = Date.now() - lastStepClickAt.current;
    const stepSwitched =
      sinceClick < FOLLOW_BOARD_MS ||
      (!!tour?.edit &&
        lastStepCreated.current &&
        sinceClick < FOLLOW_CREATE_MS);
    // The editor replays on a board the admin switched to, but follows its own Create, which a replay would click again.
    if (
      tour?.edit &&
      !(tour.phase === 'running' && (stepSwitched || jumping))
    ) {
      resetEdit();
      return;
    }
    // A step that teaches board navigation follows the teacher to the new board,
    // and so does a switch to a board this run made or back to where it started.
    const tourBoard =
      !!board &&
      (board.id === runStart.current?.boardId ||
        runMade().boards.some((b) => b.id === board.id));
    if (
      tour?.phase === 'running' &&
      board &&
      (stepSwitched || tourBoard || tour.edit)
    ) {
      setTour({
        ...tour,
        boardId: board.id,
        beforeIds: new Set(board.widgets.map((w) => w.id)),
        addedTypes: [],
      });
      return;
    }
    // Saved widgets from a tour without layouts stay on the old board; say so.
    if (tour && Object.keys(tour.claims).length > 0) {
      latest.current.dashboard.addToast(
        latest.current.t('tours.widgetsLeftBehind'),
        'info'
      );
    }
    if (tour?.phase === 'running') {
      noteMiss();
      runLog.current?.end({ done: false, exit: tour.index });
      runLog.current = null;
    }
    endTour();
  });
  useEffect(() => {
    if (boardSwitched) endOnBoardSwitch();
  }, [boardSwitched]);

  // The callout re-places itself when the window changes size.
  const [viewport, setViewport] = useState(readViewport);
  useEffect(() => {
    if (!active) return;
    const onResize = () =>
      setViewport((prev) => {
        const next = readViewport();
        return prev.w === next.w && prev.h === next.h ? prev : next;
      });
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [active]);
  // A menu opened or closed by a click re-places the callout off it.
  const [, setPopupKey] = useState('');
  useEffect(() => {
    if (!active) return;
    const timers: number[] = [];
    const check = () =>
      setPopupKey(JSON.stringify(openPopupBoxes().map((b) => [b.x, b.y])));
    const onInput = () => {
      timers.push(window.setTimeout(check, 60), window.setTimeout(check, 350));
    };
    window.addEventListener('click', onInput, true);
    window.addEventListener('keyup', onInput, true);
    return () => {
      window.removeEventListener('click', onInput, true);
      window.removeEventListener('keyup', onInput, true);
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [active]);
  useEffect(() => {
    if (!escapable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isEscapeFromWidgetInput(e)) return;
      // Escape inside an app dialog or panel closes that, not the tour.
      const target = e.target instanceof Element ? e.target : null;
      if (
        target &&
        !target.closest('[data-tour-ignore]') &&
        target.closest('[role="dialog"], [data-widget-portal]')
      )
        return;
      e.stopPropagation();
      e.preventDefault();
      finishRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [escapable]);

  const missingStepId = anchor.status === 'missing' ? step?.id : undefined;
  const setId = tour?.set.id;
  const missingAnchor = step?.tour?.anchor;
  useEffect(() => {
    if (!missingStepId) return;
    console.warn('Live tour anchor not found', {
      setId,
      stepId: missingStepId,
      anchor: missingAnchor,
    });
  }, [missingStepId, setId, missingAnchor]);

  // Re-places the tip after the bar is dragged.
  const [, setBarMoves] = useState(0);
  const onBarPlace = useCallback(() => setBarMoves((n) => n + 1), []);
  const obstacles = tour
    ? [...tourObstacles(anchor.element), ...dialogBoxes]
    : [];
  const placement = tipTarget
    ? placeCallout({ box, target: tipTarget, container: viewport, obstacles })
    : null;
  const tether =
    placement && target
      ? tetherFor(
          { x: placement.left, y: placement.top, w: placement.width, h: box.h },
          target
        )
      : null;
  const center = rect
    ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
    : null;
  const isClick = acted;
  // A step with no anchor is a centred card on the dimmed board.
  const plain = running && !!step && !step.tour;
  // The dim stays up while the next step's anchor is found, so back-to-back spotlights never flash.
  const dimNow = running && (anchor.status === 'found' || plain);
  const [dimHeld, setDimHeld] = useState(false);
  if (dimNow !== dimHeld && (dimNow || anchor.status !== 'searching')) {
    setDimHeld(dimNow);
  }
  const showDim = dimNow || (running && dimHeld);
  const cursorAllowed =
    running && center !== null && isClick && !step?.cursor?.hide;
  // Guided sets start with the Autopilot switch on; the teacher can flip it either way.
  const autopilot = tour?.edit ? jumping && !standAside : autoOn;
  const stepKey = `${stepIndex}:${attempt}`;
  const autoStage = auto?.key === stepKey ? auto.stage : null;
  const found = running && anchor.status === 'found';
  // A test run pictures the step before Autopilot moves on from it.
  const autoRunning =
    autopilot && (found || plain) && !(tour?.test && snapStepId !== null);
  // A test run records each step once it settles, and moves past a control it can't find.
  const testStatus =
    tour?.test && running && step
      ? plain
        ? 'plain'
        : anchor.status === 'found' || anchor.status === 'missing'
          ? anchor.status
          : null
      : null;
  // A control whose panel closed is reopened along its route, once per step (D4).
  // Paced (P4): the control was on screen in this visit, so the teacher closed it and Take me back is theirs to press.
  const visitKey = `${stepIndex}:${visit}`;
  const [foundIn, setFoundIn] = useState<string | null>(null);
  if (paced && anchor.status === 'found' && foundIn !== visitKey)
    setFoundIn(visitKey);
  const foundThisVisit = foundIn === visitKey;
  // The visit whose quiet self-heal is over without bringing the control back.
  const [healOver, setHealOver] = useState<string | null>(null);
  const healKey =
    running &&
    !(paced && foundThisVisit) &&
    !tour?.test &&
    !tour?.edit &&
    anchor.status === 'missing' &&
    !doneNow &&
    !!binding?.anchor
      ? stepKey
      : null;
  const dropEmptyRows = (index: number) => {
    if (tour?.phase !== 'running' || tour.index !== index) return;
    const gone = tour.steps[index];
    const steps = tour.steps.filter((_, i) => i !== index);
    if (!gone || index >= steps.length) {
      finish(true);
      return;
    }
    const shift = (set: Set<number>) => {
      const kept = [...set].flatMap((i) =>
        i < index ? [i] : i > index ? [i - 1] : []
      );
      set.clear();
      kept.forEach((i) => set.add(i));
    };
    shift(healTried.current);
    shift(takeBackUsed.current);
    autoWait.current?.abort();
    manualStep.current = null;
    setAuto(null);
    setAttempt(0);
    setVisit((n) => n + 1);
    const boardIds = (
      latest.current.dashboard.activeDashboard?.widgets ?? []
    ).map((w) => w.id);
    const next = { ...tour, steps };
    setTour({
      ...next,
      dropped: [
        ...(tour.dropped ?? []),
        fullRunIndex(index, tour.dropped),
      ].sort((a, b) => a - b),
      spawnWatch: watchSpawn(next, index, boardIds),
    });
  };
  // A wildcard step whose list shows with no rows, even after self-heal, drops out like a showWhen step.
  const healGaveUp = useEffectEvent(
    (index: number, at: string, listShowing: boolean) => {
      if (listShowing && isRowWildcardRef(binding?.anchor ?? ''))
        dropEmptyRows(index);
      else setHealOver(at);
    }
  );
  const healAnchorScope = useEffectEvent(() => ({
    widgetIds: added,
    slots: tour?.slots,
    picks: rowPicks.current,
  }));
  useEffect(() => {
    if (!healKey || !binding) return;
    if (healTried.current.has(stepIndex)) {
      setHealOver(`${stepIndex}:${visit}`);
      return;
    }
    const tried = healTried.current;
    tried.add(stepIndex);
    const ctrl = new AbortController();
    let settled = false;
    void import('@/config/tourAnchorRoutes')
      .then(async ({ tourAnchorHealRoutes, surfaceShowing }) => {
        const ok = await healAnchor(
          binding.anchor,
          tourAnchorHealRoutes,
          healAnchorScope(),
          ctrl.signal
        );
        // The list's own panel is open, so its rows are missing because there are none.
        const listShowing =
          !ok &&
          findTourAnchors(binding, {
            ...healAnchorScope(),
            accept: isAnchorReachable,
          }).length === 0 &&
          surfaceShowing(
            binding.anchor,
            (id) =>
              !!findTourAnchor(
                { anchor: id },
                { accept: isAnchorReachable, ...healAnchorScope() }
              )
          );
        return { ok, listShowing };
      })
      .then(({ ok, listShowing }) => {
        settled = true;
        if (ctrl.signal.aborted) return;
        if (ok) setAttempt((n) => n + 1);
        else healGaveUp(stepIndex, `${stepIndex}:${visit}`, listShowing);
      })
      .catch((err: unknown) => {
        settled = true;
        if (!ctrl.signal.aborted)
          healGaveUp(stepIndex, `${stepIndex}:${visit}`, false);
        console.warn('Live tour self-heal failed', err);
      });
    return () => {
      ctrl.abort();
      // A heal cut short by a re-render hasn't had its try yet.
      if (!settled) tried.delete(stepIndex);
    };
  }, [healKey, binding, stepIndex, visit]);
  // The chip is for a control that went away, or one the quiet self-heal couldn't bring back.
  const chipAllowed = foundThisVisit || healOver === visitKey;

  // Paced runs heal only when the teacher asks, with Take me back, once per step (P5).
  const [takeBackKey, setTakeBackKey] = useState<string | null>(null);
  const offerKey =
    paced && anchor.status === 'missing' && !doneNow && !!binding?.anchor
      ? stepKey
      : null;
  useEffect(() => {
    if (!offerKey || !binding || takeBackUsed.current.has(stepIndex)) return;
    let live = true;
    void import('@/config/tourAnchorRoutes')
      .then(({ tourAnchorHealRoutes }) => {
        if (
          live &&
          canHeal(binding.anchor, tourAnchorHealRoutes, healAnchorScope())
        )
          setTakeBackKey(offerKey);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [offerKey, binding, stepIndex]);
  const [takeBackAsked, setTakeBackAsked] = useState<string | null>(null);
  const takeMeBack = () => {
    setTakeBackKey(null);
    setTakeBackAsked(stepKey);
  };
  useEffect(() => {
    if (!takeBackAsked || takeBackAsked !== stepKey || !binding) return;
    if (takeBackUsed.current.has(stepIndex)) return;
    takeBackUsed.current.add(stepIndex);
    const ctrl = new AbortController();
    void import('@/config/tourAnchorRoutes')
      .then(({ tourAnchorHealRoutes }) =>
        healAnchor(
          binding.anchor,
          tourAnchorHealRoutes,
          healAnchorScope(),
          ctrl.signal
        )
      )
      .then((ok) => {
        if (ok && !ctrl.signal.aborted) setAttempt((n) => n + 1);
      })
      .catch((err: unknown) => {
        console.warn('Live tour Take me back failed', err);
      });
    return () => ctrl.abort();
    // stepKey changes when the heal succeeds; only the ask and the step start or stop it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [takeBackAsked, stepIndex]);

  useEffect(() => {
    if (!testStatus || !step) return;
    // A found control that closes once clicked is Autopilot's to move past.
    const found = testStepFound(stepIndex);
    reportTestStep({
      index: stepIndex,
      stepId: step.id,
      anchor: step.tour?.anchor ?? '',
      status: testStatus,
    });
    if (testStatus === 'missing' && !found) advanceRef.current(stepIndex + 1);
  }, [testStatus, stepIndex, step]);
  const waitingOnTeacher = autoStage === 'blocked' || autoStage === 'fallback';
  const autoBusy =
    autoStage === 'demo' || autoStage === 'waiting' || autoStage === 'confirm';
  const hintOn = cursorAllowed && (!autopilot || waitingOnTeacher);

  // The demo cursor glides from the callout to the anchor.
  const playCursor = (isAuto = false) => {
    if (!tour || !center || !cursorAllowed) return;
    const from = placement
      ? { x: placement.left + box.w / 2, y: placement.top + box.h / 2 }
      : { x: viewport.w / 2, y: viewport.h / 2 };
    cueSeq.current += 1;
    setCue({
      key: cueSeq.current,
      index: tour.index,
      attempt,
      from,
      to: center,
      auto: isAuto,
    });
  };
  const cursorCue = useEffectEvent(() => playCursor());
  // An anchor that moves mid-glide gets the cursor aimed at where it is now.
  if (
    cue &&
    center &&
    cue.index === tour?.index &&
    cue.attempt === attempt &&
    Math.hypot(cue.to.x - center.x, cue.to.y - center.y) >= 8
  ) {
    setCue({ ...cue, to: center });
  }
  const cueRef = useRef(cue);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  cueRef.current = cue;
  // A glide cut short when the anchor vanished never lands, so start the step over.
  if (autoStage === 'demo' && !found) setAuto(null);
  // Structured hints after 5s without progress; reduced motion gets a still line instead of the glide.
  const [staticHint, setStaticHint] = useState<string | null>(null);
  useEffect(() => {
    if (!hintOn) return;
    const key = stepKey;
    const id = setTimeout(() => {
      if (reducedMotion) setStaticHint(key);
      else cursorCue();
    }, TRY_HINT_MS);
    return () => clearTimeout(id);
  }, [hintOn, stepKey, reducedMotion]);
  const staticHintOn = hintOn && staticHint === stepKey;

  const latestAdded = useRef(added);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  latestAdded.current = added;
  const latestSlots = useRef<TourSlots | undefined>(tour?.slots);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  latestSlots.current = tour?.slots;

  // Autopilot performs the step, then waits for the app to show the next step's anchor.
  const autoClick = (consented = false) => {
    const el = anchor.element;
    const binding = step?.tour;
    if (
      !tour ||
      !binding ||
      !el ||
      !(autopilot || manualStep.current === stepKey)
    ) {
      setAuto(null);
      return;
    }
    // A sandboxed editor replay clicks every step on the way, stopping before real writes.
    const clickAll = !!tour.edit && !!tour.sandboxed && jumping;
    // Autopilot can't produce a real result for the teacher, so a step waiting on one is theirs.
    // An editor fast-forward stops before a real board or collection; the author clicks it or not.
    if (tour.edit && jumping && isCreatesAnchor(binding.anchor)) {
      setAuto(null);
      stopJump();
      return;
    }
    const gate = doneFact
      ? 'teacher'
      : canPerform(binding)
        ? tour.test
          ? 'perform'
          : clickAll
            ? replayGate(binding, tour.policy, inSandbox)
            : autopilotGate(binding, tour.policy, inSandbox)
        : 'teacher';
    if (tour.test && gate === 'teacher') {
      reportTestStep({
        index: tour.index,
        stepId: step?.id ?? '',
        anchor: binding.anchor,
        status: 'found',
        handedBack: true,
      });
      advanceRef.current(tour.index + 1);
      return;
    }
    if (gate === 'teacher' || (gate === 'confirm' && !consented)) {
      setAuto({ key: stepKey, stage: gate === 'teacher' ? 'blocked' : gate });
      return;
    }
    const index = tour.index;
    const nextBinding = tour.steps[index + 1]?.tour;
    setAuto({ key: stepKey, stage: 'waiting' });
    autoWait.current?.abort();
    const ctrl = new AbortController();
    autoWait.current = ctrl;
    autoClicking.current = true;
    let performed: Promise<boolean>;
    try {
      performed = performStep(el, binding, {
        instant: reducedMotion || jumping,
        signal: ctrl.signal,
      });
    } catch {
      performed = Promise.resolve(true);
    }
    void performed
      .catch(() => true)
      .then((done) => {
        autoClicking.current = false;
        if (ctrl.signal.aborted) return;
        // No option matched the step's value, so the step didn't happen.
        if (!done) {
          if (!tour.test) {
            setAuto({ key: stepKey, stage: 'fallback' });
            return;
          }
          reportTestStep({
            index,
            stepId: step?.id ?? '',
            anchor: binding.anchor,
            status: 'missing',
            noOption: true,
          });
        }
        // A plain step next has nothing to wait for.
        if (!nextBinding) {
          requestAnimationFrame(() => advanceRef.current(index + 1));
          return;
        }
        // Slow saves get up to 10 s, and the next step waits for its anchor to stop moving.
        void waitFor(
          () => {
            const next = findTourAnchor(nextBinding, {
              widgetIds: latestAdded.current,
              slots: latestSlots.current,
              accept: isAnchorReachable,
              picks: rowPicks.current,
            });
            return !!next && isSettled(next);
          },
          // A fast-forward moves on regardless, so it keeps the short search.
          jumping ? ANCHOR_SEARCH_MS : AUTO_NEXT_WAIT_MS,
          ctrl.signal
        ).then((ok) => {
          if (ctrl.signal.aborted) return;
          if (ok || jumping || tour.test) advanceRef.current(index + 1);
          else setAuto({ key: stepKey, stage: 'fallback' });
        });
      });
  };
  const autoClickRef = useRef(autoClick);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  autoClickRef.current = autoClick;

  const runAuto = () => {
    setAuto({ key: stepKey, stage: 'demo' });
    if (cursorAllowed && !reducedMotion && !jumping) playCursor(true);
    else autoClickRef.current();
  };
  const startAutoDemo = useEffectEvent(runAuto);
  // "Autopilot this step" performs just this step, whatever the switch says.
  const runStep = () => {
    manualStep.current = stepKey;
    runAuto();
  };
  useEffect(() => {
    if (!autoRunning || !isClick || autoStage !== null || !step) return;
    const id = setTimeout(
      () => startAutoDemo(),
      jumping ? 0 : autoLeadMs(step, tour?.set.watchPace)
    );
    return () => clearTimeout(id);
  }, [
    autoRunning,
    isClick,
    autoStage,
    stepKey,
    step,
    tour?.set.watchPace,
    jumping,
  ]);

  // Observe steps move on at reading pace.
  const observeMs =
    step && !isClick && !doneFact
      ? jumping
        ? 1
        : autoObserveMs(step, tour?.set.watchPace)
      : 0;
  useEffect(() => {
    if (!autoRunning || observeMs <= 0) return;
    const index = stepIndex;
    const id = setTimeout(() => advanceRef.current(index + 1), observeMs);
    return () => clearTimeout(id);
  }, [autoRunning, observeMs, stepIndex, attempt]);

  useEffect(() => () => autoWait.current?.abort(), []);

  // A fast-forward passes over a step whose control isn't on the board; v2 stops there to show it.
  const skipMissing = jumping && anchor.status === 'missing';
  const stopOnMissing = !!tour?.edit && !!tour.sandboxed;
  const stopJumpRef = useRef(stopJump);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  stopJumpRef.current = stopJump;
  useEffect(() => {
    if (!skipMissing) return;
    if (stopOnMissing) stopJumpRef.current();
    else advanceRef.current(stepIndex + 1);
  }, [skipMissing, stepIndex, stopOnMissing]);

  // Entering a step with a saved board adds its missing widgets and opens its material.
  const entryStart =
    tour?.phase === 'running' && tour.v2 ? step?.tour?.start : undefined;
  const entryKey = entryStart && tour ? `${tour.index}:${attempt}` : '';
  const applyStart = useEffectEvent((signal: AbortSignal) => {
    if (!tour || !entryStart) return;
    const d = latest.current.dashboard;
    const onBoard = new Set(widgets.map((w) => w.id));
    const slots: Record<number, string> = { ...tour.slots };
    const added: string[] = [];
    for (const layout of entryStart.layouts) {
      const bound = slots[layout.slot];
      if (bound && onBoard.has(bound)) continue;
      const { slot: _slot, type, ...place } = layout;
      const id = d.addTourWidget?.(type, place);
      if (id) {
        slots[layout.slot] = id;
        added.push(id);
      }
    }
    if (added.length > 0) {
      setTour((t) =>
        t ? { ...t, slots, tourIds: [...t.tourIds, ...added] } : t
      );
    }
    const open = entryStart.open;
    if (!open) return;
    const item = resolveOpenMaterial(open, tour.set.tourSetup?.materials ?? []);
    const widgetId = slots[open.slot];
    if (!item || !widgetId) return;
    // A widget just added, or a library still loading, gets asked again.
    const until = Date.now() + OPEN_MATERIAL_MS;
    const ask = () => {
      if (signal.aborted) return;
      if (getOpenTourMaterials().get(widgetId)?.itemId === item.itemId) return;
      requestOpenTourMaterial({
        widgetId,
        kind: item.kind,
        itemId: item.itemId,
      });
      if (Date.now() < until) window.setTimeout(ask, OPEN_MATERIAL_RETRY_MS);
    };
    ask();
  });
  useEffect(() => {
    if (!entryKey) return;
    const ctrl = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- applies the start step against the live board, abortable
    applyStart(ctrl.signal);
    return () => ctrl.abort();
  }, [entryKey]);

  // The outline marks steps whose control wasn't found when they last played.
  const [missingIds, setMissingIds] = useState<readonly string[]>([]);
  if (tour?.edit && step?.tour) {
    const listed = missingIds.includes(step.id);
    if (anchor.status === 'missing' && !listed)
      setMissingIds([...missingIds, step.id]);
    else if (anchor.status === 'found' && listed)
      setMissingIds(missingIds.filter((id) => id !== step.id));
  }
  const editBlocked =
    autoStage === 'blocked' ||
    autoStage === 'confirm' ||
    autoStage === 'fallback';
  // The panel steps aside from a menu the control opened, not just the control.
  const editRect = tour?.edit && spot ? spot : null;
  const playbackKey = tour?.edit
    ? JSON.stringify([
        stepIndex,
        plain ? 'found' : anchor.status,
        editRect,
        jumping,
        editBlocked,
        missingIds,
        tour.slots,
      ])
    : '';
  const playbackRef = useRef({
    index: stepIndex,
    anchor: anchor.status,
    rect: editRect,
    jumping,
    blocked: editBlocked,
    missing: missingIds,
    slots: tour?.slots ?? {},
  });
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  playbackRef.current = {
    index: stepIndex,
    anchor: plain ? 'found' : anchor.status,
    rect: editRect,
    jumping,
    blocked: editBlocked,
    missing: missingIds,
    slots: tour?.slots ?? {},
  };
  useEffect(() => {
    if (playbackKey) reportTourEditPlayback(playbackRef.current);
  }, [playbackKey]);

  // Run stats reach Firestore when the page hides or the runner unmounts mid-run.
  useEffect(() => {
    const flush = () => runLog.current?.flush();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  const stopDemo = () => {
    if (autoStage !== 'demo') return;
    setAuto(null);
    setCue(null);
  };
  const stopAutopilot = () => {
    setAutoOn(false);
    setHandsOn(true);
    autoWait.current?.abort();
    autoClicking.current = false;
    stopDemo();
  };
  // Autopilot already clicked this step before it was switched off, so switching on moves on.
  const setAutopilot = (on: boolean) => {
    if (!on) {
      stopAutopilot();
      return;
    }
    setAutoOn(true);
    setHandsOn(false);
    if (autoStage === 'waiting' && tour) goTo(tour.index + 1);
  };

  // "Show me" replays the demo once.
  const showMe = () => playCursor();

  // A click on the dim shakes the callout and brings the hint early.
  const misclick = () => {
    const el = calloutRef.current;
    if (el && typeof el.animate === 'function') {
      el.animate(reducedMotion ? FLASH : SHAKE, {
        duration: reducedMotion ? 600 : 400,
        easing: 'ease-in-out',
      });
    }
    if (hintOn) playCursor();
  };

  // Each step moves focus to its heading so keyboard and screen reader users land on it.
  const headingRef = useRef<HTMLDivElement | null>(null);
  // A paced tip mounts after the ring settles, so focus waits for it.
  const showingStep = running && !!step && rhythm.tipShown;
  const focusStep = useEffectEvent(() => {
    // A dropdown the teacher just opened keeps focus, or the browser closes its list.
    const open = openPopup.current;
    if (open && open === document.activeElement) return;
    // An empty box, or the one this step types into, keeps focus; the live region reads the step.
    const active = document.activeElement;
    if (isTypingField(active) && !active.closest('[data-tour-ignore]')) {
      if (isBlankField(active)) return;
      if (action === 'type' && anchor.element?.contains(active)) return;
    }
    headingRef.current?.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (showingStep) focusStep();
  }, [showingStep, stepIndex]);

  const canRead = !!step && (!!step.narration?.url || speechAvailable());
  useReadAloud({
    enabled: (tour?.edit ? !!editTarget?.readAloud : readAloud) && canRead,
    step: step,
    stepKey: step && tour ? `${tour.set.id}:${tour.index}:${attempt}` : null,
  });

  const boxObserver = useRef<ResizeObserver | null>(null);
  const measureBox = useCallback((el: HTMLDivElement | null) => {
    calloutRef.current = el;
    boxObserver.current?.disconnect();
    boxObserver.current = null;
    if (!el) return;
    boxObserver.current = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setBox((prev) =>
          prev.w === r.width && prev.h === r.height
            ? prev
            : { w: r.width, h: r.height }
        );
      }
    });
    boxObserver.current.observe(el);
  }, []);

  if (typeof document === 'undefined') return null;
  if (!tour && !offeringResume) {
    if (chainOffer) {
      // allow-popover: tour layer, not an anchored panel
      return createPortal(
        <div
          data-tour-ignore=""
          data-click-outside-ignore="true"
          onClick={(e) => e.stopPropagation()}
          className="contents"
        >
          <GettingStartedNextOffer
            key={chainOffer}
            finishedSetId={chainOffer}
            onClose={() => {
              setChainOffer(null);
              setCheering(false);
            }}
          />
        </div>,
        document.body
      );
    }
    if (!cheering) return null;
    // allow-popover: tour layer, not an anchored panel
    return createPortal(
      <div
        data-tour-ignore=""
        data-click-outside-ignore="true"
        onClick={(e) => e.stopPropagation()}
        className="contents"
      >
        <TourDialog
          key="cheer"
          title={t('tours.completeTitle')}
          body=""
          sparty="cheer"
        >
          <button
            type="button"
            data-autofocus=""
            className={primaryBtn}
            onClick={() => setCheering(false)}
          >
            {t('tours.done')}
          </button>
        </TourDialog>
      </div>,
      document.body
    );
  }

  // Keyed by phase so each prompt mounts fresh and takes focus.
  const dialog = (
    title: string,
    body: string,
    actions: React.ReactNode,
    sparty?: SpartyPose
  ): React.ReactNode => (
    <TourDialog
      key={tour?.phase ?? 'resume'}
      title={title}
      body={body}
      sparty={showSparty ? sparty : undefined}
    >
      {actions}
    </TourDialog>
  );

  let content: React.ReactNode = null;
  let announcement = '';

  if (!tour) {
    const hasAdded =
      !!resumeOffer && widgets.some((w) => resumeOffer.addedIds.includes(w.id));
    content = dialog(
      t('tours.resumeTitle'),
      t('tours.resumeBody'),
      <>
        <button
          type="button"
          className={secondaryBtn}
          onClick={() => dismissResume(hasAdded)}
        >
          {hasAdded ? t('tours.removeAddedWidgets') : t('tours.endTour')}
        </button>
        <button
          type="button"
          data-autofocus=""
          className={primaryBtn}
          onClick={resumeTour}
        >
          {t('tours.resumeTour')}
        </button>
      </>
    );
  } else if (tour.phase === 'welcome') {
    const { set, steps, index, draft } = tour;
    content = dialog(
      set.title.trim() || t('tours.welcomeTitle'),
      tourWelcome(set) ?? '',
      <>
        <button
          type="button"
          className={secondaryBtn}
          onClick={() => endTour()}
        >
          {t('tours.notNow')}
        </button>
        <button
          type="button"
          data-autofocus=""
          className={primaryBtn}
          onClick={() => begin(set, steps, index, null, { draft })}
        >
          {t('tours.startTour')}
        </button>
      </>,
      'wave'
    );
  } else if (tour.phase === 'materials') {
    const { set, steps, index, draft } = tour;
    content = (
      <TourMaterialPicks
        key="materials"
        title={set.title.trim() || t('tours.welcomeTitle')}
        materials={(set.tourSetup?.materials ?? []).filter(
          (m) => m.source === 'teacher'
        )}
        uid={user?.uid}
        onCancel={abandon}
        onStart={(picks) => begin(set, steps, index, null, { draft, picks })}
      />
    );
  } else if (tour.phase === 'keep') {
    const items = keepableSandboxItems();
    content = dialog(
      t('tours.keepItemsTitle', { count: items.length }),
      items.map((i) => i.title.trim() || t('tours.untitledItem')).join(', '),
      <>
        <button
          type="button"
          className={secondaryBtn}
          disabled={keeping}
          onClick={() => closeOut(finished)}
        >
          {t('tours.discardItems')}
        </button>
        <button
          type="button"
          data-autofocus=""
          className={primaryBtn}
          disabled={keeping}
          onClick={() => void keepItems()}
        >
          {t('tours.keepItems', { count: items.length })}
        </button>
      </>,
      finished ? 'cheer' : undefined
    );
  } else if (tour.phase === 'boards') {
    const made = tour.made ?? { boards: [], collections: [] };
    const total = made.boards.length + made.collections.length;
    content = dialog(
      t('tours.keepBoardsTitle', { count: total }),
      [
        ...made.boards.map((b) => b.name),
        ...made.collections.map((c) => c.name),
      ]
        .map((name) => name.trim() || t('tours.untitledItem'))
        .join(', '),
      <>
        <button
          type="button"
          data-testid="tour-remove-boards"
          className={secondaryBtn}
          disabled={removingBoards}
          onClick={() => void removeRunBoards()}
        >
          {t('tours.removeBoards', { count: total })}
        </button>
        <button
          type="button"
          data-autofocus=""
          data-testid="tour-keep-boards"
          className={primaryBtn}
          disabled={removingBoards}
          onClick={() => closeOut(finished, true)}
        >
          {t('tours.keepBoards', { count: total })}
        </button>
      </>,
      finished ? 'cheer' : undefined
    );
  } else if (tour.phase === 'practice-offer') {
    content = dialog(
      t('tours.readOnlyTitle'),
      t('tours.readOnlyBody'),
      <>
        <button type="button" className={secondaryBtn} onClick={abandon}>
          {t('tours.cancel')}
        </button>
        <button
          type="button"
          data-autofocus=""
          className={primaryBtn}
          onClick={() => void startOnPracticeBoard()}
        >
          {t('tours.startPractice')}
        </button>
      </>
    );
  } else if (tour.phase === 'teardown') {
    content = dialog(
      t('tours.keepWidgetsTitle', { count: added.length }),
      '',
      <>
        <button
          type="button"
          className={secondaryBtn}
          onClick={() => {
            if (legacyAdded.length > 0) removeWidgets(legacyAdded);
            endTour();
          }}
        >
          {t('tours.putBoardBack')}
        </button>
        <button
          type="button"
          data-autofocus=""
          className={primaryBtn}
          onClick={() => endTour(true)}
        >
          {t('tours.keepWidgets')}
        </button>
      </>,
      finished ? 'cheer' : undefined
    );
  } else if (step && !(jumping && !editBlocked)) {
    const total = tour.steps.length;
    const title = step.label?.trim()
      ? step.label
      : t('tours.stepFallbackTitle');
    announcement = [
      t('tours.progress', { current: tour.index + 1, total }),
      title,
      step.text?.replace(/\*\*/g, '') ?? '',
    ]
      .filter(Boolean)
      .join('. ');
    // A control that closed once its result came in isn't missing.
    const isMissing = anchor.status === 'missing' && !doneNow;
    const autoText =
      autoStage === 'blocked'
        ? t(tour.edit ? 'tours.editor.youClick' : 'tours.autoSkipped')
        : autoStage === 'fallback'
          ? t('tours.autoFallback')
          : autoOn && autoStage !== 'confirm'
            ? t('tours.autoPlaying')
            : null;
    const autoStatus: TourTipStatus | null =
      autoText && (found || plain)
        ? {
            text: autoText,
            kind: waitingOnTeacher ? 'turn' : 'playing',
            testId: 'tour-auto-status',
          }
        : null;
    const binding = step.tour;
    // Hidden where Autopilot would only hand the step back, and while the switch is already playing it.
    const offerAutoStep =
      found &&
      !!binding &&
      binding.action !== 'observe' &&
      canPerform(binding) &&
      autopilotGate(binding, tour.policy, inSandbox) !== 'teacher' &&
      !autoBusy &&
      autoStage !== 'blocked' &&
      (!autoOn || autoStage === 'fallback');
    // Steps the teacher finishes by clicking the target, or that Autopilot moves on, need no Next here.
    // A step waiting on a real result offers Skip until it's done, and Next when it was done already.
    const waitingOnFact = !!doneFact && !doneNow && !isMissing;
    const showTipNext = doneFact
      ? metAtOpen || isMissing
      : !autoRunning &&
        !autoBusy &&
        (!acted || action === 'type' || isMissing) &&
        !(tour.edit && tour.index + 1 === total);
    const doneStatus: TourTipStatus | null =
      doneNow || editAtEnd
        ? {
            text: t(metAtOpen ? 'tours.stepAlreadyDone' : 'tours.stepDone'),
            kind: 'done',
            testId: 'tour-step-done',
          }
        : null;
    const status: TourTipStatus | null =
      doneStatus ??
      (waitingOnFact && found
        ? {
            text: t('tours.waitingForResult'),
            kind: 'turn',
            testId: 'tour-step-waiting',
          }
        : null) ??
      autoStatus ??
      (staticHintOn
        ? {
            text: t('tours.yourTurn'),
            kind: 'turn',
            testId: 'tour-static-hint',
          }
        : null);
    // A step with no anchor keeps its legacy slide, unless the slide would play media or a question.
    const plainSlide = plain && !PLAIN_SLIDE_SKIP.has(step.interactionType);
    // Paced runs keep the picture for the chip and never word a missing control as an error (P4).
    const preview =
      ((isMissing && !paced) || plainSlide) && hasStepSlide(step, tour.set);
    const width = Math.min(
      preview ? PREVIEW_WIDTH : plain ? PLAIN_WIDTH : CALLOUT_WIDTH,
      viewport.w - VIEWPORT_GUTTER * 2
    );
    const centred = placement
      ? null
      : centreTip({ w: width, h: box.h }, viewport, obstacles, VIEWPORT_GUTTER);
    const cueShown =
      cue &&
      center &&
      cue.index === tour.index &&
      cue.attempt === attempt &&
      Math.hypot(cue.to.x - center.x, cue.to.y - center.y) < 8
        ? cue
        : null;
    // Show me where: the step's own picture, its control ringed when the picture knows where it is.
    const whereUrl = freshTourPictureUrl(step, tour.set);
    const thumb = freshTourThumbnail(step);
    const wherePicture = whereUrl ? (
      <TourWherePicture
        src={whereUrl}
        alt={t('tours.webPictureAlt')}
        {...(thumb ? { w: thumb.w, h: thumb.h } : {})}
        {...(thumb?.target ? { target: thumb.target } : {})}
      />
    ) : null;
    // Paced: the tip waits for the rhythm, and folds into the chip while the control is away (P1, P4).
    const waitingChip: TourWaiting | null =
      paced && isMissing && binding && chipAllowed
        ? {
            step: tour.index + 1,
            ...(wherePicture ? { picture: wherePicture } : {}),
            ...(takeBackKey === stepKey ? { onTakeBack: takeMeBack } : {}),
          }
        : null;
    const tipVisible = !paced || (rhythm.tipShown && !waitingChip);
    content = (
      <>
        {showDim && (
          <TourSpotlight
            rect={
              paced
                ? rhythm.rect
                : spot && {
                    x: spot.x,
                    y: spot.y,
                    width: spot.w,
                    height: spot.h,
                  }
            }
            // Clicks reach the step's control the moment it is found, even mid-glide.
            hole={
              spot
                ? { x: spot.x, y: spot.y, width: spot.w, height: spot.h }
                : binding && !plain
                  ? openMenusHole()
                  : null
            }
            onMisclick={misclick}
            pulse={anchor.centred}
            breathe={acted && !isMissing && !autoRunning && !autoBusy}
            {...(paced
              ? {
                  tick: rhythm.tick,
                  tickAt: rhythm.tickAt,
                  glideFor:
                    rhythm.phase === 'glide'
                      ? rhythmOf(reducedMotion, true).glideMs
                      : 0,
                }
              : {})}
          />
        )}
        {!tour.edit && (
          <TourBar
            current={tour.index + 1}
            total={total}
            onBack={
              tour.index > 0
                ? () => {
                    // Autopilot never replays a click the teacher went back to see.
                    if (autoOn) stopAutopilot();
                    // Back returns to a step catch-up passed over first (P3).
                    goTo(paced ? backTarget(tour, tour.steps) : tour.index - 1);
                  }
                : undefined
            }
            onNext={() => goTo(tour.index + 1)}
            onRetry={
              isMissing && !paced ? () => setAttempt((n) => n + 1) : undefined
            }
            {...(paced
              ? {
                  skipped: skippedIndices(tour, tour.steps),
                  ...(waitingChip ? { waiting: waitingChip } : {}),
                }
              : {})}
            autopilot={{ on: autoOn, onChange: setAutopilot }}
            readAloud={
              canRead
                ? { on: readAloud, onToggle: () => setReadAloud((on) => !on) }
                : undefined
            }
            onExit={() => finish()}
            onPlace={onBarPlace}
          />
        )}
        {tipVisible && (
          <TourTip
            key={tour.index}
            boxRef={measureBox}
            headingRef={headingRef}
            left={placement ? placement.left : (centred?.left ?? 0)}
            top={placement ? placement.top : (centred?.top ?? 0)}
            width={placement ? placement.width : width}
            tether={tether}
            plain={plain}
            animate={!reducedMotion}
            title={title}
            looking={anchor.status === 'searching'}
            status={status}
            onShowMe={hintOn && !autoBusy ? showMe : undefined}
            autopilotStep={offerAutoStep ? { onRun: runStep } : undefined}
            next={
              showTipNext
                ? {
                    onNext: () => goTo(tour.index + 1),
                    last: tour.index + 1 === total,
                  }
                : undefined
            }
            skip={
              waitingOnFact ? { onSkip: () => goTo(tour.index + 1) } : undefined
            }
            avoid={target}
            clearOfChrome={paced}
            sparty={
              showSparty
                ? doneNow || tour.index + 1 === total
                  ? 'cheer'
                  : acted
                    ? 'point'
                    : 'think'
                : undefined
            }
            confirm={
              autoStage === 'confirm'
                ? {
                    onYes: () => autoClickRef.current(true),
                    onNo: () => setAuto({ key: stepKey, stage: 'blocked' }),
                  }
                : undefined
            }
          >
            {preview && (
              <Suspense fallback={null}>
                <TourMiniPlayer set={tour.set} step={step} />
              </Suspense>
            )}
            {step.text?.trim() && (
              <p className="whitespace-pre-line text-sm text-slate-600">
                {renderStepText(step.text.trim())}
              </p>
            )}
            {!isMissing && plain && step.question?.text.trim() && (
              <p className="text-sm font-semibold text-slate-900">
                {step.question.text}
              </p>
            )}
            {isMissing && !paced && (
              <p
                data-testid="tour-anchor-missing"
                className="text-xs font-medium text-amber-700"
              >
                {t(
                  preview ? 'tours.anchorMissingPreview' : 'tours.anchorMissing'
                )}
              </p>
            )}
          </TourTip>
        )}
        {cueShown && (
          <div
            className="fixed inset-0"
            style={{ pointerEvents: 'none', zIndex: Z_INDEX.tourCursor }}
          >
            <AnimatedCursor
              key={`${cueShown.key}:${cueShown.to.x}:${cueShown.to.y}`}
              from={cueShown.from}
              to={cueShown.to}
              durationMs={cursorMs(
                Math.hypot(
                  cueShown.to.x - cueShown.from.x,
                  cueShown.to.y - cueShown.from.y
                ),
                { speed: 1, reducedMotion }
              )}
              ripple
              onDone={
                cueShown.auto
                  ? () => {
                      if (cueRef.current?.key === cueShown.key) {
                        autoClickRef.current();
                      }
                    }
                  : undefined
              }
            />
          </div>
        )}
      </>
    );
  }

  if (editRecording) content = null;

  // No box of its own, so each layer stacks on its own z-index around a lifted dock.
  // Clicks on the tour's own controls must not reach the board, which deselects the widget a step points at.
  // allow-popover: tour layer, not an anchored panel
  return createPortal(
    <div
      data-tour-ignore=""
      data-click-outside-ignore="true"
      onClick={(e) => e.stopPropagation()}
      data-testid="live-tour"
      {...(tour?.skipped?.length
        ? { 'data-skipped-steps': tour.skipped.join(' ') }
        : {})}
      className="contents pointer-events-none *:pointer-events-auto [&>svg]:pointer-events-none"
    >
      <div
        aria-live="polite"
        aria-atomic="true"
        data-testid="tour-announcer"
        className="sr-only"
      >
        {announcement}
      </div>
      {content}
    </div>,
    document.body
  );
};

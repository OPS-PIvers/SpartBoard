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
import { autopilotGate, replayGate } from './tourGates';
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
  claimIds?: readonly string[];
  skipWelcome?: boolean;
  draft?: boolean;
  edit?: boolean;
  start?: TourStepStart;
  picks?: Readonly<Record<string, string>>;
  test?: boolean;
}

interface ActiveTour {
  set: GuidedLearningSet;
  steps: GuidedLearningStep[];
  phase: Phase;
  index: number;
  boardId?: string;
  beforeIds: ReadonlySet<string>;
  addedTypes: WidgetType[];
  claims: TourWidgetClaims;
  tourIds: string[];
  slots: TourSlots;
  moved: Record<number, TourWidgetLayout>;
  spawnWatch: SpawnWatch[];
  restored: string[];
  policy: TourAutopilotPolicy;
  hidden: string[];
  clearStage?: boolean;
  draft?: boolean;
  edit?: boolean;
  v2?: boolean;
  sandboxed?: boolean;
  picks?: Readonly<Record<string, string>>;
  test?: boolean;
  made?: RunMade;
  skipped?: readonly string[];
  dropped?: readonly number[];
}

interface RunMade {
  boards: { id: string; name: string }[];
  collections: { id: string; name: string }[];
}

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
  auto: boolean;
}

type AutoStage = 'demo' | 'waiting' | 'confirm' | 'blocked' | 'fallback';

const BOARD_WAIT_MS = 2000;
const VALUE_SETTLE_MS = 600;
const TYPE_SETTLE_MS = 500;
const RUN_CLOCK_SLACK_MS = 5000;
const MOVE_MIN_PX = 24;
const DONE_PAUSE_MS = 1200;
const DOUBLE_CLICK_MS = 500;
const openMenusHole = (): {
  x: number;
  y: number;
  width: number;
  height: number;
} | null => {
  const [first, ...rest] = openPopupBoxes();
  if (!first) return null;
  const box = withNearbyPopups(first, rest);
  return { x: box.x, y: box.y, width: box.w, height: box.h };
};

const HOVER_OPEN_SETTLE_MS = 300;

const isHoverMenuOpener = (el: Element): boolean =>
  el.getAttribute('role') === 'menuitem' &&
  el.getAttribute('aria-haspopup') === 'menu' &&
  el.hasAttribute('aria-expanded');

const PREREQ_RETRY_MS = 400;
const FOLLOW_BOARD_MS = 3000;
const FOLLOW_CREATE_MS = 20_000;
const CALLOUT_WIDTH = 320;
const SNAPSHOT_SETTLE_MS = 300;

const PLAIN_WIDTH = 400;
const PREVIEW_WIDTH = 512;
const PLAIN_SLIDE_SKIP: ReadonlySet<string> = new Set([
  'question',
  'audio',
  'video',
]);
const VIEWPORT_GUTTER = 16;

const drawerWidgetOf = (el: Element | null): string | null =>
  el
    ?.closest('[data-tour="settings.root"]')
    ?.getAttribute('data-tour-widget') ?? null;

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const NATIVE_POPUP =
  'select, input[type="color"], input[type="date"], input[type="time"], input[type="datetime-local"], input[type="month"], input[type="week"]';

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

const inTourUi = (el: Element) => el.closest('[data-tour-ignore]') !== null;

const readViewport = () =>
  typeof window === 'undefined'
    ? { w: 0, h: 0 }
    : { w: window.innerWidth, h: window.innerHeight };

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
const FLASH: Keyframe[] = [
  { boxShadow: '0 0 0 0 rgb(255 255 255 / 0)' },
  { boxShadow: '0 0 0 4px rgb(255 255 255 / 0.85)' },
  { boxShadow: '0 0 0 0 rgb(255 255 255 / 0)' },
];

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

function fullRunIndex(index: number, dropped: readonly number[] = []): number {
  let at = index;
  for (const d of dropped) if (d <= at) at++;
  return at;
}

export const LiveTourRunner: React.FC<{
  firstStart?: TourStartRequest | null;
}> = ({ firstStart = null }) => {
  const { t } = useTranslation();
  const { canAccessFeature, user, featurePermissions } = useAuth();
  const dashboard = useDashboard();
  const { activeDashboard, removeWidgets } = dashboard;
  const checkCondition = useTourConditions();
  const [tour, setTour] = useState<ActiveTour | null>(null);
  const showSparty = useShowSparty();
  const [finished, setFinished] = useState(false);
  const [cheering, setCheering] = useState(false);
  const chainRef = useRef<string | null>(null);
  const runStart = useRef<{
    at: number;
    boardId: string | null;
    boards: ReadonlySet<string>;
    collections: ReadonlySet<string>;
  } | null>(null);
  const [chainOffer, setChainOffer] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [visit, setVisit] = useState(0);
  const [editEnd, setEditEnd] = useState<{
    visit: number;
    step: GuidedLearningStep;
  } | null>(null);
  const [box, setBox] = useState({ w: CALLOUT_WIDTH, h: 140 });
  const [autoOn, setAutoOn] = useState(false);
  const [handsOn, setHandsOn] = useState(false);
  const [auto, setAuto] = useState<{ key: string; stage: AutoStage } | null>(
    null
  );
  const autoClicking = useRef(false);
  const manualStep = useRef<string | null>(null);
  const autoWait = useRef<AbortController | null>(null);
  const [readAloud, setReadAloud] = useState(false);
  const [cue, setCue] = useState<CursorCue | null>(null);
  const cueSeq = useRef(0);
  const startingRef = useRef(false);
  const lastStepClickAt = useRef(0);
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

  const healTried = useRef(new Set<number>());
  const takeBackUsed = useRef(new Set<number>());

  const editTarget = useTourEditTarget();
  const [ffTarget, setFfTarget] = useState<number | null>(null);
  const editHandled = useRef<{ selected: number; replay: number } | null>(null);
  if (tour?.edit && editTarget && editTarget.set !== tour.set) {
    setTour({
      ...tour,
      set: editTarget.set,
      steps: liveTourStepsOf(editTarget.set),
    });
  }
  const [adoptedN, setAdoptedN] = useState(0);
  const adopt = tour?.edit ? editTarget?.adopt : undefined;
  if (adopt && adopt.n !== adoptedN && tour) {
    setAdoptedN(adopt.n);
    setTour({ ...tour, slots: { ...tour.slots, ...adopt.slots } });
  }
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
  const legacyAdded =
    tour && onTourBoard ? tourWidgetIds(widgets, tour.claims) : [];
  const tourAdded = tour
    ? widgets.filter((w) => w.transient && tour.tourIds.includes(w.id))
    : [];
  const added = [...legacyAdded, ...tourAdded.map((w) => w.id)];
  const tourIdsRef = useRef<string[]>([]);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  tourIdsRef.current = tour?.tourIds ?? [];

  const overrides =
    tour?.phase === 'running'
      ? tourLayoutOverridesAt(tour.steps, tour.index, tour.slots, tour.moved)
      : null;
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

  const hiddenIds =
    tour?.phase === 'running' || tour?.phase === 'teardown' ? tour.hidden : [];
  const hiddenKey = hiddenIds.join(',');
  useEffect(() => {
    if (hiddenKey) setTourHidden(hiddenKey.split(','));
    else clearTourHidden();
  }, [hiddenKey]);

  const transientSpawns = tour?.phase === 'running' && !!tour.clearStage;
  useEffect(() => {
    latest.current.dashboard.setTourTransientSpawns?.(transientSpawns);
  }, [transientSpawns]);

  const prereqUndos = useRef(new Map<string, () => void>());
  const undoPrerequisites = useCallback(() => {
    const undos = [...prereqUndos.current.values()];
    prereqUndos.current.clear();
    undos.forEach((undo) => undo());
  }, []);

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
      if (!boardId || now.activeDashboard?.id !== boardId) return;
      if (zoom !== 1) now.setZoom(zoom);
      if (annotating) now.openAnnotation();
      const onBoard = new Set(now.activeDashboard.widgets.map((w) => w.id));
      for (const id of flipped)
        if (onBoard.has(id)) now.updateWidget(id, { flipped: true });
    };
  });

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

  const saved: SavedTour | null =
    tour?.phase === 'running' && !tour.edit
      ? {
          setId: tour.set.id,
          index: fullRunIndex(tour.index, tour.dropped),
          ...(tour.steps[tour.index]?.id
            ? { stepId: tour.steps[tour.index].id }
            : {}),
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
  const target =
    bare && tour && anchor.element && isInPopup(anchor.element)
      ? withLabel(bare, anchor.element)
      : bare;
  const spot = target
    ? withNearbyPopups(target, tour ? openPopupBoxes(anchor.element, true) : [])
    : null;
  const tipTarget =
    target && tour
      ? withNearbyPopups(target, openPopupBoxes(anchor.element))
      : spot;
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
  const drawerWidgetId =
    binding && anchorPrerequisite(binding.anchor) === 'settings-open'
      ? stepWidgetId
      : null;
  const leavesDrawer = !!binding && tour?.phase === 'running';
  const drawerStep = tour?.index ?? 0;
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
  const prereqStep = tour?.index ?? 0;
  const prereqKey = `${prereqStep}:${attempt}`;
  const [prereqDone, setPrereqDone] = useState<string | null>(null);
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
    const sandboxed = v2 && (!!opts.edit || materials.length > 0);
    if (sandboxed) {
      startTourSandbox();
      seedTourMaterials(materials, { edit: !!opts.edit, picks: opts.picks });
    } else endTourSandbox();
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
    const clearStage = !set.tourSetup?.useTeacherBoard && !!d.addTourWidget;
    const hidden = clearStage
      ? current.filter((w) => !w.transient).map((w) => w.id)
      : [];
    if (clearStage) setTourHidden(hidden);
    if ((clearStage || planSet.tourSetup?.layouts?.length) && d.addTourWidget) {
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
    const uid = latest.current.uid;
    runLog.current =
      uid && !opts.draft && !opts.edit
        ? startTourRunLog(set.id, uid, { v: set.updatedAt, furthest: index })
        : null;
    setAttempt(0);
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
        if (test && !d.activeDashboard?.defaultRosterId) {
          d.updateDashboard({
            defaultRosterId:
              d.rosters.find((r) => r.students.length > 0)?.id ??
              (await d.addRoster(SAMPLE_CLASS_NAME, sampleStudents())),
          });
        }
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

  useEffect(() => {
    if (firstStart) launchRef.current(firstStart);
  }, [firstStart]);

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
    if (
      start?.boardId &&
      made.boards.some((b) => b.id === d.activeDashboard?.id)
    ) {
      d.loadDashboard(start.boardId);
    }
    const boardResults = await Promise.allSettled(
      made.boards.map((board) => d.deleteDashboard(board.id))
    );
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

  const editEnded = !editTarget && !!tour?.edit;
  const endEdit = useEffectEvent(() => endTour());
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tears the stage down when the editor closes
    if (editEnded) endEdit();
  }, [editEnded]);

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

  const editRecording = standAside;
  const doneFact =
    tour?.phase === 'running' && !tour.edit && !tour.test
      ? step?.tour?.doneWhen
      : undefined;
  const doneNow = !!doneFact && checkCondition(doneFact) === true;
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
  const advanceFrom = useEffectEvent((from: number) => {
    if (tour?.phase !== 'running' || tour.index !== from) return;
    if (!paced) {
      goTo(from + 1);
      return;
    }
    const el = anchor.element;
    rhythmAct(
      () => (el?.isConnected ? el : null),
      () => advanceRef.current(from + 1),
      () => !el?.isConnected
    );
  });
  const clickWait = useRef<AbortController | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    clickWait.current = ctrl;
    return () => ctrl.abort();
  }, [stepIndex, ended]);
  useEffect(() => {
    const el = anchor.element;
    if (!el || !acted || !action || doneFact) return;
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
      if (autoClicking.current) return;
      const signal = clickWait.current?.signal;
      if (!signal || signal.aborted) return;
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
    const targets = stepMatches?.length ? stepMatches : [el];
    for (const t of targets) t.addEventListener(eventName, onClick, true);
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
    const sideOpeners =
      action === 'click' ? targets.filter(isHoverMenuOpener) : [];
    const isOpen = () =>
      sideOpeners.some((t) => t.getAttribute('aria-expanded') === 'true');
    let hovering: ReturnType<typeof setTimeout> | undefined;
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
    if (inAnchor && tour.steps[tour.index]?.tour?.action !== 'observe') return;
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
  const inSandbox = !!tour?.sandboxed && sandbox.passthrough.size === 0;
  const running = tour?.phase === 'running';
  const dialogBoxes = useDialogLift(running);
  const offeringResume = !tour && resumeOffer !== null && !!activeDashboard;
  const escapable =
    (tour !== null && (!tour.edit || jumping)) || offeringResume;
  const active = tour !== null;
  useEffect(() => {
    setTourRunning(active);
    return () => setTourRunning(false);
  }, [active]);
  useEffect(() => (active ? shieldTourUi() : undefined), [active]);
  const revealKey = (tour?.steps ?? [])
    .map((s) => s.tour?.anchor ?? '')
    .join('\n');
  useEffect(
    () => (revealKey ? revealTourAnchors(revealKey.split('\n')) : undefined),
    [revealKey]
  );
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
    if (
      tour?.edit &&
      !(tour.phase === 'running' && (stepSwitched || jumping))
    ) {
      resetEdit();
      return;
    }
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
  const plain = running && !!step && !step.tour;
  const dimNow = running && (anchor.status === 'found' || plain);
  const [dimHeld, setDimHeld] = useState(false);
  if (dimNow !== dimHeld && (dimNow || anchor.status !== 'searching')) {
    setDimHeld(dimNow);
  }
  const showDim = dimNow || (running && dimHeld);
  const cursorAllowed =
    running && center !== null && isClick && !step?.cursor?.hide;
  const autopilot = tour?.edit ? jumping && !standAside : autoOn;
  const stepKey = `${stepIndex}:${attempt}`;
  const autoStage = auto?.key === stepKey ? auto.stage : null;
  const found = running && anchor.status === 'found';
  const autoRunning =
    autopilot && (found || plain) && !(tour?.test && snapStepId !== null);
  const testStatus =
    tour?.test && running && step
      ? plain
        ? 'plain'
        : anchor.status === 'found' || anchor.status === 'missing'
          ? anchor.status
          : null
      : null;
  const visitKey = `${stepIndex}:${visit}`;
  const [foundIn, setFoundIn] = useState<string | null>(null);
  if (paced && anchor.status === 'found' && foundIn !== visitKey)
    setFoundIn(visitKey);
  const foundThisVisit = foundIn === visitKey;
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
    void import('@/functions/src/shared/tour/tourAnchorRoutes')
      .then(async ({ tourAnchorHealRoutes, surfaceShowing }) => {
        const ok = await healAnchor(
          binding.anchor,
          tourAnchorHealRoutes,
          healAnchorScope(),
          ctrl.signal
        );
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
      if (!settled) tried.delete(stepIndex);
    };
  }, [healKey, binding, stepIndex, visit]);
  const chipAllowed = foundThisVisit || healOver === visitKey;

  const [takeBackKey, setTakeBackKey] = useState<string | null>(null);
  const offerKey =
    paced && anchor.status === 'missing' && !doneNow && !!binding?.anchor
      ? stepKey
      : null;
  useEffect(() => {
    if (!offerKey || !binding || takeBackUsed.current.has(stepIndex)) return;
    let live = true;
    void import('@/functions/src/shared/tour/tourAnchorRoutes')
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
    void import('@/functions/src/shared/tour/tourAnchorRoutes')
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
  if (autoStage === 'demo' && !found) setAuto(null);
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
    const clickAll = !!tour.edit && !!tour.sandboxed && jumping;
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
        if (!nextBinding) {
          requestAnimationFrame(() => advanceRef.current(index + 1));
          return;
        }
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
  const setAutopilot = (on: boolean) => {
    if (!on) {
      stopAutopilot();
      return;
    }
    setAutoOn(true);
    setHandsOn(false);
    if (autoStage === 'waiting' && tour) goTo(tour.index + 1);
  };

  const showMe = () => playCursor();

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

  const headingRef = useRef<HTMLDivElement | null>(null);
  const showingStep = running && !!step && rhythm.tipShown;
  const focusStep = useEffectEvent(() => {
    const open = openPopup.current;
    if (open && open === document.activeElement) return;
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
          {t('tours.keepWidgets', { count: added.length })}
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
    const offerAutoStep =
      found &&
      !!binding &&
      binding.action !== 'observe' &&
      canPerform(binding) &&
      autopilotGate(binding, tour.policy, inSandbox) !== 'teacher' &&
      !autoBusy &&
      autoStage !== 'blocked' &&
      (!autoOn || autoStage === 'fallback');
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
    const plainSlide = plain && !PLAIN_SLIDE_SKIP.has(step.interactionType);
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
                    if (autoOn) stopAutopilot();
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

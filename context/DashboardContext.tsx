import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  useMemo,
  useEffectEvent,
} from 'react';
import {
  Dashboard,
  WidgetData,
  WidgetType,
  WidgetConfig,
  WidgetConnection,
  Toast,
  GradeFilter,
  DockItem,
  InternalToolType,
  DockFolder,
  GlobalStyle,
  DEFAULT_GLOBAL_STYLE,
  AddWidgetOverrides,
  TourWidgetLayout,
  GridPosition,
  WidgetPlacement,
  FeaturePermission,
  DrawableObject,
  DrawingConfig,
  DrawingPage,
  UserProfile,
  SharedCollection,
  SubstituteShareRoster,
  ROOT_COLLECTION_KEY,
  Collection,
  LinkedCollectionMode,
  CollectionSubstituteShareInput,
  MaterialDefinition,
  MaterialsConfig,
  MaterialsGlobalConfig,
  NeedDoPutThenConfig,
} from '@/types';
import {
  deleteField,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { registerReloadBlocker } from '@/utils/reloadBlockers';
import { heldCopyIsCurrent } from '@/utils/heldCopyIsCurrent';
import {
  fetchShareHost,
  type ShareHostInfo,
} from '@/utils/shareMembershipClient';
import {
  isViewAsTab,
  viewAsSuppressesBackgroundWrites,
} from '@/utils/viewAsTab';
import {
  publishViewAsLocalBoards,
  reconcileViewAsSnapshot,
  registerViewAsLocalWriter,
} from '@/utils/viewAsBoards';
import {
  DASHBOARD_FIELDS,
  mergeDashboardForSave,
  serializeDashboardField,
  type MergedDashboardField,
  type SaveBaseline,
} from '@/utils/dashboardSaveMerge';
import { stableStringify } from '@/utils/stableStringify';
import {
  duplicatedWidgetConfig,
  withOwnNextUpSessions,
} from '@/utils/duplicatedWidgetConfig';
import { keepLocalUseStamps, withoutUseStamps } from '@/utils/widgetUse';
import {
  mergePendingSnapshotWidgets,
  mergeSnapshotWidget,
} from '@/utils/snapshotWidgetMerge';
import {
  RecentlySavedWidgetIds,
  withRecentlyDeletedWidgets,
} from '@/utils/recentlySavedWidgetIds';
import { useAuth } from './useAuth';
import { mergeWidgetConfig } from '@/utils/widgetConfigPersistence';
import {
  boardItemPickFromPatch,
  boardItemPickOf,
  recordBoardItemPicks,
} from '@/utils/boardItemPicks';
import i18n from '@/i18n';
import { useFirestore, type SharedBoardSnapshot } from '@/hooks/useFirestore';
import { BoardSaveError } from '@/utils/boardSaveError';
import { TOOLS } from '@/config/tools';
import { canonicalizeBuildingKeyedRecord } from '@/config/buildings';
import { DEFAULT_BOARD_BACKGROUND } from '@/config/backgrounds';
import { markFirstRun } from '@/utils/gettingStartedProgress';
import {
  defaultBackgroundFor,
  firstBoardOnDefault,
  FRESH_BOARD_MS,
  loadBoardBackgroundDefaults,
} from '@/utils/boardBackgroundDefaults';
import {
  WIDGET_DEFAULTS,
  WIDGET_STRETCH_BEHAVIOR,
} from '@/config/widgetDefaults';
import {
  migrateLocalStorageToFirestore,
  migrateBoardWidgets,
} from '@/utils/migration';
import {
  migrateDrawingToSubcollection,
  needsSubcollectionMigration,
} from '@/utils/migrateDrawingToSubcollection';
import { migrateDrawingConfig } from '@/utils/migrateDrawingConfig';
import {
  REFERENCE_VIEWPORT,
  pixelToProp,
  computeWidgetPixelRect,
  getSafeViewport,
  type ProportionalRect,
  type StretchBehavior,
} from '@/utils/proportionalLayout';
import {
  findWidgetPlacement,
  getVisibleBoardBounds,
  isRectInBounds,
  type BoardCamera,
} from '@/utils/widgetPlacement';
import { getPan } from '@/components/settings/panSetterRegistry';
import { viewportToWrapper } from '@/utils/zoomPanMath';
import {
  migrateDashboardWidgets,
  hydrateWidgetPixels,
} from '@/utils/migrateProportionalLayout';
import {
  scrubDashboardPII,
  scrubWidgetsPII,
  extractDashboardPII,
  mergeDashboardPII,
  dashboardHasPII,
  lunchNotesBehindKey,
  lackingLunchNotesKey,
  keepDriveLunchNotes,
  lunchNotesReadFresh,
  type LunchNotesRead,
  PII_WIDGET_FIELDS,
  type DashboardPiiSupplement,
} from '@/utils/dashboardPII';
import { migrateBoardForCollections } from '@/utils/collectionsMigration';
import { pickInitialBoard } from '@/utils/pickInitialBoard';
import { LINKED_COLLECTION_SHARE_PREFIX } from '@/utils/linkedCollectionImport';
import {
  linkedBoardShareId,
  linkedTreeCollectionIds,
} from '@/utils/linkedCollectionSync';
import {
  useLinkedCollectionSync,
  type BoardLinkFields,
} from '@/hooks/useLinkedCollectionSync';
import {
  importedConnections,
  sanitizeBoardSnapshot,
  withoutDriveFileId,
} from '@/utils/dashboardSanitize';
import {
  grantedRosters,
  resolveSubShareDriveGrants,
  subShareWarner,
} from '@/utils/subShareDriveGrants';
import { wallPostsReader } from '@/utils/subShareWallPosts';
import {
  driveQueueReader,
  writeSubShareNamesFile,
} from '@/utils/subShareNames';
import { reconcileExpiredSubShares } from '@/hooks/useReconcileExpiredSubShares';
import { logError } from '@/utils/logError';
import { mergeSubsetOrder } from '@/utils/reorderIds';
import {
  linkedCollectionLayout,
  planCopyImportTree,
} from '@/utils/sharedCollectionTree';
import {
  LINKED_COLLECTION_MAX_BOARDS,
  LINKED_COLLECTION_MAX_SECTIONS,
  useLinkedCollection,
} from '@/hooks/useLinkedCollection';
import { useRosters } from '@/hooks/useRosters';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { useDriveReconnected } from '@/hooks/useDriveReconnected';
import { useCollections } from '@/hooks/useCollections';
import type { DeleteCollectionMode } from '@/hooks/useCollections';
import {
  useSharedCollection,
  type SubShareTree,
  type CopyShareTree,
} from '@/hooks/useSharedCollection';
import type { SubShareBundle } from '@/utils/bundleSubShareContent';
import { authError, setDriveAuthErrorHandler } from '@/utils/driveAuthErrors';
import { setGlobalPermissionsErrorHandler } from '@/utils/globalPermissionsErrors';
import { setPointerWindowSyncFailureHandler } from '@/utils/pointerWindowSync';
import {
  setAiModelConfigFallbackHandler,
  resetAiModelConfigFallbackLatch,
} from '@/utils/aiModelConfigFallback';
import {
  DashboardContext,
  PendingQuizReveal,
  PendingShareImport,
  SharedBoardImportMode,
  SubstituteShareInput,
  SubstituteShareResult,
} from './DashboardContextValue';
import {
  createDashboardCanvasStore,
  DashboardActionsContext,
  DashboardCanvasStoreContext,
  releaseTourRestore,
  type DashboardActions,
} from './dashboardCanvasStore';
import { ToolVisibilityContext } from './ToolVisibilityContextValue';
import {
  validateGridConfig,
  validatePlacement,
  sanitizeAIConfig,
} from '@/utils/ai_security';
import { fitTimeToolClock, withTimerStartSeconds } from '@/utils/timeToolClock';
import {
  addCarriesContent,
  cleanSavedSettingsDefault,
  readSavedSettingsDefault,
  readStarterItems,
  readNewestSavedRoom,
  withoutNdptItems,
} from '@/utils/widgetSettingsDefaults';
import { getAdminBuildingConfig as getAdminBuildingConfigPure } from '@/utils/adminBuildingConfig';
import { seedMaterialsConfig } from '@/utils/materialsPreferences';
import { isBetaUser } from '@/utils/betaAccess';
import { packageAllowsWidget } from '@/config/districtPackages';
import { districtAllowsWidget } from '@/config/districtSettings';
import { resolveWidgetAccess } from '@/utils/widgetAccess';
import { AnnotationState } from './DashboardContextValue';
import { DRAWING_DEFAULTS } from '@/components/widgets/DrawingWidget/constants';
import { getMaterialMap } from '@/components/widgets/MaterialsWidget/constants';
import { DEFAULT_NEED_ITEMS } from '@/components/widgets/NeedDoPutThen/constants';
import {
  boardMaterialsSource,
  materialsToTiles,
  syncNeedFromMaterials,
  tilesToMaterials,
} from '@/utils/needMaterialsSync';
import { closeWallsToBoard } from '@/utils/activityWallBoardAccess';
import { mergeAnnotationObjects } from '@/utils/annotationMerge';
import {
  mergeSharedConnections,
  mergeSharedWidgets,
  sharedBoardBaseline,
  sharedConnections,
  type SharedBoardBaseline,
} from '@/utils/sharedBoardMerge';
import {
  estimateAnnotationBytes,
  estimateWidgetBytes,
  getAnnotationCapReason,
  getAnnotationSoftWarning,
  getAnnotationWorldRect,
} from '@/utils/annotationSize';
import { STANDARD_COLORS } from '@/config/colors';
import { IS_DEV_PROJECT } from '@/config/devProject';
import { DevProdDriveWriteError } from '@/utils/devDriveWriteGuard';
import type { GoogleDriveService } from '@/utils/googleDriveService';
import { uploadDriveAsset } from '@/utils/driveAssetUpload';
import { tourDemoConfig } from '@/config/tourDemoContent';
import {
  createWidgetHistoryStack,
  recordWidgetHistory,
  undoWidgetHistory,
  redoWidgetHistory,
  setWidgetHistoryAfter,
  revertWidgetHistoryEntry,
  replayWidgetHistoryEntry,
  type WidgetHistoryEntry,
  type WidgetHistoryStack,
} from '@/utils/widgetHistory';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';
import type { TourAnchorId } from '@/config/tourAnchors';
import {
  CLASS_NOT_TAUGHT_MESSAGE,
  openClassLinkImport,
} from '@/utils/verifiedClassesRefresh';

import {
  isLibrarySharePath,
  parseLibrarySharePath,
  type LibraryShareLink,
} from '@/utils/shareRoutes';

const classLinkImportTourId =
  'board.classlink-import-toast' satisfies TourAnchorId;

// Upper bound on the cloud dock read before the dock falls back to cache/defaults.
const DOCK_HYDRATION_TIMEOUT_MS = 10000;
const TOAST_EXIT_MS = 200;

// Helper to migrate legacy visibleTools to dockItems
const migrateToDockItems = (
  visibleTools: (WidgetType | InternalToolType)[]
): DockItem[] => {
  return visibleTools.map((type) => ({ type: 'tool', toolType: type }));
};

const getCurrentViewport = (): { vpW: number; vpH: number } => {
  if (typeof window === 'undefined') {
    return { vpW: REFERENCE_VIEWPORT.w, vpH: REFERENCE_VIEWPORT.h };
  }
  return {
    vpW: window.innerWidth || REFERENCE_VIEWPORT.w,
    vpH: window.innerHeight || REFERENCE_VIEWPORT.h,
  };
};

// Moves a new widget to open space in the visible board, keeping its size.
const placeNewWidget = (
  widget: WidgetData,
  others: WidgetData[],
  stretch: StretchBehavior,
  camera: BoardCamera,
  preferred?: { x: number; y: number }
): WidgetData => {
  const { xProp, yProp, wProp, hProp } = widget;
  if (
    xProp === undefined ||
    yProp === undefined ||
    wProp === undefined ||
    hProp === undefined
  ) {
    return widget;
  }
  const { vpW, vpH } = getCurrentViewport();
  const rendered = computeWidgetPixelRect(
    { xProp, yProp, wProp, hProp, aspectRatio: widget.aspectRatio },
    vpW,
    vpH,
    stretch
  );
  const occupied = others
    .filter((o) => !o.minimized && !o.maximized)
    .map((o) => ({ x: o.x, y: o.y, w: o.w, h: o.h }));
  const target = findWidgetPlacement(
    rendered,
    occupied,
    getVisibleBoardBounds(vpW, vpH, camera),
    preferred
  );
  const { safeW, safeH } = getSafeViewport(vpW, vpH);
  return {
    ...widget,
    x: target.x,
    y: target.y,
    w: rendered.w,
    h: rendered.h,
    xProp: xProp + (target.x - rendered.x) / safeW,
    yProp: yProp + (target.y - rendered.y) / safeH,
  };
};

// Leaves an explicitly positioned widget alone unless it would open off screen, then pulls it into open space nearby.
const keepNewWidgetOnScreen = (
  widget: WidgetData,
  others: WidgetData[],
  stretch: StretchBehavior,
  camera: BoardCamera
): WidgetData => {
  const { vpW, vpH } = getCurrentViewport();
  const screen = getVisibleBoardBounds(vpW, vpH, camera, {
    padding: 0,
    dock: 0,
  });
  if (isRectInBounds(widget, screen)) return widget;
  return placeNewWidget(widget, others, stretch, camera, {
    x: widget.x,
    y: widget.y,
  });
};

/**
 * Run proportional migration (idempotent) and hydrate pixel x/y/w/h from
 * proportions × current viewport. After this, widget components can keep
 * reading widget.w/h as pixels regardless of which device authored the board.
 */
const hydrateDashboardForViewport = (
  d: Dashboard,
  vpW: number,
  vpH: number
): Dashboard => {
  const migrated = migrateDashboardWidgets(
    d.widgets,
    d.viewportWidth,
    d.viewportHeight
  );
  let widgetsChanged = migrated !== d.widgets;
  const hydrated = migrated.map((w) => {
    const stretch = WIDGET_STRETCH_BEHAVIOR[w.type] ?? 'preserve-aspect';
    const next = hydrateWidgetPixels(w, vpW, vpH, stretch);
    if (next !== w) widgetsChanged = true;
    return next;
  });
  if (!widgetsChanged) return d;
  return { ...d, widgets: hydrated };
};

/**
 * Update a widget's proportional fields and aspect ratio to match its current
 * pixel x/y/w/h at the current viewport. Called from mutation paths
 * (drag/resize/snap commits, addWidget, paste, etc.) so the canonical
 * proportional storage stays in sync with the pixel state used for rendering.
 *
 * `updateAspect` defaults to true; pass false for drag-only changes (no resize)
 * so the locked aspect ratio survives free-position moves.
 */
const syncWidgetProportionsFromPixels = (
  w: WidgetData,
  vpW: number,
  vpH: number,
  updateAspect = true
): WidgetData => {
  const prop = pixelToProp({ x: w.x, y: w.y, w: w.w, h: w.h }, vpW, vpH);
  const aspectRatio = updateAspect
    ? w.h > 0
      ? w.w / w.h
      : (w.aspectRatio ?? 1)
    : w.aspectRatio;
  if (
    prop.xProp === w.xProp &&
    prop.yProp === w.yProp &&
    prop.wProp === w.wProp &&
    prop.hProp === w.hProp &&
    aspectRatio === w.aspectRatio
  ) {
    return w;
  }
  return {
    ...w,
    xProp: prop.xProp,
    yProp: prop.yProp,
    wProp: prop.wProp,
    hProp: prop.hProp,
    ...(typeof aspectRatio === 'number' ? { aspectRatio } : {}),
  };
};

/**
 * Strip the derived pixel x/y/w/h fields from a widget. Pixel values are
 * recomputed from xProp/yProp/wProp/hProp on every dashboard load and on
 * window resize, so they should not factor into "did anything change"
 * comparisons — otherwise window resizes (which only update derived pixels)
 * would trigger phantom saves.
 */
const stripDerivedPixels = (w: WidgetData) => {
  const { x: _x, y: _y, w: _w, h: _h, ...rest } = w;
  return rest;
};

const isSavedWidget = (w: WidgetData) => !w.transient;
// One widget a history-tracked write touched, and which of its config keys.
type HistoryWrite = { id: string; configKeys: readonly string[] | 'all' };

type NeedMaterialsSync = {
  on: boolean;
  mapFor: (source?: WidgetData) => ReadonlyMap<string, MaterialDefinition>;
};

// A new Materials widget starts with the Need list; a new Need column starts with the Materials list.
const seedNeedMaterials = (
  widget: WidgetData,
  board: Dashboard,
  plainAdd: boolean,
  sync: NeedMaterialsSync
): WidgetData => {
  if (!sync.on || widget.transient) return widget;
  const source = boardMaterialsSource(board.widgets, board.connections);
  if (widget.type === 'need-do-put-then' && source) {
    return {
      ...widget,
      config: {
        ...widget.config,
        needItems: materialsToTiles(
          source.config as Partial<MaterialsConfig>,
          sync.mapFor(source)
        ),
        materialsSynced: true,
      },
    };
  }
  const need = board.widgets.find((w) => w.type === 'need-do-put-then');
  if (widget.type === 'materials' && plainAdd && !source && need) {
    const tiles =
      (need.config as NeedDoPutThenConfig).needItems ?? DEFAULT_NEED_ITEMS;
    return {
      ...widget,
      config: { ...widget.config, ...tilesToMaterials(tiles, sync.mapFor()) },
    };
  }
  return widget;
};

// Firestore never stores these, so a server copy missing one says nothing about a local edit.
const PII_CONFIG_KEYS: ReadonlySet<string> = new Set([
  ...PII_WIDGET_FIELDS,
  'assignments',
  'savedPlans',
  'teams',
  'history',
]);

// Live-tour widgets stay in memory until the teacher keeps them.
const withoutTransient = (d: Dashboard): Dashboard =>
  d.widgets.some((w) => w.transient)
    ? { ...d, widgets: d.widgets.filter(isSavedWidget) }
    : d;

// Ceiling on how long an edit may sit unsaved while edits keep arriving.
const MAX_UNSAVED_EDIT_AGE_MS = 3000;
// Longest a debounced save waits for the one ahead of it.
const SAVE_CHAIN_MAX_WAIT_MS = 15000;
// Ink-only edits rewrite the whole board document, so sustained drawing gets a
// longer ceiling than a widget edit — but the teardown flush (beforeunload,
// pagehide, visibilitychange) is unreliable on iPadOS, so this bounds the
// worst-case ink loss window at 8s of continuous drawing.
const MAX_UNSAVED_INK_AGE_MS = 8000;

/**
 * Annotation ink for change-detection. `updatedAt` is deliberately excluded —
 * it is a write stamp, not content, and would make every board look dirty.
 */
const serializeAnnotationOverlay = (d: Dashboard): string =>
  stableStringify({
    objects: d.annotationOverlay?.objects ?? [],
    canvasWidth: d.annotationOverlay?.canvasWidth,
    canvasHeight: d.annotationOverlay?.canvasHeight,
  });

const parseAnnotationBaseline = (serialized: string): DrawableObject[] => {
  if (!serialized) return [];
  try {
    const parsed = JSON.parse(serialized) as { objects?: DrawableObject[] };
    return parsed.objects ?? [];
  } catch {
    return [];
  }
};

/** The ink in the last payload we mirrored — the merge baseline for a share. */
const mirroredAnnotationBaseline = (
  payload: string | undefined
): DrawableObject[] => {
  if (!payload) return [];
  try {
    const parsed = JSON.parse(payload) as { annotationOverlay?: string };
    return parseAnnotationBaseline(parsed.annotationOverlay ?? '');
  } catch {
    return [];
  }
};

/** Widget signature for remote-vs-local comparison: PII-free and key-stable. */
const widgetMirrorSignature = (widgets: WidgetData[]): string =>
  stableStringify(
    withoutUseStamps({ widgets: scrubWidgetsPII(widgets) }).widgets.map(
      stripDerivedPixels
    )
  );

// The only DASHBOARD_FIELDS with no dedicated targeted-write path (pinBoard, moveBoardToCollection, reorderDashboards, Drive-sync and share-linking all bypass the debounced autosave entirely) — everything else already gets its own updateDoc, so folding them into this signature too would double-write on every pin/move/reorder/export.
const UNTARGETED_DASHBOARD_FIELDS: readonly MergedDashboardField[] = [
  'globalStyle',
  'sharedGroups',
  'connections',
];

// The mirror's signature: Run progress never reaches the share, so it never triggers a write there.
const serializeForShare = (d: Dashboard): string => {
  const connections = sharedConnections(d);
  return serializeDashboard({
    ...d,
    connections: connections.length > 0 ? connections : undefined,
  });
};

/** A teacher's own background change ends the app's claim on it. */
const withoutAppBackground = (
  settings: Dashboard['settings']
): Dashboard['settings'] => {
  if (!settings?.backgroundFromApp) return settings;
  const rest = { ...settings };
  delete rest.backgroundFromApp;
  return rest;
};

// Key-stable: a merged snapshot echo carries Firestore's key order, and a plain JSON.stringify would read it as an unsaved change and save again, forever.
const serializeDashboard = (d: Dashboard): string =>
  stableStringify({
    widgets: d.widgets.filter(isSavedWidget).map((w) => {
      const { config, ...rest } = stripDerivedPixels(w);
      return {
        ...rest,
        // Fallback for old widgets without version
        ...(w.version === undefined ? { config } : {}),
      };
    }),
    background: d.background,
    name: d.name,
    libraryOrder: d.libraryOrder,
    settings: d.settings,
    // These need a change signal too, or a style/sharedGroups-only edit never triggers autosave.
    untargetedDashboardFields: UNTARGETED_DASHBOARD_FIELDS.map(
      (f) => d[f] ?? null
    ),
    // Ink-only edits must mark the board dirty so autosave picks them up.
    annotationOverlay: serializeAnnotationOverlay(d),
  });

/**
 * The same signature with the ink dropped. Drive exports and the ink-only
 * autosave cadence both need "did anything but the annotation layer change".
 */
const serializeWithoutInk = (serialized: string): string => {
  try {
    const parsed = JSON.parse(serialized) as Record<string, unknown>;
    delete parsed.annotationOverlay;
    return JSON.stringify(parsed);
  } catch {
    return serialized;
  }
};

/**
 * A cached Drive PII supplement plus the widget `version` each entry was
 * captured against. Re-overlaying it blindly would let this device push its
 * own stale roster back over another device's edit, so an entry is only
 * applied while the server widget is still the one it came from.
 */
interface CachedPiiSupplement {
  supplement: DashboardPiiSupplement;
  versions: Record<string, number | undefined>;
}

/** Stamp each supplement entry with the version of the widget it came from. */
const stampPiiVersions = (
  dashboard: Dashboard,
  supplement: DashboardPiiSupplement
): CachedPiiSupplement => {
  const versions: Record<string, number | undefined> = {};
  for (const widget of dashboard.widgets) {
    if (supplement[widget.id]) versions[widget.id] = widget.version;
  }
  return { supplement, versions };
};

/** Ids of widgets whose config still differs from the save baseline (unsaved local edits). */
const unsavedConfigWidgetIds = (
  local: Dashboard | undefined,
  baselineWidgets: string
): Set<string> => {
  const ids = new Set<string>();
  if (!local || !baselineWidgets) return ids;
  let saved: WidgetData[];
  try {
    saved = JSON.parse(baselineWidgets) as WidgetData[];
  } catch {
    return ids;
  }
  const savedById = new Map(saved.map((w) => [w.id, w]));
  for (const w of local.widgets) {
    const s = savedById.get(w.id);
    const changed = !s
      ? true
      : w.version !== undefined && s.version !== undefined
        ? w.version !== s.version
        : stableStringify(w.config) !== stableStringify(s.config);
    if (changed) ids.add(w.id);
  }
  return ids;
};

/** Ids of widgets whose PII keys differ from the save baseline (names edited here and not saved yet). */
const unsavedPiiWidgetIds = (
  local: Dashboard | undefined,
  baselineWidgets: string
): Set<string> => {
  const ids = new Set<string>();
  if (!local || !baselineWidgets) return ids;
  let saved: WidgetData[];
  try {
    saved = JSON.parse(baselineWidgets) as WidgetData[];
  } catch {
    return ids;
  }
  const savedById = new Map(saved.map((w) => [w.id, w]));
  for (const w of local.widgets) {
    const s = savedById.get(w.id);
    if (!s) {
      ids.add(w.id);
      continue;
    }
    const lc = w.config as Record<string, unknown>;
    const sc = s.config as Record<string, unknown>;
    for (const key of PII_CONFIG_KEYS) {
      if (
        stableStringify(lc[key] ?? null) !== stableStringify(sc[key] ?? null)
      ) {
        ids.add(w.id);
        break;
      }
    }
  }
  return ids;
};

/** Delay before retrying a failed autosave: 2s, 4s, 8s … capped at 60s. */
const saveRetryDelayMs = (failures: number): number =>
  Math.min(60_000, 2000 * 2 ** Math.max(0, failures - 1));

/** Capture the serialized state used to populate lastSaved* refs. */
const getDashboardSaveState = (d: Dashboard) => ({
  serializedData: serializeDashboard(d),
  fields: {
    widgets: JSON.stringify(
      d.widgets.filter(isSavedWidget).map(stripDerivedPixels)
    ),
    background: d.background,
    name: d.name,
    libraryOrder: JSON.stringify(d.libraryOrder ?? []),
    // settings is a map; stableStringify so a Firestore key-order echo doesn't read as a local edit.
    settings: stableStringify(d.settings ?? {}),
    annotationOverlay: serializeAnnotationOverlay(d),
    // The remaining DASHBOARD_FIELDS, keyed by field name for both the save merge and the snapshot merge.
    dashboardFields: Object.fromEntries(
      DASHBOARD_FIELDS.map((f) => [f, serializeDashboardField(d[f])])
    ) as Record<MergedDashboardField, string>,
  },
});

/** A board's own copy as a save baseline, scrubbed like the document it is merged against. */
const saveBaselineOf = (d: Dashboard): SaveBaseline => {
  const { fields } = getDashboardSaveState(d);
  return {
    widgets: scrubWidgetsPII(JSON.parse(fields.widgets) as WidgetData[]),
    background: fields.background,
    name: fields.name,
    libraryOrder: fields.libraryOrder,
    settings: fields.settings,
    dashboardFields: fields.dashboardFields,
  };
};

type SavedFields = Omit<
  ReturnType<typeof getDashboardSaveState>['fields'],
  'dashboardFields'
> & { dashboardFields: Partial<Record<MergedDashboardField, string>> };

/** A save baseline from serialized fields, or undefined when nothing was baselined yet. */
const saveBaselineFromFields = (
  fields: SavedFields
): SaveBaseline | undefined => {
  // A baseline claiming zero widgets would resurrect local deletions.
  if (!fields.widgets) return undefined;
  let widgets: WidgetData[];
  try {
    widgets = JSON.parse(fields.widgets) as WidgetData[];
  } catch {
    return undefined;
  }
  return {
    widgets,
    background: fields.background,
    name: fields.name,
    libraryOrder: fields.libraryOrder,
    settings: fields.settings,
    dashboardFields: fields.dashboardFields,
  };
};

/** A board switched away from: its own save baseline, kept until its edits land. */
interface ParkedBoard {
  data: string;
  fields: SavedFields;
  // Save generations that still describe this baseline, so a save in flight across a switch can advance it.
  generations: ReadonlySet<number>;
  // idle: needs a flush; queued: on the save chain; waiting: retry timer armed.
  flush: 'idle' | 'queued' | 'waiting';
  failures: number;
  retryTimer?: ReturnType<typeof setTimeout>;
  toastId?: string;
  // Latest server copy held back while parked, adopted once the flush lands.
  serverCopy?: Dashboard;
  // `updatedAt` of this tab's last write of the board while parked.
  lastWriteAt?: number;
  // Snapshot arrivals counted for the board when that write resolved.
  lastWriteSeenCount?: number;
  // Serialized board last written by the teardown flush.
  teardownData?: string;
}

// Recent `updatedAt` values seen per board; only a write still in flight can be missing from them.
const SEEN_UPDATED_AT_LIMIT = 20;

// A switch flush that never settles counts as failed, so it retries instead of holding the board forever.
const PARKED_FLUSH_TIMEOUT_MS = 60_000;

/** What the server says about a share doc; a denied read means it is no longer visible, other errors are unknown. */
const shareStatus = async (
  shareId: string
): Promise<'gone' | 'present' | 'unknown'> => {
  if (isAuthBypass) return 'gone';
  try {
    const snap = await getDoc(doc(db, 'shared_boards', shareId));
    return snap.exists() ? 'present' : 'gone';
  } catch (err) {
    return (err as { code?: string }).code === 'permission-denied'
      ? 'gone'
      : 'unknown';
  }
};

// Waits before re-listening to a share whose listener dropped on a transient error.
const SHARE_RELISTEN_MS = [5_000, 30_000, 120_000];
// A host-less board asks the server this many times per page load, then waits for the next load.
const LEGACY_HOST_CHECK_TRIES = 4;

/** True only when the server says the share doc exists and `hostUid` wrote it. */
const shareIsHostedBy = async (
  shareId: string,
  hostUid: string
): Promise<boolean> => {
  if (isAuthBypass) return true;
  try {
    const snap = await getDoc(doc(db, 'shared_boards', shareId));
    return snap.exists() && snap.data()?.originalAuthor === hostUid;
  } catch {
    return false;
  }
};

const devPiiFileName = (dashboardId: string) => `${dashboardId}-pii-dev.json`;

// Dev can't write the live site's names file, so it saves its own under a name the live site never reads.
async function writePiiFile(
  driveService: GoogleDriveService,
  dashboardId: string,
  fileId: string | undefined,
  blob: Blob
): Promise<string> {
  if (fileId) {
    try {
      await driveService.updateFileContent(fileId, blob);
      return fileId;
    } catch (err) {
      if (!(err instanceof DevProdDriveWriteError)) throw err;
    }
  }
  const file = await driveService.uploadFile(
    blob,
    IS_DEV_PROJECT ? devPiiFileName(dashboardId) : `${dashboardId}-pii.json`,
    'Data/Dashboards'
  );
  return file.id;
}

// The board's names file on Drive; dev prefers its own copy and only reads the live site's.
async function findPiiFile(
  driveService: GoogleDriveService,
  dashboardId: string
): Promise<{ id: string } | undefined> {
  const files = await driveService.listFiles("name contains '-pii.json'");
  const devPiiFile =
    IS_DEV_PROJECT && /^[\w-]+$/.test(dashboardId)
      ? (
          await driveService.listFiles(
            `name = '${devPiiFileName(dashboardId)}' and trashed = false`
          )
        )[0]
      : undefined;
  return devPiiFile ?? files.find((f) => f.name === `${dashboardId}-pii.json`);
}

// The board's whole names file, {} when Drive has none; remembers the file id for later writes.
async function readPiiSupplement(
  driveService: GoogleDriveService,
  dashboardId: string,
  fileIds: Map<string, string>
): Promise<Record<string, unknown>> {
  const known = fileIds.get(dashboardId);
  const fileId = known ?? (await findPiiFile(driveService, dashboardId))?.id;
  if (!fileId) return {};
  if (!known) fileIds.set(dashboardId, fileId);
  const pii: unknown = JSON.parse(
    await (await driveService.downloadFile(fileId)).text()
  );
  return typeof pii === 'object' && pii !== null && !Array.isArray(pii)
    ? (pii as Record<string, unknown>)
    : {};
}

export const DashboardProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const {
    user,
    isAdmin,
    canAccessFeature,
    roleId,
    userRoles,
    userTier,
    districtPackage,
    districtOffLists,
    isStudentRole,
    roleResolved,
    refreshGoogleToken,
    featurePermissions,
    selectedBuildings,
    savedWidgetConfigs,
    savedWidgetPresets,
    materialsPreferences,
    customMaterials,
    timeToolStartSeconds,
    profileLoaded,
    setupCompleted,
    lastActiveCollectionId,
    lastBoardIdByCollection,
  } = useAuth();
  const { driveService, userDomain } = useGoogleDrive();
  const {
    saveDashboard: saveDashboardFirestore,
    saveDashboards: saveDashboardsFirestore,
    hasDeferredSave,
    deferredSaveBaseline,
    deleteDashboard: deleteDashboardFirestore,
    subscribeToDashboards,
    shareDashboard: shareDashboardFirestore,
    shareSubstituteDashboard: shareSubstituteDashboardFirestore,
    loadSharedDashboard: loadSharedDashboardFirestore,
    mirrorSharedBoard,
    subscribeToSharedBoard,
    joinSharedBoard,
    leaveSharedBoard,
    stopSharingBoard,
  } = useFirestore(
    user?.uid ?? null,
    // Optional call: many provider tests mock useAuth without it.
    !canAccessFeature?.('share-content-safeguards')
  );

  const collectionsApi = useCollections(user?.uid);
  const linkedCollectionApi = useLinkedCollection();
  const { collections } = collectionsApi;
  const sharedCollectionApi = useSharedCollection();

  const [dashboards, setDashboards] = useState<Dashboard[]>([]);
  const [pendingShareId, setPendingShareId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const path = window.location.pathname;
    // Skip quiz, assignment, and video-activity share URLs — those are
    // handled separately by their dedicated `pending*ShareId` states.
    if (isLibrarySharePath(path)) return null;
    if (path.startsWith(LINKED_COLLECTION_SHARE_PREFIX)) return null;
    if (path.startsWith('/share/')) {
      return path.split('/share/')[1] || null;
    }
    return null;
  });

  const [pendingLibraryShare, setPendingLibraryShare] =
    useState<LibraryShareLink | null>(() =>
      typeof window === 'undefined'
        ? null
        : parseLibrarySharePath(window.location.pathname)
    );

  const clearPendingShare = useCallback(() => {
    setPendingShareId(null);
    window.history.replaceState(null, '', '/');
  }, []);

  // Detect malformed share-collection and library share URLs so we can
  // toast after mount, when addToast is available.
  const [hadEmptyShareCollectionUrl] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname;
    return (
      (path.startsWith('/share-collection/') &&
        !path.split('/share-collection/')[1]) ||
      (isLibrarySharePath(path) && !parseLibrarySharePath(path))
    );
  });

  const [pendingSharedCollectionId, setPendingSharedCollectionId] = useState<
    string | null
  >(() => {
    if (typeof window === 'undefined') return null;
    const path = window.location.pathname;
    if (path.startsWith('/share-collection/')) {
      return path.split('/share-collection/')[1] || null;
    }
    return null;
  });

  const clearPendingSharedCollection = useCallback(() => {
    setPendingSharedCollectionId(null);
    window.history.replaceState(null, '', '/');
  }, []);

  const clearPendingLibraryShare = useCallback(() => {
    setPendingLibraryShare(null);
    window.history.replaceState(null, '', '/');
  }, []);

  // Tracks an imported assignment that hasn't been targeted at any rosters
  // yet, so the QuizWidget can prompt the teacher to pick classes
  // immediately after import. Not derived from URL state — purely a
  // post-import signal between DashboardView and the QuizWidget.
  const [pendingAssignmentSetupId, setPendingAssignmentSetup] = useState<
    string | null
  >(null);

  const clearPendingAssignmentSetup = useCallback(() => {
    setPendingAssignmentSetup(null);
  }, []);

  // Tracks an assignment whose full settings editor should be opened by
  // the QuizWidget. Used by the PLC post-import "Edit all settings…"
  // hand-off so the teacher can reach attempt limits / timer / etc.
  // without having to manually navigate to the widget and find the row.
  const [pendingAssignmentEditId, setPendingAssignmentEdit] = useState<
    string | null
  >(null);

  const clearPendingAssignmentEdit = useCallback(() => {
    setPendingAssignmentEdit(null);
  }, []);

  const [pendingQuizReveal, setPendingQuizReveal] =
    useState<PendingQuizReveal | null>(null);
  const clearPendingQuizReveal = useCallback(() => {
    setPendingQuizReveal(null);
  }, []);

  const [activeId, setActiveId] = useState<string | null>(null);
  const activeIdRef = useRef(activeId);
  // Forward-declared ref so the drawing-subcollection migration effect
  // (which sits above updateWidget's definition in this file) can invoke
  // the same callback once it's assigned. The ref is updated by a direct
  // in-render assignment below (`updateWidgetRef.current = updateWidget`),
  // not a useEffect — per CLAUDE.md, refs derived from values can be
  // assigned in the render body and don't need an effect.
  const updateWidgetRef = useRef<
    | ((
        id: string,
        updates: Partial<WidgetData>,
        opts?: { immediate?: boolean }
      ) => void)
    | null
  >(null);
  const [selectedWidgetId, setSelectedWidgetId] = useState<string | null>(null);
  const [selectedWidgetIds, setSelectedWidgetIds] = useState<string[]>([]);
  const [groupBuildMode, setGroupBuildMode] = useState(false);
  const dashboardsRef = useRef(dashboards);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  dashboardsRef.current = dashboards;
  // View as: the pending changes panel reads the working copy from outside this provider.
  useEffect(() => {
    if (isViewAsTab) publishViewAsLocalBoards(dashboards);
  }, [dashboards]);
  useEffect(() => {
    if (!isViewAsTab) return;
    registerViewAsLocalWriter((boardId, widgetId, patch) =>
      setDashboards((prev) =>
        prev.map((d) =>
          d.id !== boardId
            ? d
            : {
                ...d,
                widgets: d.widgets.map((w) => {
                  if (w.id !== widgetId) return w;
                  const next = { ...w } as Record<string, unknown>;
                  for (const [k, v] of Object.entries(patch)) {
                    if (v === undefined) delete next[k];
                    else next[k] = v;
                  }
                  return next as unknown as WidgetData;
                }),
              }
        )
      )
    );
    return () => registerViewAsLocalWriter(null);
  }, []);
  // Refs mirror auth/collections state used by the initial-board selection
  // path so that branch (which runs inside the snapshot callback) doesn't
  // have to be re-bound on every userProfile/collection change. Refs are
  // the right call here because the selection is fire-once on app open,
  // not a reactive computation.
  const profileLoadedRef = useRef(profileLoaded);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  profileLoadedRef.current = profileLoaded;
  const lastActiveCollectionIdRef = useRef(lastActiveCollectionId);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  lastActiveCollectionIdRef.current = lastActiveCollectionId;
  const lastBoardIdByCollectionRef = useRef(lastBoardIdByCollection);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  lastBoardIdByCollectionRef.current = lastBoardIdByCollection;
  const collectionsRef = useRef(collections);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  collectionsRef.current = collections;
  // Hoisted to component scope (not local to the one-shot initial-board
  // selection effect below) so the snapshot callback can also set it —
  // preventing a second Firestore churn from double-picking the initial
  // board.
  const initialBoardSelectedRef = useRef(false);
  // Navigation-memory write dedup + debounce. Mutated only inside the
  // `loadDashboard` callback / its setTimeout, never during render — the
  // previous write's key is compared to skip true no-op writes, and the
  // pending timer ID lets rapid board cycling collapse into one Firestore
  // write.
  const viewAsPlaceholderBoardRef = useRef<Dashboard | null>(null);
  const navigationWriteRef = useRef<{
    boardId: string;
    collectionKey: string;
  } | null>(null);
  const navigationDebounceRef = useRef<number | null>(null);
  const navigationFlushRef = useRef<(() => void) | null>(null);
  // Drop a pending navigation write on unmount (user may be cleared); tab close/hide flushes it below.
  useEffect(() => {
    return () => {
      if (navigationDebounceRef.current !== null) {
        clearTimeout(navigationDebounceRef.current);
        navigationDebounceRef.current = null;
      }
      navigationFlushRef.current = null;
    };
  }, []);
  // Send a pending navigation-memory write when the tab is closed or hidden.
  useEffect(() => {
    const flush = () => {
      if (navigationDebounceRef.current === null) return;
      clearTimeout(navigationDebounceRef.current);
      navigationFlushRef.current?.();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [zoom, setZoom] = useState<number>(1);
  const zoomRef = useRef(zoom);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  zoomRef.current = zoom;

  // --- Annotation (full-screen draw-over overlay; NOT a widget) ---
  // The `objects` array is stored on the active dashboard's
  // `annotationOverlay` so it persists with the board and rides through the
  // live-share mirror. Per-user UI state (color, width, palette) stays local.
  const [annotationActive, setAnnotationActive] = useState(false);
  // Ids present when the toolbar opened; undo never reaches past them.
  const annotationSessionIdsRef = useRef<Set<string>>(new Set());
  const [annotationLocalState, setAnnotationLocalState] = useState<
    Omit<AnnotationState, 'objects'>
  >(() => ({
    color: STANDARD_COLORS.slate,
    width: DRAWING_DEFAULTS.WIDTH,
    activeTool: DRAWING_DEFAULTS.ACTIVE_TOOL,
    shapeFill: DRAWING_DEFAULTS.SHAPE_FILL,
  }));

  // Helper to centralize active dashboard switching and its side-effects (like zoom reset)
  const updateActiveId = useCallback((id: string | null) => {
    const outgoingId = activeIdRef.current;
    if (outgoingId && outgoingId !== id) {
      // Close open settings panels on the outgoing board. Inactive boards
      // stay mounted (display:none) but the settings panel portals to
      // document.body, so a flipped widget would otherwise float over the
      // new board and be impossible to dismiss.
      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== outgoingId) return d;
          if (d.linkedShareRole === 'viewer' && !d.linkedShareEnded) return d;
          if (!d.widgets.some((w) => w.flipped)) return d;
          lastLocalUpdateAt.current = Date.now();
          lastUpdateWasSettingsOnly.current = false;
          return {
            ...d,
            widgets: d.widgets.map((w) =>
              w.flipped ? { ...w, flipped: false } : w
            ),
          };
        })
      );
    }
    setActiveId(id);
    setZoom(1);
    // Auto-close annotation when switching dashboards — annotations are
    // board-local. The objects themselves live on the dashboard's
    // `annotationOverlay`, so switching boards naturally swaps which strokes
    // are visible.
    setAnnotationActive(false);
  }, []);

  // Same-device cache invalidation across user accounts. The dock cache in
  // localStorage is keyed by the uid that last wrote it; on mount we only
  // trust the cache when its uid matches the currently signed-in user or
  // when no uid has been recorded yet (legacy migration: data was written
  // by code before the cache-UID feature existed, so it belongs to whoever
  // is currently signed in). DashboardProvider is only mounted when `user`
  // is truthy (see App.tsx), so a sign-out → sign-in as a different user
  // remounts this component with a fresh user value.
  const dockCacheUidRaw =
    typeof window !== 'undefined'
      ? localStorage.getItem('classroom_dock_cache_uid')
      : null;
  // Trust localStorage when the recorded uid matches the current user OR
  // when no uid is recorded at all (legacy / first run of the cache-UID
  // feature). The latter is the migration path that lets long-time users
  // keep their hand-curated docks on first load of the new Firestore-sync
  // code instead of having them wiped.
  const dockCacheMatchesUser = user
    ? dockCacheUidRaw === null || dockCacheUidRaw === user.uid
    : dockCacheUidRaw === null;
  // True only when localStorage was explicitly written by a *different*
  // user — the cross-account-leak case where we must wipe before mounting.
  // Legacy null-uid data is preserved (see comment above).
  const dockCacheBelongsToOtherUser =
    !!user && dockCacheUidRaw !== null && dockCacheUidRaw !== user.uid;

  const [isDockInitialized, setIsDockInitialized] = useState<boolean>(() => {
    if (!dockCacheMatchesUser) return false;
    return localStorage.getItem('classroom_dock_initialized') === 'true';
  });
  // Keep a ref in sync so timeout callbacks can read the latest value without
  // capturing a stale closure.
  const isDockInitializedRef = useRef(isDockInitialized);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  isDockInitializedRef.current = isDockInitialized;

  const [visibleTools, setVisibleTools] = useState<
    (WidgetType | InternalToolType)[]
  >(() => {
    if (!dockCacheMatchesUser) return [];
    const saved = localStorage.getItem('classroom_visible_tools');
    if (saved) {
      try {
        return JSON.parse(saved) as (WidgetType | InternalToolType)[];
      } catch (e) {
        console.error('Failed to parse saved tools', e);
      }
    }
    return [];
  });

  const [libraryOrder, setLibraryOrder] = useState<
    (WidgetType | InternalToolType)[]
  >(() => {
    if (!dockCacheMatchesUser) return TOOLS.map((t) => t.type);
    const saved = localStorage.getItem('spartboard_library_order');
    if (saved) {
      try {
        return JSON.parse(saved) as (WidgetType | InternalToolType)[];
      } catch (e) {
        console.error('Failed to parse library order', e);
      }
    }
    return TOOLS.map((t) => t.type);
  });

  const [hiddenTools, setHiddenTools] = useState<
    (WidgetType | InternalToolType)[]
  >(() => {
    if (!dockCacheMatchesUser) return [];
    const saved = localStorage.getItem('spartboard_hidden_tools');
    if (saved) {
      try {
        return JSON.parse(saved) as (WidgetType | InternalToolType)[];
      } catch (e) {
        console.error('Failed to parse hidden tools', e);
      }
    }
    return [];
  });

  const [dockItems, setDockItems] = useState<DockItem[]>(() => {
    if (!dockCacheMatchesUser) return [];
    const saved = localStorage.getItem('classroom_dock_items');
    if (saved) {
      try {
        return JSON.parse(saved) as DockItem[];
      } catch (e) {
        console.error('Failed to parse saved dock items', e);
      }
    }
    // Fallback: migrate from visibleTools if available
    const savedTools = localStorage.getItem('classroom_visible_tools');
    if (savedTools) {
      try {
        const tools = JSON.parse(savedTools) as (
          WidgetType | InternalToolType
        )[];
        return migrateToDockItems(tools);
      } catch (e) {
        console.error('Failed to migrate tools to dock items', e);
      }
    }
    return [];
  });

  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  // True while the active board's autosave keeps failing and is being retried.
  const [saveRetrying, setSaveRetrying] = useState(false);
  const [migrated, setMigrated] = useState(false);
  // Guards against re-kicking off the localStorage→Firestore migration when
  // this effect re-runs before `migrated` flips true (the role-flag deps
  // below cause re-runs as `roleResolved`/`roleId`/`isStudentRole` resolve).
  // Scoped per-uid so a sign-out → sign-in as a different user re-arms it.
  const migrationStartedForUidRef = useRef<string | null>(null);
  // Per-uid guard so repeated empty snapshots or effect re-runs create only one default board.
  const defaultBoardStartedForUidRef = useRef<string | null>(null);
  const firstBoardOnlineRetryRef = useRef<(() => void) | null>(null);
  const userUidRef = useRef<string | undefined>(undefined);

  // Cross-device dock sync. `dockItems`, `libraryOrder`, and `isDockInitialized`
  // are mirrored to `/users/{uid}/userProfile/profile`. Hydration tracks two
  // separate things:
  //   - `dockHydrated` flips true once we've *attempted* the cloud read, even
  //     on failure. The local init effect below waits on this so it doesn't
  //     seed defaults before we know whether a cloud layout exists.
  //   - `dockHydrationOk` flips true only when the cloud read *succeeded* (doc
  //     present or confirmed-absent). The persistence effect requires this so
  //     a transient Firestore error during hydration doesn't let freshly-
  //     seeded defaults overwrite a real cloud layout that we just couldn't
  //     reach this session.
  const [dockHydrated, setDockHydrated] = useState(isAuthBypass);
  const [dockHydrationOk, setDockHydrationOk] = useState(isAuthBypass);
  const dockHydratedForUidRef = useRef<string | null>(null);
  // Coalesce rapid dock mutations (e.g. drag-reorders) into a single Firestore
  // write so we don't fire one setDoc per intermediate frame.
  const dockPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  // Serialized snapshot of the last dock state we wrote (or hydrated) to
  // Firestore. Used to skip the no-op write the persist effect would otherwise
  // fire immediately after hydration sets dockItems to the cloud value.
  const lastSavedDockDataRef = useRef<string | null>(null);

  const toastTimersRef = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  // Takes a toast id or a replaceKey.
  const removeToast = useCallback((id: string) => {
    const hit = (t: Toast) => t.id === id || t.replaceKey === id;
    setToasts((prev) =>
      prev.map((t) => (hit(t) ? { ...t, leaving: true } : t))
    );
    const timer = setTimeout(() => {
      toastTimersRef.current.delete(timer);
      setToasts((prev) => prev.filter((t) => !(t.leaving && hit(t))));
    }, TOAST_EXIT_MS);
    toastTimersRef.current.add(timer);
  }, []);

  const addToast = useCallback(
    (
      message: string,
      type: Toast['type'] = 'info',
      action?: Toast['action'],
      options?: { replaceKey?: string; persist?: boolean }
    ) => {
      const id = crypto.randomUUID();
      const replaceKey = options?.replaceKey;
      // Every surface that shows the not-your-class refusal gets the importer button.
      if (!action && message.includes(CLASS_NOT_TAUGHT_MESSAGE))
        action = {
          label: 'Import from ClassLink',
          onClick: openClassLinkImport,
          tourId: classLinkImportTourId,
        };
      setToasts((prev) => [
        ...(replaceKey
          ? prev.filter((t) => t.replaceKey !== replaceKey)
          : prev),
        { id, message, type, action, replaceKey },
      ]);
      if (action?.persist || options?.persist) return;
      // If there's an action, keep it longer (10s) so the user has time to click
      const duration = action ? 10000 : 3000;
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(timer);
        removeToast(id);
      }, duration);
      toastTimersRef.current.add(timer);
    },
    [removeToast]
  );

  // Register a module-level handler so silent Drive auth failures inside
  // `useGoogleDrive`'s catch blocks surface to the user. The hook can't call
  // `useDashboard()` directly (it's consumed by this provider, so the context
  // value isn't available yet at hook-call time), hence the singleton dispatch
  // pattern. See `hooks/useGoogleDrive.ts` for details.
  useEffect(() => {
    setDriveAuthErrorHandler(() => {
      addToast(
        'Google Drive connection expired — reconnect to keep things in sync.',
        'error',
        {
          label: 'Reconnect',
          onClick: async () => {
            const token = await refreshGoogleToken();
            if (token) {
              addToast('Google Drive session refreshed', 'success');
            } else {
              addToast('Failed to refresh Drive session', 'error');
            }
          },
        }
      );
    });
    return () => setDriveAuthErrorHandler(null);
  }, [addToast, refreshGoogleToken]);

  // Register a one-time toast for `global_permissions` snapshot failures.
  // AuthContext can't push toasts directly because DashboardContext (the
  // toast queue owner) consumes AuthContext — same provider-ordering
  // problem the Drive handler above solves. The latch lives in the
  // util so retry storms don't fan out repeated toasts. Refresh is the
  // user's only retry path; we don't try to auto-clear the latch.
  useEffect(() => {
    setGlobalPermissionsErrorHandler(() => {
      addToast(
        'Feature availability may not reflect current settings. Refresh to retry.',
        'error'
      );
    });
    return () => setGlobalPermissionsErrorHandler(null);
  }, [addToast]);

  useEffect(() => {
    setPointerWindowSyncFailureHandler(() => {
      addToast(
        "Some students' times did not save. Try again.",
        'error',
        undefined,
        {
          replaceKey: 'pointer-window-sync',
        }
      );
    });
    return () => setPointerWindowSyncFailureHandler(null);
  }, [addToast]);

  // Fire a toast (and clean the URL) when the user landed on /share-collection/
  // with no share ID. The initializer for hadEmptyShareCollectionUrl captures
  // this at mount time; addToast isn't available during state init, so we
  // surface the error here instead. hadEmptyShareCollectionUrl is a frozen
  // constant (never updated after init) so this effect fires exactly once.
  useEffect(() => {
    if (hadEmptyShareCollectionUrl) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state synced from an external system or reset on open
      addToast('Invalid share link — missing share id.', 'error');
      window.history.replaceState(null, '', '/');
    }
  }, [hadEmptyShareCollectionUrl, addToast]);

  // Surface a one-time notice when an AI Cloud Function couldn't read the
  // admin-configured Gemini model overrides from Firestore and fell back to
  // hardcoded defaults. The flag is plumbed through every AI response payload
  // via `_modelConfigUsedFallback` and consumed in `utils/ai.ts`. We only
  // notify on the most recent attempt — the latch in the helper de-dupes
  // until the user clicks "Reload to retry" (which reloads, re-arming).
  //
  // Gated to admins: non-admins can't act on the notice (the override is set
  // in Admin Settings) and the copy explicitly mentions "admin overrides".
  // Non-admins still get AI generation — they just don't see the warning.
  useEffect(() => {
    if (isAdmin !== true) {
      return;
    }
    setAiModelConfigFallbackHandler(() => {
      addToast(
        'AI is running with default models (admin overrides unavailable). Reload to retry.',
        'warning',
        {
          label: 'Reload',
          onClick: () => {
            resetAiModelConfigFallbackLatch();
            window.location.reload();
          },
        }
      );
    });
    return () => {
      setAiModelConfigFallbackHandler(null);
      // Reset the module-level latch on teardown so a re-mounted provider
      // (e.g. user signs out and a different user signs in without a full
      // page reload) still surfaces the toast on the next stale-config
      // attempt. Otherwise the latch would stay sticky across sessions.
      resetAiModelConfigFallbackLatch();
    };
  }, [addToast, isAdmin]);

  const [gradeFilter, setGradeFilter] = useState<GradeFilter>(() => {
    const saved = localStorage.getItem('spartboard_gradeFilter');
    const validFilters: GradeFilter[] = ['all', 'k-2', '3-5', '6-8', '9-12'];
    return saved && validFilters.includes(saved as GradeFilter)
      ? (saved as GradeFilter)
      : 'all';
  });

  const handleSetGradeFilter = useCallback((filter: GradeFilter) => {
    setGradeFilter(filter);
    localStorage.setItem('spartboard_gradeFilter', filter);
  }, []);

  /**
   * Returns the list of dock tools that should be used as defaults for the
   * current user's primary building, filtered so that only tools the user can
   * actually access (enabled, correct access level / beta list) are included.
   *
   * - When `selectedBuildings` is empty ("show all content"), returns all
   *   accessible tools from the TOOLS config.
   * - When a building is selected, returns the tools marked as default for
   *   that building in admin configuration.
   * - Falls back to `['time-tool']` when a building is selected but no
   *   building-specific defaults are found.
   */
  const getDefaultDockTools = useCallback((): (
    WidgetType | InternalToolType
  )[] => {
    // Same decision canAccessWidget makes: tiers, buildings and admin-default widgets included.
    const accessCtx = {
      isAdmin,
      email: user?.email,
      isBetaUser: (betaUsers: string[], email: string | null | undefined) =>
        isBetaUser(betaUsers, email, userRoles, roleId),
      userTier,
      selectedBuildings,
    };
    const isPermAccessible = (
      type: WidgetType | InternalToolType,
      perm: FeaturePermission | undefined
    ): boolean =>
      packageAllowsWidget(districtPackage ?? null, type) &&
      districtAllowsWidget(districtOffLists ?? null, type) &&
      resolveWidgetAccess(type, perm, accessCtx);

    // Build a Map for O(1) permission look-ups when iterating over TOOLS.
    const permByType = new Map<string, FeaturePermission>(
      (featurePermissions ?? []).map((p) => [p.widgetType, p])
    );

    // When no building is configured treat as "show all content" (project
    // convention: empty selectedBuildings = no building-based filtering).
    if (selectedBuildings.length === 0) {
      return TOOLS.filter((tool) => {
        return isPermAccessible(tool.type, permByType.get(tool.type));
      }).map((tool) => tool.type);
    }

    // Union dock defaults across *all* of the user's selected buildings.
    // A teacher with both "high" and "middle" selected should see widgets
    // marked as default for either — picking just `selectedBuildings[0]`
    // dropped half the relevant defaults and was a frequent cause of
    // near-empty docks on first sign-in.
    const tools: (WidgetType | InternalToolType)[] = [];

    (featurePermissions ?? []).forEach((perm) => {
      const rawDockDefaults = perm.config?.dockDefaults as
        Record<string, boolean> | undefined;

      // Canonicalize stored keys so legacy IDs (`orono-high-school`) still
      // match the canonical buildingIds (`high`). Without this, every
      // teacher would fall through to the `time-tool` fallback below,
      // because admin-panel writes from before canonicalization landed
      // are keyed on legacy IDs and `selectedBuildings` is always
      // canonicalized in AuthContext.
      const dockDefaults = rawDockDefaults
        ? canonicalizeBuildingKeyedRecord(rawDockDefaults)
        : undefined;

      const isDefaultForAnyBuilding =
        dockDefaults !== undefined &&
        selectedBuildings.some((bid) => dockDefaults[bid] === true);
      if (!isDefaultForAnyBuilding) return;

      // Only include tools that the current user can actually access,
      // mirroring the same checks performed by canAccessWidget / the dock.
      if (isPermAccessible(perm.widgetType, perm)) {
        tools.push(perm.widgetType);
      }
    });

    if (tools.length === 0) {
      tools.push('time-tool');
    }

    return tools;
  }, [
    featurePermissions,
    selectedBuildings,
    isAdmin,
    user,
    userRoles,
    roleId,
    userTier,
    districtPackage,
    districtOffLists,
  ]);

  // Empty-dock recovery: whenever the dock is empty after hydration,
  // refill it with building-aware defaults. Earlier iterations of this
  // effect gated by a once-per-session ref to "preserve a user's empty
  // dock," but the actual user experience is that an empty dock is
  // always wrong — there is no UI path to clear-and-refill, so an empty
  // dock is always either the migration bug, a failed hydration, or a
  // user attempting to clean up who has no way back. Always refill.
  useEffect(() => {
    if (isAuthBypass) return;
    if (!dockHydrated) return;
    // Don't refill while the new-user wizard is still on screen — its picks
    // would be clobbered the moment dockItems briefly equals [] during the
    // setDockItems → persist round-trip. The wizard's atomic write owns dock
    // state until setupCompleted flips true.
    if (!setupCompleted) return;
    // Don't fire mid-hydration. The init effect below handles the seed/
    // preserve decision once on first run; this recovery effect is for the
    // *steady state* (user emptied their dock, an error left it bare, etc.).
    // Without this guard, the transient `dockItems = []` window between
    // cloud-hydration kicking off and `setIsDockInitialized(true)` landing
    // could trigger a default refill that races the cloud read.
    if (!isDockInitialized) return;
    if (dockItems.length > 0) return;
    // Wait for permissions when a building is selected — otherwise we'd
    // seed using an empty permission set and land on the `['time-tool']`
    // fallback, which is exactly the empty-feeling state we're trying to
    // escape from. With no building selected, the function falls back to
    // "show all accessible tools" and is safe to call immediately.
    if (
      (selectedBuildings.length > 0 &&
        (featurePermissions ?? []).length === 0) ||
      isAdmin === null
    ) {
      return;
    }
    const defaultTools = getDefaultDockTools();
    if (defaultTools.length === 0) return;
    const defaultDock = migrateToDockItems(defaultTools);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state synced from an external system or reset on open
    setDockItems(defaultDock);
    setVisibleTools(defaultTools);
    setIsDockInitialized(true);
    localStorage.setItem('classroom_dock_items', JSON.stringify(defaultDock));
    localStorage.setItem(
      'classroom_visible_tools',
      JSON.stringify(defaultTools)
    );
    localStorage.setItem('classroom_dock_initialized', 'true');
  }, [
    dockHydrated,
    setupCompleted,
    isDockInitialized,
    dockItems.length,
    selectedBuildings,
    featurePermissions,
    isAdmin,
    getDefaultDockTools,
  ]);

  useEffect(() => {
    if (isDockInitialized) return;
    // Wait for the Firestore hydration to finish so we don't seed default
    // building tools on top of a cloud-synced dock layout from another device.
    if (!dockHydrated) return;
    // During first-run setup the wizard owns dock state — don't let this
    // effect seed defaults underneath it. Once handleFinish writes the
    // atomic profile and setupCompleted flips, hydration will see the
    // wizard's selections in localStorage and take the preserve branch.
    if (!setupCompleted) return;

    // If the user already has a saved dock layout/tool visibility in
    // localStorage, preserve it and mark init complete instead of overwriting
    // with building defaults. This keeps dock customizations intact when
    // creating or switching boards.
    const savedDockRaw = localStorage.getItem('classroom_dock_items');
    const savedVisibleToolsRaw = localStorage.getItem(
      'classroom_visible_tools'
    );
    const hasPersistedDockState =
      savedDockRaw !== null || savedVisibleToolsRaw !== null;

    if (hasPersistedDockState) {
      try {
        // Re-hydrate state explicitly from localStorage rather than
        // trusting the useState initializers — the initializers gate on
        // `dockCacheMatchesUser`, and a future tightening of that check
        // could leave state empty here without this fallback. Belt-and-
        // suspenders: the initializers normally cover this, but the cost
        // of an extra setState call is negligible and the cost of an
        // empty dock is a user-visible regression.
        if (savedDockRaw !== null) {
          const parsedDock = JSON.parse(savedDockRaw) as DockItem[];
          // eslint-disable-next-line react-hooks/set-state-in-effect -- state synced from an external system or reset on open
          setDockItems(parsedDock);
          // Derive visibleTools from dockItems so the two stores stay in
          // sync — folder items count as visible too.
          const derivedVisible = parsedDock.flatMap((item) =>
            item.type === 'tool' ? item.toolType : item.folder.items
          );
          setVisibleTools(derivedVisible);
        } else if (savedVisibleToolsRaw !== null) {
          const parsedTools = JSON.parse(savedVisibleToolsRaw) as (
            WidgetType | InternalToolType
          )[];
          setVisibleTools(parsedTools);
          setDockItems(migrateToDockItems(parsedTools));
        }
        setIsDockInitialized(true);
        localStorage.setItem('classroom_dock_initialized', 'true');
        return;
      } catch (err) {
        console.warn('Failed to hydrate saved dock state, using defaults', err);
      }
    }

    // Safety timeout: if we are stuck waiting for some reason after 5 seconds, fallback.
    // Uses isDockInitializedRef so the callback always reads the latest value even
    // if the effect closure has gone stale.  The timer also captures getDefaultDockTools
    // so the fallback uses the same access-filtering logic as the normal init path.
    const initTimer = setTimeout(() => {
      if (!isDockInitializedRef.current) {
        console.warn('Dock init timeout - using defaults');
        const fallbackTools = getDefaultDockTools();
        const fallbackDock = migrateToDockItems(fallbackTools);
        setDockItems(fallbackDock);
        setVisibleTools(fallbackTools);
        setIsDockInitialized(true);
        localStorage.setItem('classroom_dock_initialized', 'true');
        localStorage.setItem(
          'classroom_dock_items',
          JSON.stringify(fallbackDock)
        );
        localStorage.setItem(
          'classroom_visible_tools',
          JSON.stringify(fallbackTools)
        );
      }
    }, 5000);

    // When a building is selected we need to wait for permissions to load
    // before we can apply building-specific defaults.  When no building is
    // selected (empty array = "show all content") we can initialize immediately
    // using all accessible tools without waiting.
    // Admin status decides admin-default widgets, so wait for it too.
    if (
      (selectedBuildings.length > 0 &&
        (featurePermissions ?? []).length === 0) ||
      isAdmin === null
    ) {
      // Still loading permissions for a specific building – keep the safety
      // timer running but allow the effect to be cleaned up if the component
      // unmounts first.
      return () => clearTimeout(initTimer);
    }

    const defaultTools = getDefaultDockTools();
    const defaultDock = migrateToDockItems(defaultTools);
    setDockItems(defaultDock);
    setVisibleTools(defaultTools);
    setIsDockInitialized(true);
    localStorage.setItem('classroom_dock_initialized', 'true');
    localStorage.setItem('classroom_dock_items', JSON.stringify(defaultDock));
    localStorage.setItem(
      'classroom_visible_tools',
      JSON.stringify(defaultTools)
    );

    clearTimeout(initTimer);
    return () => clearTimeout(initTimer);
  }, [
    isDockInitialized,
    dockHydrated,
    setupCompleted,
    featurePermissions,
    selectedBuildings,
    isAdmin,
    getDefaultDockTools,
  ]);

  // Hydrate dock state from Firestore on sign-in. The userProfile doc is the
  // cross-device source of truth; localStorage is a cache that gives instant
  // initial paint and survives offline launches. Order of precedence:
  //   1. Firestore userProfile.dockItems (cloud, authoritative).
  //   2. localStorage (this device's last-known layout).
  //   3. Default building seeding via the effect above (truly new users).
  // Runs once per uid; resets on sign-out / user switch via the cleanup effect below.
  useEffect(() => {
    if (isAuthBypass) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state synced from an external system or reset on open
      setDockHydrated(true);
      setDockHydrationOk(true);
      return;
    }
    if (!user || !profileLoaded) return;
    if (dockHydratedForUidRef.current === user.uid) return;
    dockHydratedForUidRef.current = user.uid;

    let cancelled = false;
    let settled = false;
    // A hung read must not wedge the dock: unblock the init/recovery effects
    // from cache or defaults while leaving dockHydrationOk false.
    const hydrationTimer = setTimeout(() => {
      if (!cancelled && !settled) setDockHydrated(true);
    }, DOCK_HYDRATION_TIMEOUT_MS);
    void (async () => {
      let succeeded = false;
      try {
        const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
        const snap = await getDoc(profileRef);
        if (cancelled) return;
        const data = snap.exists()
          ? (snap.data() as Partial<UserProfile>)
          : null;

        const cloudDock =
          data && Array.isArray(data.dockItems) ? data.dockItems : null;
        const cloudLibrary =
          data && Array.isArray(data.libraryOrder) ? data.libraryOrder : null;
        const cloudInitialized =
          data && typeof data.dockInitialized === 'boolean'
            ? data.dockInitialized
            : null;

        if (cloudDock !== null) {
          // Cloud has authoritative state — overwrite local state and cache.
          setDockItems(cloudDock);
          localStorage.setItem(
            'classroom_dock_items',
            JSON.stringify(cloudDock)
          );

          // Derive visibleTools from cloud dockItems so the two stores stay
          // in sync. Folder items count as visible too.
          const derivedVisible = cloudDock.flatMap((item) =>
            item.type === 'tool' ? item.toolType : item.folder.items
          );
          setVisibleTools(derivedVisible);
          localStorage.setItem(
            'classroom_visible_tools',
            JSON.stringify(derivedVisible)
          );
        }
        if (cloudLibrary !== null) {
          setLibraryOrder(cloudLibrary);
          localStorage.setItem(
            'spartboard_library_order',
            JSON.stringify(cloudLibrary)
          );
        }
        const cloudHidden =
          data && Array.isArray(data.hiddenTools) ? data.hiddenTools : null;
        if (cloudHidden !== null) {
          setHiddenTools(cloudHidden);
          localStorage.setItem(
            'spartboard_hidden_tools',
            JSON.stringify(cloudHidden)
          );
        }
        // A non-empty cloud dock is itself proof of initialization. The
        // explicit `dockInitialized` flag landed later than the dock-sync
        // feature, so existing users who set up their dock before that
        // commit have dockItems but no flag — without this fallback, on
        // a new device the init effect would seed building defaults on top
        // of their real layout. The next dock mutation will persist the
        // explicit flag via the persist effect below; we don't fire an
        // extra setDoc here just to backfill (saves a per-load write).
        //
        // An *explicit* `dockInitialized: false` still takes precedence
        // over the inference — that's the documented escape hatch for
        // re-onboarding a user (admin tool or Cloud Function writes false
        // while leaving the existing dockItems intact).
        const inferredInitialized =
          cloudInitialized !== false &&
          (cloudInitialized === true ||
            (cloudDock !== null && cloudDock.length > 0));
        if (inferredInitialized) {
          setIsDockInitialized(true);
          localStorage.setItem('classroom_dock_initialized', 'true');
        }
        // Claim the cache for this user so subsequent reloads on the same
        // device trust the localStorage cache and skip straight to the
        // cloud-synced state.
        localStorage.setItem('classroom_dock_cache_uid', user.uid);
        // Seed the saved-snapshot ref to whatever we just hydrated so the
        // persist effect doesn't immediately fire a redundant write back to
        // Firestore with the exact same payload.
        lastSavedDockDataRef.current = JSON.stringify({
          dockItems: cloudDock ?? null,
          libraryOrder: cloudLibrary ?? null,
          hiddenTools: cloudHidden ?? null,
        });
        succeeded = true;
      } catch (err) {
        // Leave dockHydrationOk false so we don't push defaults over a real
        // cloud layout we just couldn't reach. The init effect still proceeds
        // (via dockHydrated) so the user keeps a functional dock from cache
        // or admin defaults; a future refresh will retry the read.
        console.error('[DashboardContext] Failed to hydrate dock state:', err);
        // Allow another attempt if the user refreshes — drop the per-uid lock.
        if (dockHydratedForUidRef.current === user.uid) {
          dockHydratedForUidRef.current = null;
        }
      } finally {
        settled = true;
        clearTimeout(hydrationTimer);
        if (!cancelled) {
          setDockHydrated(true);
          if (succeeded) setDockHydrationOk(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(hydrationTimer);
      // Cancelled mid-flight (profileLoaded flips false→true right after the
      // provider mounts): release the per-uid lock so the re-run hydrates.
      if (!settled && dockHydratedForUidRef.current === user.uid) {
        dockHydratedForUidRef.current = null;
      }
    };
  }, [user, profileLoaded]);

  // Persist dock state to Firestore whenever it changes locally. Gated on
  // `dockHydrationOk` so a transient cloud-read failure doesn't let local
  // defaults overwrite the user's real layout. The 500ms debounce coalesces
  // rapid mutations (drag-reorders, multi-toggle bursts) into a single write.
  useEffect(() => {
    if (isAuthBypass || viewAsSuppressesBackgroundWrites()) return;
    if (!user || !dockHydrationOk) return;
    // Only mirror to the cloud once the dock has actually been seeded —
    // otherwise we'd write empty arrays during the brief pre-seed window.
    if (!isDockInitialized) return;

    // Skip the redundant post-hydration write: if the current state matches
    // the last snapshot we saved or hydrated, there's nothing to persist.
    const serialized = JSON.stringify({ dockItems, libraryOrder, hiddenTools });
    if (serialized === lastSavedDockDataRef.current) return;

    if (dockPersistTimerRef.current !== null) {
      clearTimeout(dockPersistTimerRef.current);
    }
    const uid = user.uid;
    dockPersistTimerRef.current = setTimeout(() => {
      dockPersistTimerRef.current = null;
      const previouslySaved = lastSavedDockDataRef.current;
      // Mark as written up front so an edit reverted mid-flight is not skipped as "unchanged".
      lastSavedDockDataRef.current = serialized;
      const profileRef = doc(db, 'users', uid, 'userProfile', 'profile');
      // `merge: true` is mandatory: AuthContext also writes this doc (see the
      // UserProfile ownership contract in types.ts). A non-merge write here
      // would clobber Auth-owned fields like `selectedBuildings`/`language`.
      void setDoc(
        profileRef,
        {
          dockItems,
          libraryOrder,
          hiddenTools,
          dockInitialized: true,
        },
        { merge: true }
      ).catch((err: unknown) => {
        if (lastSavedDockDataRef.current === serialized) {
          lastSavedDockDataRef.current = previouslySaved;
        }
        console.error('[DashboardContext] Failed to persist dock state:', err);
      });
    }, 500);

    return () => {
      if (dockPersistTimerRef.current !== null) {
        clearTimeout(dockPersistTimerRef.current);
        dockPersistTimerRef.current = null;
      }
    };
  }, [
    user,
    dockHydrationOk,
    isDockInitialized,
    dockItems,
    libraryOrder,
    hiddenTools,
  ]);

  // Drop any stale dock localStorage entries left behind by a *previous
  // user* on this device. Legacy localStorage with no recorded uid is
  // preserved — those entries belong to the currently signed-in user (they
  // were written by code that predates the cache-UID feature) and the
  // initializers will have already loaded them into state.
  //
  // Cross-user leak protection is primarily handled by the uid-gated
  // initializers above; this just keeps localStorage tidy and claims the
  // cache for the current user. A second user-switch in the same tab
  // session is impossible because DashboardProvider is conditionally
  // mounted on `user` (App.tsx) and remounts on each sign-in.
  const dockCacheCleanedRef = useRef(false);
  useEffect(() => {
    if (isAuthBypass) return;
    if (dockCacheCleanedRef.current) return;
    dockCacheCleanedRef.current = true;
    if (!user) return;
    if (dockCacheBelongsToOtherUser) {
      localStorage.removeItem('classroom_dock_items');
      localStorage.removeItem('classroom_visible_tools');
      localStorage.removeItem('classroom_dock_initialized');
      localStorage.removeItem('spartboard_library_order');
      localStorage.removeItem('spartboard_hidden_tools');
    }
    // Claim the cache for this user so subsequent reloads trust the
    // localStorage cache and skip straight to the cloud-synced state. The
    // hydration/persistence effects below keep this in sync on every
    // write — this is just the initial claim.
    localStorage.setItem('classroom_dock_cache_uid', user.uid);
  }, [dockCacheBelongsToOtherUser, user]);

  // --- ROSTER LOGIC ---
  const {
    rosters,
    viewerRosterId,
    addRoster,
    updateRoster,
    deleteRoster,
    setViewerRoster,
    setAbsentStudents,
    appendRosterGroups,
  } = useRosters(user);

  // Refs to prevent race conditions
  const lastLocalUpdateAt = useRef<number>(0);
  // True when the most recent dashboard change was a settings-only update
  // (e.g. spotlight/maximize toggle).  Used to apply a faster Firestore
  // write debounce for these small, high-priority changes.
  const lastUpdateWasSettingsOnly = useRef<boolean>(false);
  // Set true by a remote-originated control write to bypass the auto-save
  // debounce for that one scheduling pass; consumed (reset) inside the effect.
  const pendingImmediateWrite = useRef<boolean>(false);
  // Counter (not boolean) to correctly track overlapping in-flight saves
  const pendingSaveCountRef = useRef<number>(0);
  // Boards switched away from, by id, until their queued and unsaved edits land.
  const parkedBoardsRef = useRef(new Map<string, ParkedBoard>());
  // Recent server `updatedAt` values per board, from snapshots.
  const seenUpdatedAtsRef = useRef(new Map<string, number[]>());
  // How many distinct `updatedAt` values each board's snapshots have shown, in arrival order.
  const seenCountsRef = useRef(new Map<string, number>());
  // Older generations a resumed board's baseline still answers to, valid while the generation stays at `anchor`.
  const resumedGenerationsRef = useRef<{
    anchor: number;
    generations: ReadonlySet<number>;
  }>({ anchor: -1, generations: new Set() });
  // Tracks Drive file IDs for PII supplements per dashboard to enable in-place updates
  const piiDriveFileIdRef = useRef<Map<string, string>>(new Map());
  // Latest PII supplement known for each board. Firestore only ever holds the
  // scrubbed copy, so any server snapshot this device adopts must be re-overlaid
  // or a roster disappears the moment a snapshot replaces a widget's config.
  const dashboardPiiRef = useRef<Map<string, CachedPiiSupplement>>(new Map());
  // Bumped whenever a stale supplement entry is dropped, so the Drive restore
  // effect re-reads the authoritative copy instead of waiting for a board switch.
  const [piiRestoreNonce, setPiiRestoreNonce] = useState(0);
  // Lunch Count sends whose notes another device wrote; each is re-read from Drive once.
  const lunchNotesReadRef = useRef<Set<string>>(new Set());
  // Per board, the Drive copy a backup read to keep another device's lunch notes, by the sent list it was read for.
  const lunchNotesKeptRef = useRef<Map<string, LunchNotesRead>>(new Map());
  // Boards whose names were cleared here but whose `{}` Drive write has not landed; restores skip them.
  const pendingPiiClearRef = useRef<Set<string>>(new Set());
  // Boards whose cached supplement holds quiz Scoreboard teams Drive hasn't got yet.
  const piiNotOnDriveRef = useRef<Set<string>>(new Set());
  // `updatedAt` values this device itself wrote. A transaction write bypasses
  // the local mutation queue, so its own commit arrives as a real snapshot
  // (hasPendingWrites === false) that would otherwise be mistaken for a remote
  // edit and blind-adopted over local state.
  const selfWrittenUpdatedAtRef = useRef<Set<number>>(new Set());
  const rememberSelfWrite = useCallback((updatedAt: number) => {
    const seen = selfWrittenUpdatedAtRef.current;
    seen.add(updatedAt);
    // Bounded: only the most recent writes can still be in flight.
    while (seen.size > 20) seen.delete(seen.values().next().value as number);
  }, []);
  // Tracks widget IDs added locally but not yet confirmed by a server snapshot
  const locallyAddedWidgetIds = useRef<Set<string>>(new Set());
  // Widget ids this tab's board saves sent, so the snapshot merge can tell a delete here from an add elsewhere.
  const recentlySavedWidgetIds = useRef(new RecentlySavedWidgetIds());

  // Sync refs during render (safe — refs are mutable containers, not state)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  activeIdRef.current = activeId;
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  dashboardsRef.current = dashboards;

  // --- DRIVE WRAPPERS & CALLBACKS ---

  // Backs up PII before a caller scrubs it for Firestore; throws so callers abort rather than silently lose it.
  const backupDashboardPIIToDrive = useCallback(
    async (board: Dashboard): Promise<void> => {
      let dashboard = board;
      // A Lunch Count send whose notes never loaded here keeps Drive's copy; unread, the file is left alone.
      let keepDriveFile = false;
      const lackingKey = driveService ? lackingLunchNotesKey(board) : null;
      if (driveService && lackingKey) {
        try {
          // Drive's notes stand until the sent list changes; a miss is re-read at most once a minute.
          const known = lunchNotesKeptRef.current.get(board.id);
          const now = Date.now();
          const fresh = lunchNotesReadFresh(known, lackingKey, now);
          const drivePii = fresh
            ? known.drivePii
            : await readPiiSupplement(
                driveService,
                board.id,
                piiDriveFileIdRef.current
              );
          dashboard = keepDriveLunchNotes(board, drivePii);
          lunchNotesKeptRef.current.set(board.id, {
            key: lackingKey,
            drivePii,
            readAt: fresh ? known.readAt : now,
            complete: lackingLunchNotesKey(dashboard) === null,
          });
        } catch (e) {
          console.warn('[PII] Could not read the Drive copy to keep:', e);
          keepDriveFile = true;
        }
      }
      const cached = dashboardPiiRef.current.get(dashboard.id);
      if (!dashboardHasPII(dashboard)) {
        if (keepDriveFile) return;
        // Nothing cached means the names were never loaded here (or a snapshot dropped them), not cleared; writing {} would wipe another device's copy.
        const clearPending = pendingPiiClearRef.current.has(dashboard.id);
        if (
          !clearPending &&
          (!cached || Object.keys(cached.supplement).length === 0)
        )
          return;
        // Names were cleared — overwrite any existing supplement so old ones aren't merged back.
        dashboardPiiRef.current.delete(dashboard.id);
        const staleFileId = piiDriveFileIdRef.current.get(dashboard.id);
        if (!staleFileId) {
          pendingPiiClearRef.current.delete(dashboard.id);
          return;
        }
        // Stays pending until the clear lands, so a failed or offline clear is retried on the next save.
        pendingPiiClearRef.current.add(dashboard.id);
        if (driveService) {
          try {
            await writePiiFile(
              driveService,
              dashboard.id,
              staleFileId,
              new Blob(['{}'], { type: 'application/json' })
            );
            pendingPiiClearRef.current.delete(dashboard.id);
            // Once cleared, forget the file so later saves don't re-upload {} on every debounce.
            piiDriveFileIdRef.current.delete(dashboard.id);
          } catch (e) {
            console.warn('[PII] Could not clear stale PII supplement:', e);
          }
        }
        return;
      }
      // Quiz Scoreboard teams can be sent again, so without Drive they stay on screen (via the cache) and the save goes on.
      const onlyQuizTeams = !dashboardHasPII(dashboard, {
        includeScoreboard: false,
      });
      const keepQuizTeamsLocal = () => {
        dashboardPiiRef.current.set(
          dashboard.id,
          stampPiiVersions(dashboard, extractDashboardPII(dashboard))
        );
        piiNotOnDriveRef.current.add(dashboard.id);
      };
      if (!driveService) {
        if (onlyQuizTeams) return keepQuizTeamsLocal();
        // No live Drive connection — abort rather than scrub PII with nowhere to back it up.
        // `authError` fires the latched "Reconnect" toast so the abort is actionable, not just loud.
        throw authError(
          '[PII] Aborted dashboard save because Google Drive is not connected — PII supplement cannot be backed up'
        );
      }

      if (keepDriveFile) {
        if (onlyQuizTeams) return keepQuizTeamsLocal();
        throw new Error(
          '[PII] Aborted dashboard save because PII supplement could not be saved to Drive'
        );
      }
      const pii = extractDashboardPII(dashboard);
      // Unchanged since this device last wrote or read it: rewriting would put this copy over a newer one from another device.
      if (
        cached &&
        !piiNotOnDriveRef.current.has(dashboard.id) &&
        stableStringify(cached.supplement) === stableStringify(pii)
      ) {
        dashboardPiiRef.current.set(
          dashboard.id,
          stampPiiVersions(dashboard, pii)
        );
        return;
      }
      const blob = new Blob([JSON.stringify(pii)], {
        type: 'application/json',
      });
      const existingPiiFileId = piiDriveFileIdRef.current.get(dashboard.id);
      try {
        const savedId = await writePiiFile(
          driveService,
          dashboard.id,
          existingPiiFileId,
          blob
        );
        if (savedId !== existingPiiFileId) {
          piiDriveFileIdRef.current.set(dashboard.id, savedId);
        }
        pendingPiiClearRef.current.delete(dashboard.id);
        piiNotOnDriveRef.current.delete(dashboard.id);
        // Only once Drive holds it: a cache stamped with unsaved versions reads as another device's edit and triggers a Drive restore over the local text.
        dashboardPiiRef.current.set(
          dashboard.id,
          stampPiiVersions(dashboard, pii)
        );
      } catch (e) {
        console.error('[PII] Failed to save PII supplement to Drive:', e);
        if (onlyQuizTeams) return keepQuizTeamsLocal();
        // Rejecting stops callers' success toasts/ref updates/localStorage removal from firing.
        throw new Error(
          '[PII] Aborted dashboard save because PII supplement could not be saved to Drive',
          { cause: e }
        );
      }
    },
    [driveService]
  );

  // Reads one widget's names straight from Drive; null when Drive isn't connected or the board doesn't hold the widget, {} when it holds none.
  const readWidgetPii = useCallback(
    async (
      widgetId: string,
      boardId: string
    ): Promise<Record<string, unknown> | null> => {
      if (!driveService) return null;
      // By board id: a copied board keeps its widget ids, and must never read the original's notes.
      const board = dashboardsRef.current.find((d) => d.id === boardId);
      if (!board?.widgets.some((w) => w.id === widgetId)) return null;
      const pii = await readPiiSupplement(
        driveService,
        board.id,
        piiDriveFileIdRef.current
      );
      const entry: unknown = pii[widgetId];
      return typeof entry === 'object' && entry !== null
        ? (entry as Record<string, unknown>)
        : {};
    },
    [driveService]
  );

  // The offline fallback write is not awaited, so its rejection lands long
  // after the save resolved and the baseline advanced. Re-arm the unsaved
  // window (which the beforeunload flush gates on) and tell the teacher.
  const handleDeferredWriteFailed = useCallback(
    (err: unknown) => {
      console.error('Queued offline save failed:', err);
      oldestUnsavedEditAtRef.current ??= Date.now();
      addToast('Failed to sync changes', 'error');
    },
    [addToast]
  );

  const saveDashboard = useCallback(
    async (
      withTourWidgets: Dashboard,
      baseline?: SaveBaseline,
      // Teardown flushes pass this: the page is already going away, so the two
      // Drive round-trips below would run out the clock before Firestore is
      // even reached. The PII backup still fires, just unawaited.
      options?: {
        skipDrive?: boolean;
        createOnly?: boolean;
        shouldWrite?: () => boolean;
      }
    ): Promise<number> => {
      // View as never autosaves boards (plan D11); the tab edits a local copy.
      if (isViewAsTab) return Date.now();
      // An abandoned flush must not touch Drive or Firestore.
      if (options?.shouldWrite && !options.shouldWrite()) return 0;
      const dashboard = withoutTransient(withTourWidgets);
      // Always save to Firestore for real-time sync
      let driveFileId = dashboard.driveFileId;
      const createOnly = options?.createOnly === true;
      const skipDrive = options?.skipDrive === true;

      // MANDATE: Save to Drive for non-admins (full dashboard with PII goes to Drive)
      if (!skipDrive && !createOnly && !isAdmin && driveService) {
        try {
          // Only perform immediate export if it's a new dashboard or doesn't have an ID yet
          // Background effect handles ongoing sync
          driveFileId ??= await driveService.exportDashboard(dashboard);
        } catch (e) {
          console.error('Failed to export to Drive during save:', e);
        }
      }

      if (options?.shouldWrite && !options.shouldWrite()) return 0;
      // Teardown skips the awaits, not the backup itself: scrubbing PII into
      // Firestore without refreshing the Drive copy resurrects stale rosters.
      // A create-only write may lose to another tab; background sync exports once the board exists.
      if (createOnly) {
        // No Drive work.
      } else if (skipDrive) {
        void backupDashboardPIIToDrive(dashboard).catch((e) =>
          console.error('[PII] Teardown PII backup failed:', e)
        );
      } else {
        await backupDashboardPIIToDrive(dashboard);
      }

      // CRITICAL: Strip all student PII before writing to Firestore.
      // Custom widget names (firstNames, lastNames, completedNames, etc.) must
      // NEVER reach Firestore — they are preserved in Drive only.
      const scrubbed = scrubDashboardPII(dashboard);

      // The baseline is built from unscrubbed local widgets, so scrub it the
      // same way. Otherwise a widget still on its initial config (no `version`
      // yet) falls to the config deep-compare and reads as locally changed on
      // every save purely because the baseline still carries its roster.
      const scrubbedBaseline = baseline && {
        ...baseline,
        widgets: scrubWidgetsPII(baseline.widgets.filter(isSavedWidget)),
      };

      const settleSaved = recentlySavedWidgetIds.current.begin(
        dashboard.id,
        dashboard.widgets.map((w) => w.id)
      );
      try {
        const updatedAt = await saveDashboardFirestore(
          {
            ...scrubbed,
            driveFileId,
          },
          scrubbedBaseline,
          handleDeferredWriteFailed,
          createOnly,
          options?.shouldWrite
        );
        if (options?.shouldWrite && !options.shouldWrite()) return 0;
        if (updatedAt > 0) rememberSelfWrite(updatedAt);
        return updatedAt;
      } finally {
        settleSaved();
      }
    },
    [
      isAdmin,
      driveService,
      saveDashboardFirestore,
      backupDashboardPIIToDrive,
      rememberSelfWrite,
      handleDeferredWriteFailed,
    ]
  );
  // Read through a ref so a Drive token refresh doesn't re-run the dashboards subscription.
  const saveDashboardRef = useRef(saveDashboard);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  saveDashboardRef.current = saveDashboard;

  /**
   * Persist a couple of named board fields without touching the rest of the
   * document. Used by paths that change one thing on a board that may not be
   * the active one — there is no save baseline for those, so a whole-document
   * write would blind-overwrite every widget with a stale in-memory copy.
   * Mirrors pinBoard / moveBoardToCollection.
   */
  const updateDashboardFields = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- existing deps kept to preserve callback identity
    async (dashboard: Dashboard, fields: Record<string, unknown>) => {
      if (isViewAsTab) return;
      if (isAuthBypass) {
        await saveDashboard(dashboard);
        return;
      }
      if (!user?.uid) return;
      try {
        await updateDoc(
          doc(db, 'users', user.uid, 'dashboards', dashboard.id),
          { ...fields, updatedAt: Date.now() }
        );
      } catch (err) {
        // A board created moments ago may not have reached Firestore yet;
        // updateDoc cannot create it, so write the whole document instead.
        if ((err as { code?: unknown } | null)?.code !== 'not-found') throw err;
        await saveDashboard(dashboard);
      }
    },
    [user?.uid, saveDashboard]
  );

  // A first board still on SpartBoard's default takes the admin's district or building default:
  // once when the app has just made it, and again when the teacher saves a first building (D24, D25).
  const restyledFirstBoard = useRef(false);
  const lastBuildingsKey = useRef<string | null>(null);
  const buildingsKey = selectedBuildings.join(',');
  const restyleFirstBoard = useEffectEvent(() => {
    // Saved buildings arrive with the profile; before that, an empty list isn't "no building yet".
    if (!user || isViewAsTab || !profileLoaded) return;
    const before = lastBuildingsKey.current;
    lastBuildingsKey.current = buildingsKey;
    const firstBuildingSaved = before === '' && buildingsKey !== '';
    const justMade =
      !restyledFirstBoard.current &&
      dashboards.length === 1 &&
      Date.now() - (dashboards[0]?.createdAt ?? 0) < FRESH_BOARD_MS;
    if (!firstBuildingSaved && !justMade) return;
    restyledFirstBoard.current = true;
    const buildings = selectedBuildings;
    void loadBoardBackgroundDefaults().then((defaults) => {
      // The district default may already be on it from when the app made it, before any building.
      const appSet =
        firstBuildingSaved && defaults.district ? [defaults.district] : [];
      const board = firstBoardOnDefault(dashboards, appSet);
      if (!board) return;
      const background = defaultBackgroundFor(defaults, buildings);
      if (background === board.background) return;
      setDashboards((prev) =>
        prev.map((d) =>
          d.id === board.id && d.background === board.background
            ? { ...d, background }
            : d
        )
      );
      updateDashboardFields({ ...board, background }, { background }).catch(
        (err: unknown) => logError('DashboardContext.restyleFirstBoard', err)
      );
    });
  });
  useEffect(() => {
    if (!loading) restyleFirstBoard();
  }, [loading, buildingsKey, dashboards.length, profileLoaded]);

  const saveDashboards = useCallback(
    // `previous` is each board as this tab last had it, so the write merges per widget instead of overwriting.
    async (withTourWidgets: Dashboard[], previous?: Dashboard[]) => {
      if (isViewAsTab) return;
      const dashboardsToSave = withTourWidgets.map(withoutTransient);
      const baselines = previous
        ? new Map(previous.map((d) => [d.id, saveBaselineOf(d)]))
        : undefined;
      // Must run before the scrub below — admins never get the background export further down.
      await Promise.all(dashboardsToSave.map(backupDashboardPIIToDrive));

      // For plural saves (like reordering), we'll do Firestore first.
      // CRITICAL: Scrub PII from every dashboard before writing to Firestore.
      const settleSaved = dashboardsToSave.map((d) =>
        recentlySavedWidgetIds.current.begin(
          d.id,
          d.widgets.map((w) => w.id)
        )
      );
      try {
        await saveDashboardsFirestore(
          dashboardsToSave.map(scrubDashboardPII),
          baselines,
          handleDeferredWriteFailed
        );
      } finally {
        for (const settle of settleSaved) settle();
      }

      // Then background sync to Drive
      if (!isAdmin && driveService) {
        void (async () => {
          for (const db of dashboardsToSave) {
            try {
              await driveService.exportDashboard(db);
            } catch (e) {
              console.error(
                `Failed to export dashboard ${db.name} to Drive:`,
                e
              );
            }
          }
        })();
      }
    },
    [
      isAdmin,
      driveService,
      saveDashboardsFirestore,
      backupDashboardPIIToDrive,
      handleDeferredWriteFailed,
    ]
  );

  const handleDeleteDashboard = useCallback(
    async (id: string) => {
      const dashboard = dashboards.find((d) => d.id === id);
      if (!isAdmin && driveService && dashboard?.driveFileId) {
        try {
          await driveService.deleteFile(dashboard.driveFileId);
        } catch (e) {
          console.error('Failed to delete dashboard from Drive:', e);
        }
      }
      await deleteDashboardFirestore(id);
      // Clear stale PII file ID to prevent failed in-place update attempts
      piiDriveFileIdRef.current.delete(id);
    },
    [isAdmin, driveService, dashboards, deleteDashboardFirestore]
  );

  const handleShareDashboard = useCallback(
    async (
      withTourWidgets: Dashboard,
      intendedMode?: SharedBoardImportMode,
      plcId?: string
    ): Promise<string> => {
      const dashboard = withoutTransient(withTourWidgets);
      // MANDATE: Share through Google Drive if available for non-admins.
      // Drive shares are one-time exports — they don't support live sync,
      // and we intentionally don't tag the local dashboard as `owner`.
      // Drive-backed shares are always Copy-mode on the receiving end;
      // intendedMode is ignored here. PLC-scoped shares deliberately
      // bypass the Drive path — the surfacing surface (PLC Dashboard
      // Shared Boards tab) reads from Firestore, so a Drive-only share
      // would be invisible to teammates.
      if (!plcId && !isAdmin && driveService) {
        try {
          // A separate scrubbed copy: the board's own backup file keeps student names and live-syncs.
          const { driveFileId: _backupId, ...shareCopy } =
            scrubDashboardPII(dashboard);
          const file = await uploadDriveAsset(driveService, {
            blob: new Blob([JSON.stringify(shareCopy, null, 2)], {
              type: 'application/json',
            }),
            name: `${dashboard.name}.spart`,
            folder: 'Shared Boards',
            audience: 'domain',
            domain: userDomain,
          });
          return `drive-${file.id}`;
        } catch (e) {
          console.error('Drive sharing failed, falling back to Firestore:', e);
        }
      }

      // Firestore-backed share: also tag the local dashboard so subsequent
      // edits mirror to the shared doc and Synced/View-Only guests stay in
      // sync with the host. Both writes (the shared_boards seed and the
      // local dashboard with its new linkage) MUST go through PII scrubbing
      // — Firestore never holds student-name fields, even for the owner's
      // own dashboards collection. The mirror effect (further down) and the
      // local saveDashboard() path do this independently; here we scrub the
      // shared_boards seed up front so the very first write is clean too.
      const hostName = user?.displayName ?? user?.email ?? undefined;
      const scrubbedSeed = scrubDashboardPII(dashboard);
      const shareId = await shareDashboardFirestore(
        scrubbedSeed,
        intendedMode,
        hostName,
        plcId
      );
      // Copy-mode shares are one-time snapshots. Don't tag the local
      // dashboard as a live owner — there's no live sync to wire up.
      if (intendedMode === 'copy') {
        return shareId;
      }
      const tagged: Dashboard = {
        ...dashboard,
        linkedShareId: shareId,
        linkedShareRole: 'owner',
        linkedShareHostName: hostName,
        linkedShareHostUid: user?.uid,
        linkedShareEnded: false,
      };
      // Optimistic local update so the UI reflects the live-share state
      // immediately.
      setDashboards((prev) =>
        prev.map((d) => (d.id === dashboard.id ? tagged : d))
      );
      // Only the four linkedShare* fields change, so write just those. The
      // board being shared need not be the active one (BoardsModal shares any
      // row), and a non-active board has no save baseline — a whole-document
      // write would blind-overwrite its widgets with this device's copy. No
      // widget config is written here, so the PII scrub this used to rely on
      // has nothing to scrub.
      try {
        await updateDashboardFields(tagged, {
          linkedShareId: shareId,
          linkedShareRole: 'owner',
          linkedShareHostName: hostName,
          ...(user?.uid ? { linkedShareHostUid: user.uid } : {}),
          linkedShareEnded: false,
        });
      } catch (e) {
        console.error('Failed to persist share linkage on dashboard:', e);
      }
      return shareId;
    },
    [
      isAdmin,
      driveService,
      shareDashboardFirestore,
      updateDashboardFields,
      userDomain,
      user,
      // NOTE: substitute-share handler below has its own dep list; this block
      // intentionally tracks `handleShareDashboard` deps only.
    ]
  );

  const handleShareSubstituteDashboard = useCallback(
    async (input: SubstituteShareInput): Promise<SubstituteShareResult> => {
      // Substitute shares always go through Firestore. The Drive export path
      // used by the regular share flow is one-time and copy-mode-only — it
      // can't host a building-scoped, expiring, queryable surface like the
      // sub directory needs.
      const hostName = user?.displayName ?? user?.email ?? undefined;
      const scrubbedSeed = scrubDashboardPII(input.dashboard);

      // Resolve Drive grants BEFORE writing the share doc so they can be
      // persisted atomically. Drive's `permissions.create` is idempotent —
      // calling it twice for the same (fileId, email) returns the SAME
      // permissionId, which means a naive grant flow would later revoke a
      // permission that another concurrent substitute share still depends
      // on. We pre-list the file's permissions and reuse the existing
      // permissionId when present so the refcounting logic in the reconcile
      // sweep (`useReconcileExpiredSubShares`) sees the conflict and skips
      // the revoke if other active shares still reference it.
      const subEmails = input.subEmails ?? [];
      const fileIds = (input.sharedRosters ?? []).map((r) => r.driveFileId);
      // Failed pairs are surfaced to the host below — without that, a partial
      // network failure would leave a share with missing grants and no signal.
      const { driveGrants, failedPairs } = await resolveSubShareDriveGrants({
        driveService,
        fileIds,
        emails: subEmails,
        scope: 'shareSubstituteDashboard',
      });

      const shareId = await shareSubstituteDashboardFirestore({
        dashboard: scrubbedSeed,
        expiresAt: input.expiresAt,
        buildingId: input.buildingId,
        subEmails: input.subEmails,
        driveGrants: driveGrants.length > 0 ? driveGrants : undefined,
        sharedRosters: grantedRosters(input.sharedRosters, driveGrants),
        hostDisplayName: hostName,
      });

      // Deliberately DO NOT tag the host's local dashboard with a
      // linkedShareId — substitute shares are frozen snapshots and the host
      // continues editing their live board independently.
      const attempted = subEmails.length * fileIds.length;
      return {
        shareId,
        driveGrants:
          attempted > 0
            ? {
                attempted,
                succeeded: driveGrants.length,
                failed: failedPairs,
              }
            : null,
      };
    },
    [shareSubstituteDashboardFirestore, driveService, user]
  );

  const handleLoadSharedDashboard = useCallback(
    async (shareId: string): Promise<SharedBoardSnapshot | null> => {
      if (shareId.startsWith('drive-')) {
        if (!driveService) {
          throw new Error('Google Drive access required to load this board');
        }
        const fileId = shareId.replace('drive-', '');
        const drv = await driveService.importDashboard(fileId);
        return drv;
      }
      return loadSharedDashboardFirestore(shareId);
    },
    [driveService, loadSharedDashboardFirestore]
  );

  // Points the save baseline at `active`, parking the outgoing board's own; true when `active` was parked.
  const rebaselineForSwitch = useCallback(
    (
      active: Dashboard,
      // The save effect passes true: a clean returning board takes the server copy held back while parked.
      adoptHeldCopy = false
    ): 'fresh' | 'resumed' | 'adopted' => {
      const parked = parkedBoardsRef.current;
      const outgoingId = lastSavedDashboardIdRef.current;
      const generation = baselineGenerationRef.current;
      const resumed = resumedGenerationsRef.current;
      if (
        outgoingId !== null &&
        outgoingId !== active.id &&
        lastSavedDataRef.current !== ''
      ) {
        parked.set(outgoingId, {
          data: lastSavedDataRef.current,
          fields: lastSavedFieldsRef.current,
          generations: new Set([
            generation,
            ...(resumed.anchor === generation ? resumed.generations : []),
          ]),
          flush: 'idle',
          failures: 0,
        });
      }
      const returning = parked.get(active.id);
      if (returning) {
        parked.delete(active.id);
        clearTimeout(returning.retryTimer);
        const toastId = returning.toastId;
        if (toastId) setToasts((prev) => prev.filter((t) => t.id !== toastId));
      }
      const heldCopy =
        adoptHeldCopy &&
        returning &&
        heldCopyIsCurrent(
          returning,
          seenUpdatedAtsRef.current.get(active.id),
          seenCountsRef.current.get(active.id)
        ) &&
        !hasDeferredSave?.(active.id) &&
        serializeDashboard(active) === returning.data
          ? returning.serverCopy
          : undefined;
      if (heldCopy) {
        const transient = active.widgets.filter((w) => w.transient);
        const adopt = (boards: Dashboard[]) =>
          boards.map((d) =>
            d.id === active.id
              ? { ...heldCopy, widgets: [...heldCopy.widgets, ...transient] }
              : d
          );
        // A snapshot before the next render must merge against the adopted copy, not the stale one.
        dashboardsRef.current = adopt(dashboardsRef.current);
        setDashboards(adopt);
      }
      const { serializedData, fields } = heldCopy
        ? getDashboardSaveState(heldCopy)
        : returning
          ? { serializedData: returning.data, fields: returning.fields }
          : getDashboardSaveState(active);
      lastSavedDataRef.current = serializedData;
      lastSavedFieldsRef.current = fields;
      lastSavedDashboardIdRef.current = active.id;
      // Saves started for the previous baseline must not write into this one.
      baselineGenerationRef.current++;
      // A returning board's own saves still in flight may advance its restored baseline.
      resumedGenerationsRef.current = {
        anchor: returning ? baselineGenerationRef.current : -1,
        generations: returning?.generations ?? new Set(),
      };
      return heldCopy ? 'adopted' : returning ? 'resumed' : 'fresh';
    },
    [hasDeferredSave]
  );

  // Load dashboards on mount and subscribe to changes
  useEffect(() => {
    userUidRef.current = user?.uid;
    if (!user) {
      defaultBoardStartedForUidRef.current = null;
      firstBoardOnlineRetryRef.current?.();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state synced from an external system or reset on open
      setLoading(false);
      return;
    }

    setLoading(true);

    // Real-time subscription to Firestore
    const unsubscribe = subscribeToDashboards(
      (updatedDashboards, hasPendingWrites, pendingDashboardIds) => {
        // Sort dashboards: default first, then by order, then by createdAt
        const sortedDashboards = [...updatedDashboards].sort((a, b) => {
          if (a.isDefault && !b.isDefault) return -1;
          if (!a.isDefault && b.isDefault) return 1;
          const orderA = a.order ?? Number.MAX_SAFE_INTEGER;
          const orderB = b.order ?? Number.MAX_SAFE_INTEGER;
          if (orderA !== orderB) return orderA - orderB;
          return (b.createdAt || 0) - (a.createdAt || 0);
        });

        const { vpW, vpH } = getCurrentViewport();
        const staleSupplementBoardIds = new Set<string>();
        // A version gap on these is this device's own unsaved edit, not another device's.
        const activeUnsavedWidgetIds =
          lastSavedDashboardIdRef.current === activeIdRef.current
            ? unsavedConfigWidgetIds(
                dashboardsRef.current.find((d) => d.id === activeIdRef.current),
                lastSavedFieldsRef.current.widgets
              )
            : new Set<string>();
        const migratedDashboards = sortedDashboards.map((db) => {
          const collectionsMigrated = migrateBoardForCollections(db);
          // A crash between flagging and keeping could leave a tour widget saved.
          const widgetMigrated: Dashboard = {
            ...collectionsMigrated,
            widgets: migrateBoardWidgets(collectionsMigrated.widgets).filter(
              isSavedWidget
            ),
          };
          const hydrated = hydrateDashboardForViewport(
            widgetMigrated,
            vpW,
            vpH
          );
          // Firestore holds the scrubbed copy; Drive holds the PII. Overlay it
          // back before anything downstream can adopt a server config, or a
          // restored roster is silently replaced by the scrubbed one. Only
          // where the widget's version still matches the one the supplement was
          // captured against: past that, another device has edited the roster
          // and this cache would re-apply the copy it already deleted.
          const cached = dashboardPiiRef.current.get(hydrated.id);
          if (!cached) return hydrated;
          const applicable: DashboardPiiSupplement = {};
          let droppedStale = false;
          for (const widget of hydrated.widgets) {
            if (!cached.supplement[widget.id]) continue;
            if (cached.versions[widget.id] === widget.version) {
              applicable[widget.id] = cached.supplement[widget.id];
            } else if (
              hydrated.id === activeIdRef.current &&
              activeUnsavedWidgetIds.has(widget.id)
            ) {
              // The merge below keeps the local config; re-reading Drive would overwrite it.
              continue;
            } else {
              // Drop it so the staleness is detected once, not on every snapshot.
              delete cached.supplement[widget.id];
              delete cached.versions[widget.id];
              droppedStale = true;
            }
          }
          if (droppedStale) staleSupplementBoardIds.add(hydrated.id);
          return Object.keys(applicable).length > 0
            ? mergeDashboardPII(hydrated, applicable)
            : hydrated;
        });

        // Another device sent a lunch count: its notes are only in Drive, so re-read them.
        const activeServer = migratedDashboards.find(
          (d) => d.id === activeIdRef.current
        );
        const activeLocal = dashboardsRef.current.find(
          (d) => d.id === activeIdRef.current
        );
        for (const widget of activeServer ? activeServer.widgets : []) {
          const behind = lunchNotesBehindKey(
            widget,
            activeLocal?.widgets.find((w) => w.id === widget.id)
          );
          if (!behind || lunchNotesReadRef.current.has(behind)) continue;
          lunchNotesReadRef.current.add(behind);
          staleSupplementBoardIds.add(activeIdRef.current ?? '');
        }

        // Re-read the authoritative supplement from Drive before the next
        // autosave can write this device's stale roster back over the edit.
        if (staleSupplementBoardIds.has(activeIdRef.current ?? '')) {
          lastPiiRestoredIdRef.current = null;
          setPiiRestoreNonce((n) => n + 1);
        }

        // The default board has landed, so a later empty snapshot may create another.
        if (updatedDashboards.length > 0)
          defaultBoardStartedForUidRef.current = null;

        // Update saving status: clear when Firestore confirms no pending writes
        // and we have no local saves in flight
        if (!hasPendingWrites && pendingSaveCountRef.current === 0) {
          setIsSaving(false);
        } else if (hasPendingWrites) {
          setIsSaving(true);
        }

        if (import.meta.env.DEV) {
          console.warn('[DashboardContext] onSnapshot update:', {
            dashboardsCount: updatedDashboards.length,
            hasPendingWrites,
            pendingSaveCount: pendingSaveCountRef.current,
          });
        }

        for (const db of migratedDashboards) {
          if (db.updatedAt === undefined) continue;
          const seen = seenUpdatedAtsRef.current.get(db.id) ?? [];
          if (seen.includes(db.updatedAt)) continue;
          seenUpdatedAtsRef.current.set(
            db.id,
            [...seen, db.updatedAt].slice(-SEEN_UPDATED_AT_LIMIT)
          );
          seenCountsRef.current.set(
            db.id,
            (seenCountsRef.current.get(db.id) ?? 0) + 1
          );
        }

        // A widget removed elsewhere is no longer this tab's to delete, so a restore of it stays.
        for (const db of migratedDashboards) {
          const local = dashboardsRef.current.find((d) => d.id === db.id);
          if (local)
            recentlySavedWidgetIds.current.forgetRemovedElsewhere(
              db.id,
              db.widgets,
              local.widgets
            );
        }

        // ---- Conflict-detection and merge ----
        // All ref reads and writes happen here, OUTSIDE the setDashboards
        // callback, because React StrictMode double-invokes state updater
        // functions and any ref mutation inside that callback would corrupt
        // the state on the second (committed) invocation — causing every
        // second phone remote action to be silently rejected.
        const currentActive = dashboardsRef.current.find(
          (p) => p.id === activeIdRef.current
        );

        // Initialize (or re-initialize on dashboard switch) saved-data refs
        // from the CURRENT LOCAL STATE, not the incoming server snapshot.
        // Initialising from the server snapshot would make hasUnsavedLocalChanges
        // incorrectly true on the desktop, blocking every phone remote update.
        // Re-initialize on dashboard switch so stale refs from the previous
        // dashboard don't incorrectly flag unsaved changes on the new one.
        if (
          currentActive &&
          (lastSavedDataRef.current === '' ||
            currentActive.id !== lastSavedDashboardIdRef.current)
        ) {
          rebaselineForSwitch(currentActive);
        }

        const now = Date.now();
        // 2500 ms covers debounced config updates + Firestore round-trip + some jitter.
        const isRecentlyUpdatedLocally = now - lastLocalUpdateAt.current < 2500;

        // Check if local state has unsaved changes by comparing against
        // what was last saved. This prevents server data from overwriting
        // local edits that haven't been flushed yet.
        const hasUnsavedLocalChanges =
          currentActive &&
          lastSavedDataRef.current !== '' &&
          serializeDashboard(currentActive) !== lastSavedDataRef.current;

        // serverActive is used both in the merge path and in the else-branch below.
        const serverActive = migratedDashboards.find(
          (d) => d.id === activeIdRef.current
        );

        // This device's own committed transaction write. It carries nothing
        // local state does not already hold except whatever the transaction
        // folded in from another device, so route it through the surgical
        // merge below instead of the wholesale-adopt branch.
        const isSelfEcho =
          serverActive?.updatedAt !== undefined &&
          selfWrittenUpdatedAtRef.current.has(serverActive.updatedAt);

        // A queued offline save is this tab's own unconfirmed write, like a pending one.
        const activeHasDeferredSave =
          !!activeIdRef.current &&
          hasDeferredSave?.(activeIdRef.current) === true;

        let newDashboards: Dashboard[];

        if (isViewAsTab) {
          // D11: the tab edits a working copy; edited boards ignore their snapshots.
          newDashboards = reconcileViewAsSnapshot(
            migratedDashboards,
            dashboardsRef.current
          );
        } else if (
          hasPendingWrites ||
          activeHasDeferredSave ||
          isSelfEcho ||
          isRecentlyUpdatedLocally ||
          hasUnsavedLocalChanges ||
          pendingSaveCountRef.current > 0
        ) {
          newDashboards = migratedDashboards.map((db) => {
            if (db.id === activeIdRef.current && currentActive) {
              // Own writes in flight: the snapshot may echo them or an older server copy, so local wins unless another device moved a widget ahead.
              if (hasPendingWrites || activeHasDeferredSave) {
                // A queued offline save already advanced lastSaved, so judge local edits against what the server last confirmed.
                const queuedBaseline = deferredSaveBaseline?.(db.id);
                let savedWidgets: WidgetData[];
                try {
                  savedWidgets = withRecentlyDeletedWidgets(
                    queuedBaseline?.widgets ??
                      (JSON.parse(
                        lastSavedFieldsRef.current.widgets || '[]'
                      ) as WidgetData[]),
                    db.widgets,
                    currentActive.widgets,
                    (id) => recentlySavedWidgetIds.current.has(db.id, id)
                  );
                } catch {
                  return currentActive;
                }
                // The board's own copy carrying unconfirmed writes can't tell another device's adds from this tab's deletes.
                const ownCopyPending = pendingDashboardIds
                  ? pendingDashboardIds.has(db.id)
                  : hasPendingWrites;
                const pending = mergePendingSnapshotWidgets(
                  currentActive.widgets,
                  db.widgets,
                  savedWidgets,
                  ownCopyPending
                    ? null
                    : {
                        knownIds: new Set(
                          (queuedBaseline?.widgets ?? []).map((w) => w.id)
                        ),
                      },
                  PII_CONFIG_KEYS
                );
                if (!pending) return currentActive;
                lastSavedFieldsRef.current.widgets = JSON.stringify(
                  pending.baselineWidgets
                );
                baselineGenerationRef.current++;
                return { ...currentActive, widgets: pending.widgets };
              }

              // SURGICAL MERGE: Start from server snapshot but only preserve
              // locally-modified fields. Fields unchanged locally accept the
              // server value, so remote edits (e.g. checklist toggle, spotlight)
              // aren't discarded when unrelated local state changed (e.g. timer tick).
              const backgroundChangedLocally =
                currentActive.background !==
                lastSavedFieldsRef.current.background;
              const nameChangedLocally =
                currentActive.name !== lastSavedFieldsRef.current.name;
              const libraryOrderChangedLocally =
                currentActive.libraryOrder &&
                JSON.stringify(currentActive.libraryOrder) !==
                  lastSavedFieldsRef.current.libraryOrder;
              const settingsChangedLocally =
                stableStringify(currentActive.settings ?? {}) !==
                (lastSavedFieldsRef.current.settings ?? '{}');
              // Unsaved ink must survive an incoming snapshot, same as name
              // and background — otherwise every remote echo erases it.
              const annotationOverlayChangedLocally =
                serializeAnnotationOverlay(currentActive) !==
                lastSavedFieldsRef.current.annotationOverlay;

              // UNTARGETED_DASHBOARD_FIELDS need the same keep-local-until-confirmed treatment as background/name — the rest already have their own dedicated write path, so leave their existing (pre-this-fix) server-wins merge behavior alone.
              const untargetedDashboardFieldOverrides: Partial<Dashboard> = {};
              // Baseline pinned per kept-local field, mirroring annotationOverlay's priorInkBaseline below.
              const untargetedDashboardFieldPriorBaselines: Partial<
                Record<MergedDashboardField, string>
              > = {};
              for (const field of UNTARGETED_DASHBOARD_FIELDS) {
                const base = lastSavedFieldsRef.current.dashboardFields[field];
                const unchangedSinceBaseline =
                  base !== undefined &&
                  serializeDashboardField(currentActive[field]) === base;
                if (!unchangedSinceBaseline) {
                  (
                    untargetedDashboardFieldOverrides as Record<string, unknown>
                  )[field] = currentActive[field];
                  untargetedDashboardFieldPriorBaselines[field] = base;
                }
              }

              // Per-widget merge: only keep a widget's local config when THAT
              // specific widget changed locally (e.g. running timer). Accept the
              // server config for widgets untouched locally so remote controls
              // (checklist toggles, remote timer start/stop, etc.) take effect
              // even while other widgets are actively updating.
              let lastSavedWidgets: WidgetData[];
              try {
                lastSavedWidgets = JSON.parse(
                  lastSavedFieldsRef.current.widgets || '[]'
                ) as WidgetData[];
              } catch (e) {
                console.error(
                  'Failed to parse last saved widgets state. Preserving local state.',
                  e
                );
                lastSavedWidgets = [];
              }
              lastSavedWidgets = withRecentlyDeletedWidgets(
                lastSavedWidgets,
                db.widgets,
                currentActive.widgets,
                (id) => recentlySavedWidgetIds.current.has(db.id, id)
              );
              const lastSavedById = new Map(
                lastSavedWidgets.map((w) => [w.id, w])
              );
              const localById = new Map(
                currentActive.widgets.map((w) => [w.id, w])
              );
              // Per widget: kept-local field groups and the baseline to record; widgets deleted here stay out of the board but in the baseline.
              const widgetMerges = db.widgets.map((sw) => {
                const lw = localById.get(sw.id);
                const saved = lastSavedById.get(sw.id);
                return {
                  isDeletedLocally: !!saved && !lw,
                  ...(lw
                    ? mergeSnapshotWidget(lw, sw, saved, PII_CONFIG_KEYS)
                    : { widget: sw, baseline: sw }),
                };
              });
              const mergedWidgets = widgetMerges
                .filter((m) => !m.isDeletedLocally)
                .map((m) => m.widget);

              // Clean up locally-added tracking for widgets now confirmed by the server
              const serverIds = new Set(db.widgets.map((w) => w.id));
              for (const sid of serverIds) {
                locallyAddedWidgetIds.current.delete(sid);
              }

              // Append widgets added locally that aren't on the server yet.
              // Only keep widgets explicitly tracked as locally-added; widgets
              // present locally but absent from the server that are NOT in the
              // tracking set were remotely deleted and should be removed.
              const localOnlyWidgets = currentActive.widgets.filter(
                (w) =>
                  !serverIds.has(w.id) &&
                  locallyAddedWidgetIds.current.has(w.id)
              );

              // SURGICAL MERGE STATE UPDATE
              // To prevent the "rejected server update" race condition, we MUST immediately
              // update `lastSavedFieldsRef` to match the fields we just ACCEPTED from the server.
              // Otherwise, if the server sends another update before our local auto-save completes,
              // the client will mistakenly see its new state (the one we just accepted) as a "local change"
              // relative to the stale `lastSavedFieldsRef`, and it will reject the server's new update.
              if (!backgroundChangedLocally) {
                lastSavedFieldsRef.current.background = db.background;
              }
              if (!nameChangedLocally) {
                lastSavedFieldsRef.current.name = db.name;
              }
              if (!libraryOrderChangedLocally) {
                lastSavedFieldsRef.current.libraryOrder = JSON.stringify(
                  db.libraryOrder ?? []
                );
              }
              if (!settingsChangedLocally) {
                lastSavedFieldsRef.current.settings = stableStringify(
                  db.settings ?? {}
                );
              }
              if (!annotationOverlayChangedLocally) {
                lastSavedFieldsRef.current.annotationOverlay =
                  serializeAnnotationOverlay(db);
              }
              // The merge below returns `...db` for every DASHBOARD_FIELDS
              // value, so the baseline moves with it — except `annotationOverlay`,
              // which has a keep-local branch below. Advancing its baseline to
              // the server copy would make the next transactional save read the
              // kept local ink as unchanged and discard it.
              const priorInkBaseline =
                lastSavedFieldsRef.current.dashboardFields.annotationOverlay;
              const nextDashboardFields = Object.fromEntries(
                DASHBOARD_FIELDS.map((f) => [f, serializeDashboardField(db[f])])
              ) as Partial<Record<MergedDashboardField, string>>;
              if (annotationOverlayChangedLocally) {
                if (priorInkBaseline === undefined) {
                  delete nextDashboardFields.annotationOverlay;
                } else {
                  nextDashboardFields.annotationOverlay = priorInkBaseline;
                }
              }
              // Same treatment for every other kept-local DASHBOARD_FIELDS entry, or the baseline drifts to this snapshot's value and a later save can silently discard the still-unsaved local edit.
              for (const field of Object.keys(
                untargetedDashboardFieldPriorBaselines
              ) as MergedDashboardField[]) {
                const prior = untargetedDashboardFieldPriorBaselines[field];
                if (prior === undefined) {
                  delete nextDashboardFields[field];
                } else {
                  nextDashboardFields[field] = prior;
                }
              }
              lastSavedFieldsRef.current.dashboardFields = nextDashboardFields;

              // For widgets, construct the array of what we would have saved if we had
              // accepted the server's widget baseline for non-locally-modified widgets.
              const nextLastSavedWidgets = widgetMerges.map((m) => m.baseline);
              lastSavedFieldsRef.current.widgets =
                JSON.stringify(nextLastSavedWidgets);
              baselineGenerationRef.current++;

              return {
                ...db,
                ...untargetedDashboardFieldOverrides,
                widgets: [...mergedWidgets, ...localOnlyWidgets],
                background: backgroundChangedLocally
                  ? currentActive.background
                  : db.background,
                name: nameChangedLocally ? currentActive.name : db.name,
                libraryOrder: libraryOrderChangedLocally
                  ? currentActive.libraryOrder
                  : db.libraryOrder,
                settings: settingsChangedLocally
                  ? currentActive.settings
                  : db.settings,
                // Per-object merge so a collaborator's concurrent stroke is
                // not dropped by unsaved local ink (mirrors the widget merge).
                annotationOverlay: annotationOverlayChangedLocally
                  ? {
                      ...currentActive.annotationOverlay,
                      // A local clear drops the authored canvas size; fall
                      // back to the server's so surviving remote ink is not
                      // scaled against the worldRect fallback.
                      canvasWidth:
                        currentActive.annotationOverlay?.canvasWidth ??
                        db.annotationOverlay?.canvasWidth,
                      canvasHeight:
                        currentActive.annotationOverlay?.canvasHeight ??
                        db.annotationOverlay?.canvasHeight,
                      objects: mergeAnnotationObjects(
                        currentActive.annotationOverlay?.objects ?? [],
                        db.annotationOverlay?.objects ?? [],
                        parseAnnotationBaseline(
                          lastSavedFieldsRef.current.annotationOverlay
                        )
                      ),
                      updatedAt: Date.now(),
                    }
                  : db.annotationOverlay,
              };
            }
            return db;
          });
        } else {
          // No local conflicts — accept the server state. Sync all saved-data
          // refs to match so that subsequent phone remote changes don't
          // incorrectly trigger hasUnsavedLocalChanges on the desktop, and so
          // the structural-change debounce baseline stays accurate.
          if (serverActive) {
            const { serializedData: serverData, fields: serverFields } =
              getDashboardSaveState(serverActive);
            lastSavedDataRef.current = serverData;
            lastSavedFieldsRef.current = serverFields;
            lastWidgetCountRef.current = serverActive.widgets.length;
            lastSavedDashboardIdRef.current = serverActive.id;
            baselineGenerationRef.current++;
          }
          newDashboards = migratedDashboards;
        }

        // Other boards with a queued offline save or a parked switch flush keep this tab's copy until it lands.
        newDashboards = newDashboards.map((db) => {
          if (db.id === activeIdRef.current) return db;
          const parked = parkedBoardsRef.current.get(db.id);
          if (!parked && !hasDeferredSave?.(db.id)) return db;
          if (parked) parked.serverCopy = db;
          return dashboardsRef.current.find((d) => d.id === db.id) ?? db;
        });

        // A real remote change invalidates local undo history for that board.
        // stableStringify so a Firestore key-order echo doesn't read as a change and wrongly clear history.
        const nextActive = newDashboards.find(
          (d) => d.id === activeIdRef.current
        );
        if (
          nextActive &&
          currentActive &&
          nextActive !== currentActive &&
          stableStringify(nextActive.widgets) !==
            stableStringify(currentActive.widgets)
        ) {
          widgetHistoryRef.current.delete(nextActive.id);
        }

        // Unsaved tour widgets never come back from the server, so carry them over.
        const tourWidgets = currentActive?.widgets.filter((w) => w.transient);
        if (currentActive && tourWidgets?.length) {
          newDashboards = newDashboards.map((db) => {
            if (db.id !== currentActive.id) return db;
            const tourIds = new Set(tourWidgets.map((w) => w.id));
            return {
              ...db,
              widgets: [
                ...db.widgets.filter((w) => !tourIds.has(w.id)),
                ...tourWidgets,
              ],
            };
          });
        }

        setDashboards(newDashboards);

        // Update libraryOrder state from active dashboard if it changed on server
        const activeOnServer = migratedDashboards.find(
          (d) => d.id === activeIdRef.current
        );
        if (activeOnServer?.libraryOrder) {
          setLibraryOrder(activeOnServer.libraryOrder);
        }

        if (migratedDashboards.length > 0 && !activeIdRef.current) {
          // Wait for the userProfile snapshot to land before picking. If we
          // pick now using `undefined` lastActiveCollectionId, pickInitialBoard
          // falls through to the global default — a behavior we explicitly
          // want to AVOID on the first paint so the teacher doesn't see a
          // flash of "wrong board" before profile-aware selection corrects it.
          // The `initialBoardSelectedRef` gate makes the selection run
          // exactly once across snapshot churn.
          if (profileLoadedRef.current) {
            const initial = pickInitialBoard(
              migratedDashboards,
              lastActiveCollectionIdRef.current,
              lastBoardIdByCollectionRef.current,
              collectionsRef.current
            );
            if (initial) {
              updateActiveId(initial.id);
              initialBoardSelectedRef.current = true;
            }
          }
        }

        // Create default dashboard if none exist. Skip for student users —
        // both real SSO students (`isStudentRole` from the token claim) and
        // legacy students (`roleId === 'student'` from the org member doc).
        // Students should never own a teacher-style board, and the
        // Firestore rule will reject the write anyway. AppContent
        // redirects them to /my-assignments; this just avoids a noisy
        // permission-denied error in the gap before that fires.
        //
        // We also wait for `roleResolved` so a legacy student isn't briefly
        // seen as `roleId === null` (the "non-member" state) and accidentally
        // gets a default board created before the org-members snapshot
        // arrives. Non-member teachers without a member doc resolve cleanly
        // to `roleId === null` AND `roleResolved === true`, so they still
        // get their default board.
        if (
          updatedDashboards.length === 0 &&
          !migrated &&
          roleResolved &&
          !isStudentRole &&
          roleId !== 'student'
        ) {
          const defaultDb: Dashboard = {
            id: `first-board-${user.uid}`,
            name: 'My First Board',
            background: DEFAULT_BOARD_BACKGROUND,
            settings: { backgroundFromApp: true },
            widgets: [],
            createdAt: Date.now(),
          };
          if (isViewAsTab) {
            // Never create a board in their account (D6); show an unsaved one so the tab can load.
            viewAsPlaceholderBoardRef.current ??= defaultDb;
            setDashboards([viewAsPlaceholderBoardRef.current]);
            updateActiveId(viewAsPlaceholderBoardRef.current.id);
            setLoading(false);
            return;
          }
          if (defaultBoardStartedForUidRef.current === user.uid) {
            setLoading(false);
            return;
          }
          // A fixed id plus create-only makes a second tab or device's first board a no-op.
          const createFirstBoard = () => {
            defaultBoardStartedForUidRef.current = user.uid;
            void saveDashboardRef
              .current(defaultDb, undefined, { createOnly: true })
              .then((savedAt) => {
                if (savedAt === 0) return;
                const created = user.metadata.creationTime;
                void markFirstRun(
                  user.uid,
                  created ? Date.parse(created) : null
                );
                setToasts((prev) => [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    message: 'Welcome! Board created',
                    type: 'info' as const,
                  },
                ]);
              })
              .catch((err) => {
                defaultBoardStartedForUidRef.current = null;
                console.error(err);
                // An offline first sign-in retries once the connection is back.
                if (!navigator.onLine) {
                  firstBoardOnlineRetryRef.current?.();
                  const retry = () => {
                    firstBoardOnlineRetryRef.current = null;
                    if (
                      defaultBoardStartedForUidRef.current === null &&
                      userUidRef.current === user.uid
                    )
                      createFirstBoard();
                  };
                  window.addEventListener('online', retry, { once: true });
                  firstBoardOnlineRetryRef.current = () => {
                    window.removeEventListener('online', retry);
                    firstBoardOnlineRetryRef.current = null;
                  };
                }
              });
          };
          createFirstBoard();
        }

        setLoading(false);
      }
    );

    // Migrate localStorage data on first sign-in. Per-uid ref guards
    // against double-kickoff: the role-flag deps in this effect's array
    // can cause re-runs while migration is still in flight, and without
    // the ref we'd start a second migration that races with the first.
    const localData = localStorage.getItem('classroom_dashboards');
    if (
      localData &&
      !migrated &&
      migrationStartedForUidRef.current !== user.uid
    ) {
      migrationStartedForUidRef.current = user.uid;
      migrateLocalStorageToFirestore(user.uid, (db) =>
        saveDashboardRef.current(db)
      )
        .then((count) => {
          if (count > 0) {
            setToasts((prev) => [
              ...prev,
              {
                id: crypto.randomUUID(),
                message: `Migrated ${count} dashboard(s) to cloud`,
                type: 'success' as const,
              },
            ]);
          }
          setMigrated(true);
        })
        .catch((err) => {
          console.error('Migration error:', err);
          setToasts((prev) => [
            ...prev,
            {
              id: crypto.randomUUID(),
              message: 'Failed to migrate local data',
              type: 'error' as const,
            },
          ]);
          // Reset the kickoff guard so a future effect re-run can retry.
          // Without this, a transient migration failure would permanently
          // block retry until the user signs out and back in.
          migrationStartedForUidRef.current = null;
        });
    }

    return () => {
      unsubscribe();
      firstBoardOnlineRetryRef.current?.();
    };
  }, [
    user,
    subscribeToDashboards,
    hasDeferredSave,
    deferredSaveBaseline,
    rebaselineForSwitch,
    migrated,
    updateActiveId,
    roleId,
    isStudentRole,
    roleResolved,
  ]);

  // One-shot upgrade of the initial Board choice once profile + collections
  // are both available. Runs at most once — guarded by `initialBoardSelectedRef`
  // so a subsequent profile refresh doesn't yank the teacher to a different
  // Board after they've started working. The ref is declared at component scope
  // (not here) so the snapshot callback can also set it.
  useEffect(() => {
    if (initialBoardSelectedRef.current) return;
    if (!profileLoaded) return;
    if (loading) return;
    if (dashboards.length === 0) return;
    if (activeIdRef.current) {
      // Some other path already picked an active Board (e.g. URL deep-link).
      initialBoardSelectedRef.current = true;
      return;
    }
    const initial = pickInitialBoard(
      dashboards,
      lastActiveCollectionId,
      lastBoardIdByCollection,
      collections
    );
    // Intentionally leave initialBoardSelectedRef false when initial === null,
    // so a future dep change (e.g. collections loading after dashboards) gets
    // another chance to pick a Board. Setting the ref true here would freeze
    // the effect into the "no board picked" state.
    if (initial) {
      updateActiveId(initial.id);
      initialBoardSelectedRef.current = true;
    }
  }, [
    profileLoaded,
    loading,
    dashboards,
    lastActiveCollectionId,
    lastBoardIdByCollection,
    collections,
    updateActiveId,
  ]);

  // Re-hydrate widget pixel x/y/w/h from canonical proportional bounds
  // whenever the viewport changes. The proportional fields don't change here,
  // so this update is invisible to the save path (which compares without
  // pixel fields) and to two-device sync.
  useEffect(() => {
    let rafId: number | null = null;
    const onResize = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const { vpW, vpH } = getCurrentViewport();
        setDashboards((prev) => {
          let anyChanged = false;
          const next = prev.map((d) => {
            const hydrated = hydrateDashboardForViewport(d, vpW, vpH);
            if (hydrated !== d) anyChanged = true;
            return hydrated;
          });
          return anyChanged ? next : prev;
        });
      });
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', onResize);
    }
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', onResize);
      }
    };
  }, []);

  // Auto-save to Firestore with debouncing
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // When the oldest still-unsaved edit landed, or null when everything is saved.
  const oldestUnsavedEditAtRef = useRef<number | null>(null);
  // Consecutive autosave failures, and the earliest time the next attempt may run.
  const saveFailureCountRef = useRef(0);
  const saveRetryAtRef = useRef(0);
  // Bumped after a failed autosave so the effect re-runs and schedules the retry.
  const [saveRetryNonce, setSaveRetryNonce] = useState(0);
  // The "couldn't save yet" toast stays up until the retry lands, so it is removed by id.
  const saveRetryToastIdRef = useRef<string | null>(null);
  const clearSaveRetry = useCallback(() => {
    saveFailureCountRef.current = 0;
    saveRetryAtRef.current = 0;
    setSaveRetrying(false);
    const toastId = saveRetryToastIdRef.current;
    if (toastId) {
      saveRetryToastIdRef.current = null;
      setToasts((prev) => prev.filter((t) => t.id !== toastId));
    }
  }, []);
  // Track auxiliary timeouts spawned by save handlers so they can be
  // cleaned up when the effect re-runs or the component unmounts.
  const auxTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const lastSavedDataRef = useRef<string>('');
  const lastWidgetCountRef = useRef<number>(0);
  // Track which dashboard the saved-data refs correspond to so they can be
  // re-initialised when the user switches dashboards.
  const lastSavedDashboardIdRef = useRef<string | null>(null);
  // Track per-field last-saved state so the surgical merge can determine
  // which fields actually changed locally vs. which should accept server updates.
  const lastSavedFieldsRef = useRef<SavedFields>({
    widgets: '',
    background: '',
    name: '',
    libraryOrder: '',
    settings: '',
    annotationOverlay: '',
    dashboardFields: {},
  });
  // Bumped by every snapshot-handler write to lastSavedFieldsRef. A save that
  // started before such a write must not restore its own pre-write capture:
  // the snapshot already advanced the baseline to another device's newer
  // values and adopted them into local state, so regressing it would make the
  // next transaction read those adopted values as local edits and clobber the
  // remote copy.
  const baselineGenerationRef = useRef(0);
  // Tail of the debounced saves, which run one after another.
  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const chainedSavesInFlightRef = useRef(0);
  const buildSaveBaseline = useCallback(
    (dashboardId: string): SaveBaseline | undefined => {
      if (lastSavedDashboardIdRef.current === dashboardId)
        return saveBaselineFromFields(lastSavedFieldsRef.current);
      // A board switched away from still merges against its own baseline, never a blind write.
      const parked = parkedBoardsRef.current.get(dashboardId);
      return parked ? saveBaselineFromFields(parked.fields) : undefined;
    },
    []
  );
  // The generation a save starting now captures: a parked board's own, so its landing can advance that baseline.
  const saveGenerationFor = useCallback((dashboardId: string): number => {
    if (lastSavedDashboardIdRef.current !== dashboardId) {
      const parked = parkedBoardsRef.current.get(dashboardId);
      if (parked) {
        const [generation] = parked.generations;
        return generation;
      }
    }
    return baselineGenerationRef.current;
  }, []);
  // Records what a save of `dashboardId` wrote as that board's baseline, wherever it now lives.
  const advanceSavedBaseline = useCallback(
    (
      dashboardId: string,
      savedData: string,
      savedFields: SavedFields,
      generationAtSave: number,
      writtenAt?: number
    ) => {
      if (lastSavedDashboardIdRef.current === dashboardId) {
        const generation = baselineGenerationRef.current;
        const resumed = resumedGenerationsRef.current;
        // Skip when a snapshot merge or switch moved the baseline mid-flight (see baselineGenerationRef).
        if (
          generation === generationAtSave ||
          (resumed.anchor === generation &&
            resumed.generations.has(generationAtSave))
        ) {
          // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
          lastSavedDataRef.current = savedData;
          // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
          lastSavedFieldsRef.current = savedFields;
        }
        return;
      }
      const parked = parkedBoardsRef.current.get(dashboardId);
      if (parked?.generations.has(generationAtSave)) {
        parked.data = savedData;
        parked.fields = savedFields;
        if (writtenAt !== undefined) {
          parked.lastWriteAt = writtenAt;
          parked.lastWriteSeenCount =
            seenCountsRef.current.get(dashboardId) ?? 0;
        }
      }
    },
    []
  );
  // Runs `save` after every save already on the chain, so board writes never overlap.
  const chainSave = useCallback(<T,>(save: () => Promise<T>): Promise<T> => {
    chainedSavesInFlightRef.current++;
    const previous = saveChainRef.current.catch(() => undefined);
    let chainTimer: ReturnType<typeof setTimeout> | undefined;
    const write = Promise.race([
      previous,
      // A save that never settles must not hold every later one forever.
      new Promise((resolve) => {
        chainTimer = setTimeout(resolve, SAVE_CHAIN_MAX_WAIT_MS);
      }),
    ]).then(() => {
      clearTimeout(chainTimer);
      return save();
    });
    saveChainRef.current = write;
    void write.then(
      () => chainedSavesInFlightRef.current--,
      () => chainedSavesInFlightRef.current--
    );
    return write;
  }, []);
  // Saves a parked board's unsaved edits on the chain, retrying with backoff until they land.
  const flushParkedBoard = useCallback(
    (boardId: string) => {
      const flush = (dashboardId: string): void => {
        const parkedBoards = parkedBoardsRef.current;
        const entry = parkedBoards.get(dashboardId);
        if (!entry || entry.flush === 'queued') return;
        clearTimeout(entry.retryTimer);
        entry.flush = 'queued';
        pendingSaveCountRef.current++;
        const unpark = () => {
          parkedBoards.delete(dashboardId);
          const toastId = entry.toastId;
          if (toastId)
            setToasts((prev) => prev.filter((t) => t.id !== toastId));
          const serverCopy = entry.serverCopy;
          // Older than this tab's own write: its echo is still coming and the snapshot handler adopts it.
          // A queued offline save keeps this tab's copy until it lands, as the snapshot handler does.
          if (
            !serverCopy ||
            !heldCopyIsCurrent(
              entry,
              seenUpdatedAtsRef.current.get(dashboardId),
              seenCountsRef.current.get(dashboardId)
            ) ||
            hasDeferredSave?.(dashboardId)
          )
            return;
          setDashboards((prev) =>
            prev.map((d) =>
              d.id === dashboardId && d.id !== activeIdRef.current
                ? serverCopy
                : d
            )
          );
        };
        chainSave(async () => {
          const board = dashboardsRef.current.find((d) => d.id === dashboardId);
          // Switched back (the normal autosave owns it now) or the board is gone.
          if (parkedBoards.get(dashboardId) !== entry || !board) return null;
          const state = getDashboardSaveState(board);
          if (state.serializedData === entry.data) return null;
          let timer: ReturnType<typeof setTimeout> | undefined;
          let abandoned = false;
          const writtenAt = await Promise.race([
            saveDashboardRef.current(
              board,
              saveBaselineFromFields(entry.fields),
              { shouldWrite: () => !abandoned }
            ),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                // The late write must not land after its retry.
                abandoned = true;
                reject(new Error('Switch flush timed out'));
              }, PARKED_FLUSH_TIMEOUT_MS);
            }),
          ]).finally(() => clearTimeout(timer));
          return { ...state, writtenAt };
        })
          .then(
            (saved) => {
              if (parkedBoards.get(dashboardId) !== entry) {
                // Switched back mid-write: what landed is the resumed board's baseline now.
                const [generation] = entry.generations;
                if (saved)
                  advanceSavedBaseline(
                    dashboardId,
                    saved.serializedData,
                    saved.fields,
                    generation,
                    saved.writtenAt
                  );
                return;
              }
              if (saved) {
                entry.data = saved.serializedData;
                entry.fields = saved.fields;
                entry.lastWriteAt = saved.writtenAt;
                entry.lastWriteSeenCount =
                  seenCountsRef.current.get(dashboardId) ?? 0;
              }
              entry.failures = 0;
              const board = dashboardsRef.current.find(
                (d) => d.id === dashboardId
              );
              if (board && serializeDashboard(board) !== entry.data) {
                // Edited again while the save ran.
                entry.flush = 'idle';
                flush(dashboardId);
                return;
              }
              unpark();
            },
            (err: unknown) => {
              console.error('Auto-save failed:', err);
              if (parkedBoards.get(dashboardId) !== entry) return;
              entry.failures++;
              entry.flush = 'waiting';
              if (!entry.toastId) {
                const toastId = crypto.randomUUID();
                entry.toastId = toastId;
                setToasts((prev) => [
                  ...prev,
                  {
                    id: toastId,
                    message:
                      "Couldn't save yet. Your changes are kept on this device and will keep retrying.",
                    type: 'warning' as const,
                  },
                ]);
              }
              entry.retryTimer = setTimeout(() => {
                entry.flush = 'idle';
                flush(dashboardId);
              }, saveRetryDelayMs(entry.failures));
            }
          )
          .finally(() => {
            pendingSaveCountRef.current = Math.max(
              0,
              pendingSaveCountRef.current - 1
            );
            if (pendingSaveCountRef.current === 0) setIsSaving(false);
          });
      };
      flush(boardId);
    },
    [chainSave, advanceSavedBaseline, hasDeferredSave]
  );
  // A signed-out or switched account must not keep retrying the previous one's boards.
  useEffect(() => {
    const parkedBoards = parkedBoardsRef.current;
    const seenUpdatedAts = seenUpdatedAtsRef.current;
    const seenCounts = seenCountsRef.current;
    const recentlySaved = recentlySavedWidgetIds.current;
    return () => {
      for (const entry of parkedBoards.values()) clearTimeout(entry.retryTimer);
      parkedBoards.clear();
      seenUpdatedAts.clear();
      seenCounts.clear();
      recentlySaved.clear();
    };
  }, [user?.uid]);

  useEffect(() => {
    // Capture ref value for stable cleanup (react-hooks/exhaustive-deps)
    const auxTimers = auxTimersRef.current;

    if (!user || loading || !activeId) return;

    const active = dashboards.find((d) => d.id === activeId);
    if (!active) return;

    const currentData = serializeDashboard(active);

    // Always clear any pending timer, even if data hasn't changed
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    // First run after initial load OR after a dashboard switch: initialize save
    // refs from the loaded data WITHOUT triggering a redundant Firestore write.
    //
    // Without this guard the first effect run (or post-switch run) would see
    // lastSavedDataRef.current differing from currentData and schedule a
    // redundant write of the just-loaded Firestore data back to Firestore,
    // incrementing pendingSaveCountRef and causing the onSnapshot merge path
    // to discard concurrent remote-control updates during the round-trip window.
    const isDashboardSwitch =
      lastSavedDashboardIdRef.current !== null &&
      lastSavedDashboardIdRef.current !== active.id;
    if (lastSavedDataRef.current === '' || isDashboardSwitch) {
      // Parks the outgoing board's baseline. A board coming back from parked keeps its unsaved edits, so they save below.
      const switched = rebaselineForSwitch(active, true);
      // The held-back server copy replaced local state; the effect re-runs on it.
      if (switched === 'adopted') return;
      const resumedParkedBoard = switched === 'resumed';
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastWidgetCountRef.current = resumedParkedBoard
        ? (saveBaselineFromFields(lastSavedFieldsRef.current)?.widgets.length ??
          0)
        : active.widgets.filter(isSavedWidget).length;
      // The refs now describe a different board, so any pending window from
      // the previous one is meaningless here.
      oldestUnsavedEditAtRef.current = null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the save-retry toast for the board just left
      clearSaveRetry();
    }
    for (const [parkedId, entry] of parkedBoardsRef.current) {
      if (entry.flush === 'idle') flushParkedBoard(parkedId);
    }

    if (currentData === lastSavedDataRef.current) {
      // No unsaved changes — if no saves are in-flight either, clear the flag.
      // This handles the case where a debounced timer was cancelled and state
      // reverted to match the last-saved data, so pendingSaveCountRef doesn't
      // get stuck positive.
      oldestUnsavedEditAtRef.current = null;
      clearSaveRetry();
      if (pendingSaveCountRef.current === 0) {
        setIsSaving(false);
      }
      return;
    }

    // Detect structural changes (adding/removing widgets) for more aggressive saving
    const isStructuralChange =
      active.widgets.filter(isSavedWidget).length !==
      lastWidgetCountRef.current;
    // Ink-only edits rewrite the whole board document per stroke pause, so
    // they get a longer idle window than a widget edit. The unsaved-age
    // ceiling below still bounds how long a stroke can sit unwritten.
    const isInkOnlyChange =
      serializeWithoutInk(currentData) ===
      serializeWithoutInk(lastSavedDataRef.current);
    // Settings-only changes (spotlight, maximize) are small and urgent —
    // use a fast 100 ms debounce so the desktop board reflects remote-
    // controlled presentation changes with minimal perceived delay.
    const baseDebounceMs = pendingImmediateWrite.current
      ? 0 // remote control write — flush now
      : isStructuralChange
        ? 200 // add/remove widget
        : lastUpdateWasSettingsOnly.current
          ? 100 // settings toggle (spotlight, maximize, etc.)
          : isInkOnlyChange
            ? 2500 // annotation stroke — coalesce a drawing burst
            : 800; // widget config / position
    // Cap the total time an edit can sit unsaved. Each re-run above cancels the
    // previous timer, so without this ceiling a stream of edits closer together
    // than the debounce postpones the write forever.
    oldestUnsavedEditAtRef.current ??= Date.now();
    const maxUnsavedAgeMs = isInkOnlyChange
      ? MAX_UNSAVED_INK_AGE_MS
      : MAX_UNSAVED_EDIT_AGE_MS;
    const debounceMs = Math.max(
      0,
      Math.min(
        baseDebounceMs,
        maxUnsavedAgeMs - (Date.now() - oldestUnsavedEditAtRef.current)
      ),
      // After a failure, edits wait out the backoff instead of re-hitting a failing Drive/Firestore.
      saveRetryAtRef.current - Date.now()
    );
    // The immediate-write flag has now been consumed for this scheduling pass.
    // Reset it immediately so that a normal write whose state update lands
    // before the 0 ms timer fires (re-running this effect) does not inherit the
    // immediate fast-path and lose its own debounce. See immediate.test.tsx.
    pendingImmediateWrite.current = false;

    const showSavingTimer = setTimeout(() => setIsSaving(true), 0);
    auxTimers.add(showSavingTimer);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      // This write covers every edit up to now; a later one opens a new window.
      oldestUnsavedEditAtRef.current = null;
      lastUpdateWasSettingsOnly.current = false; // reset after consuming debounce
      // pendingImmediateWrite is reset on consume (above, right after debounceMs)
      const savedData = currentData;
      // Capture per-field state at save time for field-granular merge decisions
      const savedFields = {
        widgets: JSON.stringify(active.widgets.filter(isSavedWidget)),
        background: active.background,
        name: active.name,
        // Coalesce so an absent field serializes to '[]'/'{}' like the other
        // capture sites — JSON.stringify(undefined) returns undefined, not a
        // string, which would read as a local edit on every subsequent save.
        libraryOrder: JSON.stringify(active.libraryOrder ?? []),
        settings: stableStringify(active.settings ?? {}),
        annotationOverlay: serializeAnnotationOverlay(active),
        dashboardFields: Object.fromEntries(
          DASHBOARD_FIELDS.map((f) => [f, serializeDashboardField(active[f])])
        ) as Record<MergedDashboardField, string>,
      };
      pendingSaveCountRef.current++;
      lastWidgetCountRef.current = active.widgets.filter(isSavedWidget).length;
      let baselineGenerationAtSave = baselineGenerationRef.current;
      // One save at a time: an older transaction retried after a newer one landed rewrites the older state.
      const write = chainSave(() => {
        // A snapshot merge while queued moved the baseline, so save the merged copy, not the pre-merge one.
        const merged =
          baselineGenerationRef.current !== baselineGenerationAtSave;
        baselineGenerationAtSave = saveGenerationFor(active.id);
        const toSave = merged
          ? (dashboardsRef.current.find((d) => d.id === active.id) ?? active)
          : active;
        return saveDashboard(toSave, buildSaveBaseline(active.id));
      });
      write
        .then((writtenAt) => {
          // Skip when a snapshot merge landed mid-flight: it already advanced
          // the baseline to the server values it adopted into local state, and
          // this pre-write capture would regress it (see baselineGenerationRef).
          advanceSavedBaseline(
            active.id,
            savedData,
            savedFields,
            baselineGenerationAtSave,
            writtenAt
          );
          clearSaveRetry();
          // An edit that undid this save while it ran (a delete of a just-added widget) matched the old baseline, so schedule it now.
          const current = dashboardsRef.current.find((d) => d.id === active.id);
          if (
            !saveTimerRef.current &&
            current &&
            activeIdRef.current === active.id &&
            lastSavedDashboardIdRef.current === active.id &&
            serializeDashboard(current) !== lastSavedDataRef.current
          ) {
            setSaveRetryNonce((n) => n + 1);
          }
          pendingSaveCountRef.current = Math.max(
            0,
            pendingSaveCountRef.current - 1
          );
          // Clear isSaving after a brief delay to let onSnapshot catch up.
          // If another save is still in-flight, isSaving stays true.
          const delayTimer = setTimeout(() => {
            auxTimers.delete(delayTimer);
            if (pendingSaveCountRef.current === 0) {
              setIsSaving(false);
            }
          }, 300);
          auxTimers.add(delayTimer);
        })
        .catch((err) => {
          pendingSaveCountRef.current = Math.max(
            0,
            pendingSaveCountRef.current - 1
          );
          console.error('Auto-save failed:', err);
          // Save failed, so the edit is still unsaved — keep the beforeunload flush armed without collapsing the debounce to 0ms.
          oldestUnsavedEditAtRef.current ??= Date.now();
          if (pendingSaveCountRef.current === 0) {
            setIsSaving(false);
          }
          // Local state is untouched; retry with backoff and tell the teacher once per failure streak.
          saveFailureCountRef.current++;
          saveRetryAtRef.current =
            Date.now() + saveRetryDelayMs(saveFailureCountRef.current);
          if (!saveRetryToastIdRef.current) {
            const toastId = crypto.randomUUID();
            saveRetryToastIdRef.current = toastId;
            setToasts((prev) => [
              ...prev,
              {
                id: toastId,
                message:
                  "Couldn't save yet. Your changes are kept on this device and will keep retrying.",
                type: 'warning' as const,
              },
            ]);
          }
          setSaveRetrying(true);
          setSaveRetryNonce((n) => n + 1);
        });
    }, debounceMs);

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      // Clean up all auxiliary timeouts (setIsSaving delay, etc.)
      for (const t of auxTimers) clearTimeout(t);
      auxTimers.clear();
    };
  }, [
    dashboards,
    activeId,
    user,
    loading,
    saveDashboard,
    buildSaveBaseline,
    clearSaveRetry,
    saveRetryNonce,
    rebaselineForSwitch,
    flushParkedBoard,
    chainSave,
    advanceSavedBaseline,
    saveGenerationFor,
  ]);

  // --- GOOGLE DRIVE SYNC EFFECT ---
  // Decoupled from Firestore auto-save to ensure performance.
  // Debounced heavily (5 seconds) to avoid hitting Drive API limits.
  const lastExportedDataRef = useRef<string>('');
  const driveSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Payload of the queued export, so a re-render that changes nothing this
  // effect cares about (an annotation stroke, a timer tick) leaves the queued
  // export alone instead of pushing it out another 5 seconds.
  const pendingExportDataRef = useRef<string | null>(null);

  // Cancel a queued export on unmount only. Cancelling on every effect re-run
  // would let an ink stroke (which no longer reschedules) drop the widget
  // edit that scheduled the pending export.
  useEffect(
    () => () => {
      if (driveSyncTimerRef.current) clearTimeout(driveSyncTimerRef.current);
    },
    []
  );

  useEffect(() => {
    if (!user || isAdmin || !driveService || loading || !activeId) return;

    const active = dashboards.find((d) => d.id === activeId);
    if (!active) return;

    // Ink is excluded from the dedupe: a Drive re-export of the whole board
    // per annotation session is a lot of API traffic for markup the export
    // is not there to carry. The next real board edit ships current ink.
    // Use stamps are left out too, so a widget's first click of the day saves without a Drive export.
    const currentData = serializeWithoutInk(
      serializeDashboard(withoutUseStamps(active))
    );

    if (currentData === lastExportedDataRef.current) return;
    if (currentData === pendingExportDataRef.current) return;

    if (driveSyncTimerRef.current) clearTimeout(driveSyncTimerRef.current);
    pendingExportDataRef.current = currentData;

    driveSyncTimerRef.current = setTimeout(() => {
      pendingExportDataRef.current = null;
      void driveService
        .exportDashboard(withoutTransient(active))
        .then((newFileId) => {
          lastExportedDataRef.current = currentData;
          // If we got a new ID (e.g. first sync), save it back to Firestore
          // silently. Only `driveFileId` needs persisting, and `active` is a
          // 5s-old closure plus a Drive round trip by now — writing the whole
          // document would blind-overwrite whatever was saved in between, on
          // this device or another.
          if (
            newFileId !== active.driveFileId &&
            !isAuthBypass &&
            !viewAsSuppressesBackgroundWrites()
          ) {
            void updateDoc(
              doc(db, 'users', user.uid, 'dashboards', active.id),
              {
                driveFileId: newFileId,
                updatedAt: Date.now(),
              }
            ).catch((err: unknown) => {
              console.error('[Drive Sync] Failed to persist driveFileId:', err);
            });
          }
        })
        .catch((err: unknown) => {
          // Drive auth errors are surfaced via the latched
          // `setDriveAuthErrorHandler` toast that GoogleDriveService fires
          // from its throw sites (see utils/driveAuthErrors.ts). Duplicating
          // a per-call addToast here would bypass the latch and spam the
          // user with one toast per failed background export.
          console.error('[Drive Sync] Background export failed:', err);
        });
    }, 5000);
  }, [user, isAdmin, driveService, dashboards, activeId, loading]);

  // --- PII RESTORE EFFECT ---
  // When the active dashboard changes, attempt to restore any custom widget
  // names (PII) from the Drive PII supplement file. Firestore only stores the
  // scrubbed version; Drive is the authoritative source of PII fields.
  const lastPiiRestoredIdRef = useRef<string | null>(null);

  // After a Drive reconnect, clear the one-shot latch so a previously-failed
  // PII restore retries with the fresh token. Otherwise a teacher who saw
  // their custom widget names disappear (scrubbed Firestore copy with no
  // PII supplement loaded) keeps seeing the scrubbed version until they
  // switch dashboards and back. Mirrors the reset in SidebarBackgrounds.
  useDriveReconnected(() => {
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastPiiRestoredIdRef.current = null;
  });

  useEffect(() => {
    if (!driveService || !activeId || loading) return;
    // Only run once per dashboard switch
    if (lastPiiRestoredIdRef.current === activeId) return;
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastPiiRestoredIdRef.current = activeId;

    // Capture activeId to guard against race condition if it changes before the
    // async Drive call completes
    const currentId = activeId;

    void findPiiFile(driveService, currentId)
      .then(async (piiFile) => {
        if (!piiFile) {
          // No supplement found — clear any stale cached ID for this dashboard
          piiDriveFileIdRef.current.delete(currentId);
          dashboardPiiRef.current.delete(currentId);
          return;
        }
        // Cache the file ID so future saves can update in-place
        piiDriveFileIdRef.current.set(currentId, piiFile.id);
        const blob = await driveService.downloadFile(piiFile.id);
        const text = await blob.text();
        const pii = JSON.parse(text) as ReturnType<typeof extractDashboardPII>;
        if (Object.keys(pii).length === 0) {
          dashboardPiiRef.current.delete(currentId);
          return;
        }

        // Keep the supplement so the snapshot handler can re-apply it. Restore
        // alone is not enough: the widget's `version` is unchanged, so the next
        // server snapshot would hand back the scrubbed config as authoritative.
        // Stamp it against the versions currently in state — that is the server
        // copy this supplement is known to belong to.
        const current = dashboardsRef.current.find((d) => d.id === currentId);
        // Drive holds the last saved roster; never overlay it on names edited here and not saved yet.
        const unsaved =
          lastSavedDashboardIdRef.current === currentId
            ? unsavedPiiWidgetIds(current, lastSavedFieldsRef.current.widgets)
            : new Set<string>();
        // Drive still holds names cleared here; the pending clear will overwrite them.
        if (pendingPiiClearRef.current.has(currentId)) return;
        const restorable: DashboardPiiSupplement = Object.fromEntries(
          Object.entries(pii).filter(([widgetId]) => !unsaved.has(widgetId))
        );
        if (Object.keys(restorable).length === 0) return;
        if (current) {
          dashboardPiiRef.current.set(
            currentId,
            stampPiiVersions(current, restorable)
          );
        }
        setDashboards((prev) =>
          prev.map((d) =>
            d.id === currentId ? mergeDashboardPII(d, restorable) : d
          )
        );
      })
      .catch((err: unknown) => {
        // Clear stale file ID if Drive returns 404 (file was manually deleted).
        const isNotFound = err instanceof Error && err.message.includes('404');
        if (isNotFound) {
          piiDriveFileIdRef.current.delete(currentId);
          return;
        }
        // Drive auth errors are surfaced via the latched
        // `setDriveAuthErrorHandler` toast that driveService fires from its
        // throw sites (see utils/driveAuthErrors.ts). The previous code
        // here added a second message-matched toast per failed restore,
        // which spammed disconnected users on every board switch.
        console.warn('[PII Restore] Could not load supplement:', err);
      });
    // piiRestoreNonce re-runs this when the snapshot handler dropped a stale
    // supplement entry; the latch above is cleared alongside the bump.
  }, [activeId, loading, driveService, piiRestoreNonce]);

  // A forced reload waits for every board save and for running timers on the active board.
  useEffect(
    () =>
      registerReloadBlocker(() => {
        if (
          oldestUnsavedEditAtRef.current !== null ||
          saveTimerRef.current !== null ||
          pendingSaveCountRef.current > 0 ||
          chainedSavesInFlightRef.current > 0 ||
          parkedBoardsRef.current.size > 0
        )
          return 'unsaved-board';
        const active = dashboardsRef.current.find(
          (d) => d.id === activeIdRef.current
        );
        const running = active?.widgets.some((w) => {
          const config: object = w.config;
          return 'isRunning' in config && config.isRunning === true;
        });
        return running ? 'running-widget' : null;
      }),
    []
  );

  // Flush pending saves on page refresh/close. iPadOS Safari never fires
  // beforeunload, so pagehide and the hidden visibilitychange (the only events
  // a backgrounded tab reliably gets) run the same flush.
  useEffect(() => {
    const flushPendingSave = (mode: 'teardown' | 'hidden') => {
      // Boards switched away from may still be queued or waiting to retry.
      if (user && !loading) {
        for (const [parkedId, entry] of parkedBoardsRef.current) {
          const board = dashboardsRef.current.find((d) => d.id === parkedId);
          if (!board || serializeDashboard(board) === entry.data) continue;
          if (mode === 'teardown') {
            const data = serializeDashboard(board);
            // beforeunload and pagehide both fire; write each state once.
            if (entry.teardownData === data) continue;
            entry.teardownData = data;
            // Fold held-back remote edits in so the blind write keeps them, unless the copy predates this tab's own write.
            const baseline = saveBaselineFromFields(entry.fields);
            const toWrite =
              entry.serverCopy &&
              baseline &&
              heldCopyIsCurrent(
                entry,
                seenUpdatedAtsRef.current.get(parkedId),
                seenCountsRef.current.get(parkedId)
              )
                ? mergeDashboardForSave(board, entry.serverCopy, baseline)
                : board;
            void saveDashboard(toWrite, undefined, { skipDrive: true }).catch(
              (err: unknown) => {
                entry.teardownData = undefined;
                console.error('Flush save failed:', err);
              }
            );
          } else if (entry.flush !== 'queued') {
            flushParkedBoard(parkedId);
          }
        }
      }
      // oldestUnsavedEditAtRef tracks "content differs from what was saved";
      // saveTimerRef only tracks "a timer happens to be scheduled right now",
      // which the effect's cleanup clears on every re-render.
      if (
        oldestUnsavedEditAtRef.current === null ||
        !user ||
        loading ||
        !activeId
      )
        return;
      const active = dashboards.find((d) => d.id === activeId);
      if (!active) return;
      // This flush covers every edit up to now — cancel the debounced write so
      // it doesn't fire a second copy of the same document afterwards.
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      oldestUnsavedEditAtRef.current = null;
      const onFailed = (err: unknown) => {
        console.error('Flush save failed:', err);
        oldestUnsavedEditAtRef.current ??= Date.now();
      };
      // Only real teardown, where the merge transaction's server read would
      // never finish, writes blind.
      if (mode === 'teardown') {
        const { serializedData: savedData, fields: savedFields } =
          getDashboardSaveState(active);
        const baselineGenerationAtSave = baselineGenerationRef.current;
        void saveDashboard(active, undefined, { skipDrive: true }).then(
          () =>
            advanceSavedBaseline(
              active.id,
              savedData,
              savedFields,
              baselineGenerationAtSave
            ),
          onFailed
        );
        return;
      }
      // Hiding a tab is routine (app switch, iPad lock), so it takes the normal
      // baselined merge on the save chain, after any save already in flight.
      let saved: {
        data: string;
        fields: SavedFields;
        generation: number;
      } | null = null;
      void chainSave(() => {
        const board =
          dashboardsRef.current.find((d) => d.id === active.id) ?? active;
        const state = getDashboardSaveState(board);
        saved = {
          data: state.serializedData,
          fields: state.fields,
          generation: saveGenerationFor(board.id),
        };
        return saveDashboard(board, buildSaveBaseline(board.id));
      }).then((writtenAt) => {
        if (saved)
          advanceSavedBaseline(
            active.id,
            saved.data,
            saved.fields,
            saved.generation,
            writtenAt
          );
      }, onFailed);
    };
    const onTeardown = () => flushPendingSave('teardown');
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushPendingSave('hidden');
    };

    window.addEventListener('beforeunload', onTeardown);
    window.addEventListener('pagehide', onTeardown);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', onTeardown);
      window.removeEventListener('pagehide', onTeardown);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    dashboards,
    activeId,
    user,
    loading,
    saveDashboard,
    buildSaveBaseline,
    chainSave,
    flushParkedBoard,
    advanceSavedBaseline,
    saveGenerationFor,
  ]);

  const toggleToolVisibility = useCallback(
    (type: WidgetType | InternalToolType) => {
      setVisibleTools((prev) => {
        const next = prev.includes(type)
          ? prev.filter((t) => t !== type)
          : [...prev, type];
        localStorage.setItem('classroom_visible_tools', JSON.stringify(next));
        return next;
      });

      // Derive add vs remove from `prev` (dockItems) itself, not from the
      // outer `visibleTools` closure. Reading the closure desyncs the two
      // stores when React batches a previous setVisibleTools update that
      // hasn't flushed yet — the library then filters using a visibleTools
      // that no longer matches dockItems.
      setDockItems((prev) => {
        const exists = prev.some(
          (item) =>
            (item.type === 'tool' && item.toolType === type) ||
            (item.type === 'folder' && item.folder.items.includes(type))
        );
        let next: DockItem[];

        if (exists) {
          // Remove from dockItems (search globally in tools and folders)
          next = prev
            .map((item) => {
              if (item.type === 'folder') {
                return {
                  ...item,
                  folder: {
                    ...item.folder,
                    items: item.folder.items.filter((t) => t !== type),
                  },
                };
              }
              return item;
            })
            .filter(
              (item) => !(item.type === 'tool' && item.toolType === type)
            );
        } else {
          next = [...prev, { type: 'tool', toolType: type }];
        }

        localStorage.setItem('classroom_dock_items', JSON.stringify(next));
        return next;
      });
    },
    []
  );

  const setAllToolsVisibility = useCallback((visible: boolean) => {
    const nextTools = visible ? TOOLS.map((t) => t.type) : [];
    setVisibleTools(nextTools);
    localStorage.setItem('classroom_visible_tools', JSON.stringify(nextTools));

    const nextDock = visible ? migrateToDockItems(nextTools) : [];
    setDockItems(nextDock);
    localStorage.setItem('classroom_dock_items', JSON.stringify(nextDock));
  }, []);

  const reorderTools = useCallback(
    (tools: (WidgetType | InternalToolType)[]) => {
      setVisibleTools(tools);
      localStorage.setItem('classroom_visible_tools', JSON.stringify(tools));
    },
    []
  );

  const reorderLibrary = useCallback(
    (tools: (WidgetType | InternalToolType)[]) => {
      setLibraryOrder(tools);
      localStorage.setItem('spartboard_library_order', JSON.stringify(tools));

      if (!activeIdRef.current) return;
      setDashboards((prev) =>
        prev.map((d) =>
          d.id === activeIdRef.current ? { ...d, libraryOrder: tools } : d
        )
      );
    },
    []
  );

  const toggleToolHidden = useCallback(
    (type: WidgetType | InternalToolType) => {
      setHiddenTools((prev) => {
        const next = prev.includes(type)
          ? prev.filter((t) => t !== type)
          : [...prev, type];
        localStorage.setItem('spartboard_hidden_tools', JSON.stringify(next));
        return next;
      });
    },
    []
  );

  const reorderDockItems = useCallback((items: DockItem[]) => {
    setDockItems(items);
    localStorage.setItem('classroom_dock_items', JSON.stringify(items));
  }, []);

  // Use a ref to prevent duplicate processing of the same share ID
  // which can happen if dependencies change during the async load
  const processingRef = useRef<string | null>(null);

  // Pending share-import state. When a recipient opens /share/<id> we fetch
  // the shared doc and stash a snapshot here; the UI shows a 3-option picker
  // (Synced / View-Only / Copy) and calls importSharedBoard(mode) to commit.
  const [pendingShareImport, setPendingShareImport] =
    useState<PendingShareImport | null>(null);

  // Handle shared dashboard loading — fetches snapshot, then opens the picker.
  useEffect(() => {
    if (!pendingShareId || !user) return;
    if (processingRef.current === pendingShareId) return;

    const currentShareId = pendingShareId;
    processingRef.current = currentShareId;
    let mounted = true;

    const load = async () => {
      try {
        const sharedDb = await handleLoadSharedDashboard(currentShareId);
        if (!mounted) return;

        if (!sharedDb) {
          addToast('Shared board not found', 'error');
          clearPendingShare();
          return;
        }

        // Drive-backed shares are one-time exports; only Copy mode is
        // meaningful. Firestore-backed shares unlock all three modes.
        const driveBacked = currentShareId.startsWith('drive-');
        // For Drive-backed shares, the doc itself doesn't carry intendedMode —
        // force 'copy' so the recipient sees the single-action confirmation
        // path instead of the legacy 3-option picker.
        const sharedSnap = sharedDb as SharedBoardSnapshot | null;
        const docIntendedMode = sharedSnap?.intendedMode;
        // Substitute shares are never importable into a teacher's account —
        // they live only inside the /subs portal. Strip the mode here so the
        // import picker doesn't try to honor it.
        const importableMode: SharedBoardImportMode | undefined =
          docIntendedMode && docIntendedMode !== 'substitute'
            ? docIntendedMode
            : undefined;
        const intendedMode: SharedBoardImportMode | undefined = driveBacked
          ? 'copy'
          : importableMode;
        // The picker opens at once; live modes wait on the server's read of the host's account.
        const checkHost = !driveBacked && !isAuthBypass;
        setPendingShareImport({
          shareId: currentShareId,
          preview: sharedDb,
          driveBacked,
          ...(intendedMode ? { intendedMode } : {}),
          ...(isAuthBypass && !driveBacked ? { hostStaff: true } : {}),
          ...(checkHost ? { hostChecking: true } : {}),
        });
        if (checkHost) {
          // A failed check only warns, as before.
          void fetchShareHost(currentShareId)
            .catch((err: unknown) => {
              console.warn('Could not verify the share host:', err);
              return undefined;
            })
            .then((host?: ShareHostInfo) =>
              setPendingShareImport((prev) =>
                prev?.shareId === currentShareId && prev.hostChecking
                  ? {
                      shareId: prev.shareId,
                      preview: prev.preview,
                      driveBacked: prev.driveBacked,
                      ...(prev.intendedMode
                        ? { intendedMode: prev.intendedMode }
                        : {}),
                      ...(host ? { hostStaff: host.hostStaff } : {}),
                      ...(host?.hostName ? { hostName: host.hostName } : {}),
                    }
                  : prev
              )
            );
        }
      } catch (err) {
        console.error('Failed to load shared dashboard:', err);
        if (!mounted) return;
        addToast('Failed to load shared board', 'error');
        clearPendingShare();
      } finally {
        if (processingRef.current === currentShareId) {
          processingRef.current = null;
        }
      }
    };

    void load();

    return () => {
      mounted = false;
      if (processingRef.current === currentShareId) {
        processingRef.current = null;
      }
    };
  }, [
    pendingShareId,
    user,
    handleLoadSharedDashboard,
    addToast,
    clearPendingShare,
  ]);

  const cancelPendingShareImport = useCallback(() => {
    setPendingShareImport(null);
    clearPendingShare();
  }, [clearPendingShare]);

  const importSharedBoard = useCallback(
    async (mode: SharedBoardImportMode) => {
      const pending = pendingShareImport;
      if (!pending || !user) return;

      const { shareId, preview, driveBacked } = pending;
      if (!preview) return;

      // A live mode waits until the server has read the host's account.
      if (pending.hostChecking && mode !== 'copy') return;
      // Drive shares, and shares a non-staff account hosts, can only ever be a copy — guard against bypass.
      const effectiveMode: SharedBoardImportMode =
        driveBacked || pending.hostStaff === false ? 'copy' : mode;

      const maxOrder = dashboardsRef.current.reduce(
        (max, db) => Math.max(max, db.order ?? 0),
        0
      );

      const baseName = preview.name || 'Shared Board';
      const nameSuffix =
        effectiveMode === 'synced'
          ? ' (Synced)'
          : effectiveMode === 'view-only'
            ? ' (View-Only)'
            : ' (Copy)';

      const newDb: Dashboard = {
        id: crypto.randomUUID(),
        name: `${baseName}${nameSuffix}`,
        background: preview.background,
        widgets: preview.widgets ?? [],
        globalStyle: preview.globalStyle,
        settings: preview.settings,
        ...importedConnections(preview.connections),
        isDefault: false,
        createdAt: Date.now(),
        order: maxOrder + 1,
        ...(effectiveMode !== 'copy'
          ? {
              linkedShareId: shareId,
              linkedShareRole:
                effectiveMode === 'synced' ? 'collaborator' : 'viewer',
              // Only the name the server read from the host's account; the share doc's is host-written.
              ...(pending.hostName
                ? { linkedShareHostName: pending.hostName }
                : {}),
              linkedShareHostUid: preview.linkedShareHostUid,
              linkedShareEnded: false,
            }
          : {}),
      };

      try {
        await saveDashboard(newDb);

        // Join the shared doc's participants list so the host (and other
        // peers) can count us. Best-effort — don't block the import if the
        // join write fails (still useful as a one-way receiver).
        if (effectiveMode !== 'copy') {
          try {
            await joinSharedBoard(
              shareId,
              effectiveMode === 'synced' ? 'collaborator' : 'viewer',
              user.displayName ?? user.email ?? undefined
            );
          } catch (joinErr) {
            console.warn('Failed to join shared board participants:', joinErr);
          }
        }

        updateActiveId(newDb.id);
        const verb =
          effectiveMode === 'synced'
            ? 'Synced board imported'
            : effectiveMode === 'view-only'
              ? 'View-only board imported'
              : 'Board imported';
        addToast(verb, 'success');
      } catch (err) {
        console.error('Failed to import shared board:', err);
        addToast('Failed to import shared board', 'error');
      } finally {
        setPendingShareImport(null);
        clearPendingShare();
      }
    },
    [
      pendingShareImport,
      user,
      saveDashboard,
      joinSharedBoard,
      updateActiveId,
      addToast,
      clearPendingShare,
    ]
  );

  // ─────────────────────────────────────────────────────────────────────────
  // Live-share sync
  //
  // For every dashboard that's linked to a shared doc:
  //   - "owner" / "collaborator" roles MIRROR local changes into the shared
  //     doc on a debounced cadence.
  //   - All linked roles SUBSCRIBE to the shared doc so remote edits flow
  //     back into the local dashboard. We skip echoes by tagging mirror
  //     writes with our own uid in `updatedBy`.
  // ─────────────────────────────────────────────────────────────────────────

  /** Last serialized payload we mirrored per shareId — skip duplicate writes. */
  const lastMirroredRef = useRef<Map<string, string>>(new Map());
  // Payload the share refused per shareId: not resent, and never used as the merge baseline.
  const refusedMirrorRef = useRef<Map<string, string>>(new Map());
  // Payload in flight per shareId: dedupe only; it becomes the merge baseline once accepted.
  const pendingMirrorRef = useRef<Map<string, string>>(new Map());
  const linkedMirrorShareIdsRef = useRef<Set<string>>(new Set());
  // Per-share ink present when we first subscribed — the fallback merge
  // baseline before this device has mirrored or received anything.
  const mountInkBaselineRef = useRef<Map<string, DrawableObject[]>>(new Map());
  // Collections inside a live Synced / View-Only collection share (D3).
  const linkedTreeIds = useMemo(
    () => linkedTreeCollectionIds(collections),
    [collections]
  );
  const linkedTreeIdsRef = useRef(linkedTreeIds);
  useLayoutEffect(() => {
    linkedTreeIdsRef.current = linkedTreeIds;
  });
  /** Share ids whose listener has delivered at least one snapshot since it subscribed. */
  const sharedSnapshotSeenRef = useRef<Set<string>>(new Set());
  /** Per share, the doc as last received: the base for merging co-teachers' edits. */
  const sharedBaselineRef = useRef<Map<string, SharedBoardBaseline>>(new Map());
  /** Per share, a count of snapshots received, so a finished write never replaces a newer base. */
  const sharedSnapshotGenRef = useRef<Map<string, number>>(new Map());

  /** Pending debounced mirror timers per shareId. */
  const mirrorTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  // Mirror local edits → shared doc (debounced, 500ms).
  useEffect(() => {
    if (!user) return;

    // Track which shareIds are still actively linked this pass so we can
    // cancel any pending timers for dashboards that have been detached
    // (stopSharingDashboard / leaveSharedBoard) before their 500ms debounce
    // window elapses. Without this, a stale snapshot would land in the
    // shared doc after the user already stopped sharing.
    const liveShareIds = new Set<string>();
    // Every share a board still links to, mirrored or not (viewer, ended, host-less): their refs hold the snapshot baseline.
    const linkedShareIds = new Set<string>();

    dashboards.forEach((d) => {
      if (d.linkedShareId) linkedShareIds.add(d.linkedShareId);
      // A board whose host isn't recorded yet publishes nothing until its first snapshot vouches for the share.
      if (!d.linkedShareId || d.linkedShareEnded || !d.linkedShareHostUid)
        return;
      if (
        d.linkedShareRole !== 'owner' &&
        d.linkedShareRole !== 'collaborator'
      ) {
        return;
      }

      const shareId = d.linkedShareId;
      liveShareIds.add(shareId);
      // A board in a shared collection mirrors only while open and after its share has been read (D3).
      if (
        linkedTreeIds.has(d.collectionId ?? '') &&
        (d.id !== activeIdRef.current ||
          !sharedSnapshotSeenRef.current.has(shareId))
      ) {
        return;
      }

      // Scrub student PII before broadcasting. The local dashboard may have
      // had names merged back in from Drive (mergeDashboardPII); those must
      // never reach Firestore — least of all the cross-user shared_boards
      // collection. The mirror sees only scrubbed data.
      const scrubbed = withoutUseStamps(scrubDashboardPII(withoutTransient(d)));

      // Cheap dedupe based on the same fields the saveDashboard path uses.
      const payload = serializeForShare(scrubbed);
      const existing = mirrorTimersRef.current.get(shareId);
      const pendingPayload = pendingMirrorRef.current.get(shareId);
      // A different write in flight means the share may not hold the accepted payload, so resend it.
      if (
        (lastMirroredRef.current.get(shareId) === payload &&
          (pendingPayload === undefined || pendingPayload === payload)) ||
        pendingMirrorRef.current.get(shareId) === payload ||
        refusedMirrorRef.current.get(shareId) === payload
      ) {
        // A queued write now holds stale content (e.g. ink a snapshot just
        // erased) — drop it rather than let it echo back to the share.
        if (existing) {
          clearTimeout(existing);
          mirrorTimersRef.current.delete(shareId);
        }
        return;
      }
      if (existing) clearTimeout(existing);

      // The baseline that matches `scrubbed`: one received after it would read a co-teacher's edit as ours.
      const baseline = sharedBaselineRef.current.get(shareId);
      const timer = setTimeout(() => {
        mirrorTimersRef.current.delete(shareId);
        pendingMirrorRef.current.set(shareId, payload);
        const gen = sharedSnapshotGenRef.current.get(shareId);
        void mirrorSharedBoard(shareId, scrubbed, baseline)
          .then((written) => {
            if (pendingMirrorRef.current.get(shareId) === payload) {
              pendingMirrorRef.current.delete(shareId);
            }
            refusedMirrorRef.current.delete(shareId);
            // Only an accepted write is the baseline, and not over a snapshot that landed meanwhile.
            if (
              linkedMirrorShareIdsRef.current.has(shareId) &&
              sharedSnapshotGenRef.current.get(shareId) === gen
            ) {
              lastMirroredRef.current.set(shareId, payload);
            }
            // What we sent is the newest base until a snapshot says otherwise, so an undo before the echo stays.
            if (
              written &&
              linkedMirrorShareIdsRef.current.has(shareId) &&
              sharedSnapshotGenRef.current.get(shareId) === gen
            ) {
              sharedBaselineRef.current.set(
                shareId,
                sharedBoardBaseline(written)
              );
            }
          })
          .catch((err) => {
            console.warn('Mirror to shared board failed:', err);
            if (pendingMirrorRef.current.get(shareId) === payload) {
              pendingMirrorRef.current.delete(shareId);
            }
            // A refusal won't change until this board does, so don't resend the same payload.
            if ((err as { code?: string }).code === 'permission-denied') {
              refusedMirrorRef.current.set(shareId, payload);
            }
          });
      }, 500);
      mirrorTimersRef.current.set(shareId, timer);
    });

    // Cancel pending writes for shareIds that are no longer in the live set —
    // i.e. boards that were detached/unlinked while a debounce was queued.
    for (const [shareId, timer] of mirrorTimersRef.current) {
      if (!liveShareIds.has(shareId)) {
        clearTimeout(timer);
        mirrorTimersRef.current.delete(shareId);
      }
    }
    linkedMirrorShareIdsRef.current = linkedShareIds;
    for (const ref of [lastMirroredRef, pendingMirrorRef, refusedMirrorRef]) {
      for (const shareId of ref.current.keys()) {
        if (!linkedShareIds.has(shareId)) ref.current.delete(shareId);
      }
    }
    for (const shareId of sharedBaselineRef.current.keys()) {
      if (!liveShareIds.has(shareId)) sharedBaselineRef.current.delete(shareId);
    }
  }, [dashboards, user, mirrorSharedBoard, linkedTreeIds]);

  // Cleanup pending mirror timers on unmount so we don't write after teardown.
  useEffect(() => {
    const timers = mirrorTimersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  // Subscribe to remote edits on each linked share. We re-subscribe whenever
  // the set of (dashboardId, shareId) pairs changes; widget content edits do
  // NOT cause re-subscription because we read the dashboard list via ref.
  // Boards inside a shared collection are left out here: they listen only
  // while open (below), so a 20-board collection costs one listener, not 20.
  const linkedShareKeys = useMemo(
    () =>
      dashboards
        .filter(
          (d) => d.linkedShareId && !linkedTreeIds.has(d.collectionId ?? '')
        )
        .map((d) => `${d.id}:${d.linkedShareId}`)
        .sort()
        .join('|'),
    [dashboards, linkedTreeIds]
  );
  const activeTreeShareKey = useMemo(() => {
    const d = dashboards.find((x) => x.id === activeId);
    return d?.linkedShareId && linkedTreeIds.has(d.collectionId ?? '')
      ? `${d.id}:${d.linkedShareId}`
      : '';
  }, [dashboards, activeId, linkedTreeIds]);

  // Shares whose walls were already closed, and boards whose host was recorded, this session.
  const closedShareIdsRef = useRef(new Set<string>());
  const recordedHostBoardIdsRef = useRef(new Set<string>());

  // Latest-value handlers the share snapshot callbacks call, so permissions loading doesn't re-subscribe.
  const linkedShareHandlersRef = useRef<{
    closeWallsToEndedShare: (shareId: string, host?: string) => void;
    recordShareHost: (board: Dashboard, hostUid: string) => void;
  }>({
    closeWallsToEndedShare: () => undefined,
    recordShareHost: () => undefined,
  });

  // The ended share stops listing this teacher's walls.
  const closeWallsToEndedShare = (
    shareId: string,
    recordedHost: string | undefined
  ) => {
    if (isAuthBypass || !user) return;
    if (closedShareIdsRef.current.has(shareId)) return;
    closedShareIdsRef.current.add(shareId);
    const uid = user.uid;
    void (async () => {
      // A listener error or a cache miss also reports null: close only once the server confirms it.
      const snap = await getDoc(doc(db, 'shared_boards', shareId));
      const host: unknown = snap.data()?.originalAuthor;
      if (snap.exists() && (!recordedHost || host === recordedHost)) {
        closedShareIdsRef.current.delete(shareId);
        return;
      }
      await closeWallsToBoard(uid, shareId, new Set());
    })().catch((err: unknown) => {
      closedShareIdsRef.current.delete(shareId);
      console.error('Failed to close walls to the ended board:', err);
    });
  };

  // Boards joined before the host was recorded keep it from their first snapshot.
  const recordShareHost = (board: Dashboard, hostUid: string) => {
    if (recordedHostBoardIdsRef.current.has(board.id)) return;
    recordedHostBoardIdsRef.current.add(board.id);
    setDashboards((prev) =>
      prev.map((x) =>
        x.id === board.id && !x.linkedShareHostUid
          ? { ...x, linkedShareHostUid: hostUid }
          : x
      )
    );
    void updateDashboardFields(
      { ...board, linkedShareHostUid: hostUid },
      { linkedShareHostUid: hostUid }
    ).catch((err: unknown) => {
      console.error('Failed to record the share host:', err);
    });
  };

  useLayoutEffect(() => {
    linkedShareHandlersRef.current = {
      closeWallsToEndedShare,
      recordShareHost,
    };
  });

  const subscribeLinkedBoard = useCallback(
    (d: Dashboard): (() => void) => {
      if (!user) return () => undefined;
      const dashboardId = d.id;
      const shareId = d.linkedShareId;
      if (!shareId) return () => undefined;

      // Ink we already had when this share was first subscribed. It stands in
      // as the merge baseline until we have mirrored (or received) once, so
      // persisted local strokes a collaborator has since erased are treated
      // as remote deletes instead of local adds.
      if (!mountInkBaselineRef.current.has(shareId)) {
        mountInkBaselineRef.current.set(
          shareId,
          d.annotationOverlay?.objects ?? []
        );
      }

      let latest: SharedBoardSnapshot | null = null;
      let endChecking = false;
      let hostChecking = false;
      // A host-less (legacy) board's host once the server vouched for it, or a share re-created after the board.
      let verifiedHost: string | undefined;
      let recreated = false;
      let legacyChecking = false;
      // Failed checks back off on their own count, since every snapshot resets the relisten one.
      let legacyTries = 0;
      let legacyTimer: ReturnType<typeof setTimeout> | undefined;
      let disposed = false;
      let relistenTimer: ReturnType<typeof setTimeout> | undefined;
      let relistens = 0;
      let unsubscribe: () => void = () => undefined;
      // A check that resolves after a newer snapshot arrived is stale: handle the newer one afresh.
      const rerun = () => {
        if (latest) handleSnapshot(latest, false);
        else checkGone();
      };
      const scheduleRelisten = () => {
        if (disposed || relistenTimer) return;
        const delay =
          SHARE_RELISTEN_MS[Math.min(relistens, SHARE_RELISTEN_MS.length - 1)];
        relistens += 1;
        relistenTimer = setTimeout(() => {
          relistenTimer = undefined;
          if (disposed) return;
          unsubscribe();
          listen();
        }, delay);
      };
      // A cache miss or listener error also reports null: end the board only once the server confirms it.
      const checkGone = () => {
        if (endChecking) return;
        endChecking = true;
        const asked = latest;
        void shareStatus(shareId).then((status) => {
          endChecking = false;
          if (disposed) return;
          if (latest !== asked) rerun();
          else if (status === 'gone') handleSnapshot(null, true);
          else scheduleRelisten();
        });
      };
      const handleSnapshot = (
        remote: SharedBoardSnapshot | null,
        serverConfirmed: boolean
      ) => {
        const known = dashboardsRef.current.find((x) => x.id === dashboardId);
        const recordedHost = known?.linkedShareHostUid ?? verifiedHost;
        // An ended board re-attaches only when the server confirms the recorded host's share is back.
        if (remote && known?.linkedShareEnded && !serverConfirmed) {
          if (
            !hostChecking &&
            recordedHost &&
            remote.linkedShareHostUid === recordedHost
          ) {
            hostChecking = true;
            void shareIsHostedBy(shareId, recordedHost).then((hosted) => {
              hostChecking = false;
              if (disposed) return;
              if (latest !== remote) rerun();
              else if (hosted) handleSnapshot(remote, true);
            });
          }
          return;
        }
        // The share doc was deleted and its id re-created by someone else: treat it as ended.
        const hostChanged =
          !!remote &&
          (recreated ||
            (!!recordedHost && remote.linkedShareHostUid !== recordedHost));
        if (!remote || hostChanged) {
          // Shared doc deleted by the host (revoked). Behavior depends on
          // the local user's role:
          //  - viewer: View-Only is ephemeral end-to-end. Delete the local
          //    dashboard so the user doesn't accumulate zombie copies.
          //  - collaborator (or anything else): preserve content as a
          //    detached editable copy and flag `linkedShareEnded` so the
          //    UI can surface a "share ended" indicator.
          if (!known?.linkedShareEnded) {
            linkedShareHandlersRef.current.closeWallsToEndedShare(
              shareId,
              recordedHost
            );
          }
          const local = dashboardsRef.current.find((x) => x.id === dashboardId);
          // In a live shared collection, the collection's sync removes or keeps the board.
          const inSharedCollection = linkedTreeIdsRef.current.has(
            local?.collectionId ?? ''
          );
          if (local?.linkedShareRole === 'viewer' && !inSharedCollection) {
            const hostName = local.linkedShareHostName;
            // Switch active dashboard away if the doomed board is current.
            if (activeIdRef.current === dashboardId) {
              const next = dashboardsRef.current.find(
                (x) => x.id !== dashboardId
              );
              updateActiveId(next ? next.id : null);
            }
            // Delete from Firestore FIRST, then filter local state on success.
            // Otherwise a transient Firestore failure leaves the local view
            // gone but the persisted doc still present — on next load the
            // zombie reappears, which is exactly the state we're trying to
            // avoid for view-only.
            void deleteDashboardFirestore(dashboardId).then(
              () => {
                setDashboards((prev) =>
                  prev.filter((x) => x.id !== dashboardId)
                );
                addToast(
                  hostName
                    ? `Session closed by ${hostName}`
                    : 'View-only session closed by host',
                  'info'
                );
              },
              (err: unknown) => {
                console.error(
                  'Failed to delete view-only dashboard after host stopped sharing:',
                  err
                );
                // Fall back to the collaborator path (mark ended, keep
                // content) so the user has a non-broken board to recover
                // from. They can manually delete it later.
                setDashboards((prev) =>
                  prev.map((x) =>
                    x.id === dashboardId && !x.linkedShareEnded
                      ? { ...x, linkedShareEnded: true }
                      : x
                  )
                );
                addToast(
                  'View-only session closed, but we couldn’t remove the local copy. Try deleting it manually.',
                  'error'
                );
              }
            );
            return;
          }
          setDashboards((prev) =>
            prev.map((x) =>
              x.id === dashboardId && !x.linkedShareEnded
                ? { ...x, linkedShareEnded: true }
                : x
            )
          );
          return;
        }

        // An ended board never takes a host from whoever holds the share id now.
        const remoteHost = remote.linkedShareHostUid;
        if (known && !recordedHost && !known.linkedShareEnded) {
          // Our own share needs no check; anyone else's must predate this board, or it was re-created at the id.
          if (remoteHost && (remoteHost === user.uid || isAuthBypass)) {
            linkedShareHandlersRef.current.recordShareHost(known, remoteHost);
          } else {
            if (
              legacyChecking ||
              legacyTimer ||
              legacyTries >= LEGACY_HOST_CHECK_TRIES
            )
              return;
            legacyChecking = true;
            const retryLater = () => {
              legacyTries += 1;
              if (disposed || legacyTries >= LEGACY_HOST_CHECK_TRIES) return;
              legacyTimer = setTimeout(
                () => {
                  legacyTimer = undefined;
                  if (!disposed) rerun();
                },
                SHARE_RELISTEN_MS[
                  Math.min(legacyTries - 1, SHARE_RELISTEN_MS.length - 1)
                ]
              );
            };
            void fetchShareHost(shareId, dashboardId)
              .then((info) => {
                legacyChecking = false;
                if (disposed) return;
                if (info.shareNewer === true) {
                  recreated = true;
                } else if (info.shareNewer === false && remoteHost) {
                  verifiedHost = remoteHost;
                  linkedShareHandlersRef.current.recordShareHost(
                    known,
                    remoteHost
                  );
                } else {
                  retryLater();
                  return;
                }
                rerun();
              })
              .catch((err: unknown) => {
                legacyChecking = false;
                console.warn('Could not verify the share host:', err);
                retryLater();
              });
            return;
          }
        }

        // Merge against the copy we last received so a local edit not yet
        // mirrored survives, and our own echo (which may carry a co-teacher's
        // edit folded in by the mirror) is applied like any other snapshot.
        // Viewers never edit, so they always take the share as is.
        const baseline =
          known?.linkedShareRole === 'viewer'
            ? undefined
            : sharedBaselineRef.current.get(shareId);
        sharedBaselineRef.current.set(shareId, sharedBoardBaseline(remote));
        sharedSnapshotGenRef.current.set(
          shareId,
          (sharedSnapshotGenRef.current.get(shareId) ?? 0) + 1
        );
        const remoteWith = remote as Dashboard & {
          updatedBy?: string;
        };
        if (!baseline && remoteWith.updatedBy === user.uid) return;

        // Apply remote content patch to the local dashboard. This runs for
        // every role:
        //   - owner       receives collaborator edits (Synced bidirectional)
        //   - collaborator receives owner + peer edits (Synced bidirectional)
        //   - viewer       receives owner edits (View-Only one-way)
        const hasBaseline = lastMirroredRef.current.has(shareId);
        setDashboards((prev) => {
          const x = prev.find((b) => b.id === dashboardId);
          if (!x) return prev;
          const { vpW, vpH } = getCurrentViewport();
          // Hydrate pixel x/y/w/h for this viewport: the remote may have
          // been authored on a screen with different dimensions, so its
          // pixel fields are stale. Proportional fields are the source of
          // truth and stay identical across devices.
          const hydrate = (widgets: WidgetData[]): WidgetData[] =>
            hydrateDashboardForViewport({ ...x, widgets }, vpW, vpH).widgets;
          const remoteWidgets = remote.widgets
            ? hydrate(remote.widgets)
            : x.widgets;
          // Without a baseline (first snapshot on this device) the share wins.
          const widgets =
            remote.widgets && baseline
              ? hydrate(
                  mergeSharedWidgets(
                    x.widgets,
                    remote.widgets,
                    baseline.widgets
                  )
                )
              : keepLocalUseStamps(remoteWidgets, x.widgets);
          const keepLocal = <T,>(local: T, server: T, base: T): T =>
            baseline &&
            stableStringify(local ?? null) !== stableStringify(base ?? null)
              ? local
              : server;
          const background =
            keepLocal<string | undefined>(
              x.background,
              remote.background ?? x.background,
              baseline?.background
            ) ?? x.background;
          const globalStyle = keepLocal(
            x.globalStyle,
            remote.globalStyle ?? x.globalStyle,
            baseline?.globalStyle
          );
          const settings = keepLocal(
            x.settings,
            remote.settings ?? x.settings,
            baseline?.settings
          );
          // A co-teacher's widget edit invalidates local undo for that board.
          // Both sides go through the same PII scrub and key-stable serializer:
          // comparing the remote (scrubbed, Firestore-sorted) against the local
          // copy (PII merged back in) marked every snapshot of a roster-bearing
          // board as a remote edit and wiped the undo stack.
          const widgetsChanged =
            widgetMirrorSignature(widgets) !== widgetMirrorSignature(x.widgets);
          if (widgetsChanged) widgetHistoryRef.current.delete(dashboardId);
          // A share doc written before it carried Connections leaves the local ones alone.
          const connections =
            remote.connections === undefined
              ? x.connections
              : mergeSharedConnections(
                  x,
                  remote,
                  baseline,
                  x.linkedShareRole === 'owner'
                );
          const connectionsChanged =
            stableStringify(connections ?? []) !==
            stableStringify(x.connections ?? []);
          const next: Dashboard = {
            ...x,
            widgets,
            background,
            globalStyle,
            settings,
            ...(connectionsChanged && { connections }),
            // Live annotation overlay — hosts and collaborators push
            // strokes through this field so all participants see strokes
            // appear in real time. Merged per object against the last
            // payload we mirrored: taking the remote array wholesale made
            // two co-annotating teachers erase each other's strokes.
            // Falls back to the local copy when the remote omits it
            // (legacy docs).
            annotationOverlay: remote.annotationOverlay
              ? {
                  ...remote.annotationOverlay,
                  canvasWidth:
                    remote.annotationOverlay.canvasWidth ??
                    x.annotationOverlay?.canvasWidth,
                  canvasHeight:
                    remote.annotationOverlay.canvasHeight ??
                    x.annotationOverlay?.canvasHeight,
                  // Without a mirrored payload (first snapshot on this
                  // device, or after a mirror failure/unlink cleared it)
                  // every local object would look like a local add and
                  // resurrect ink a collaborator just erased. Fall back to
                  // the copy we last received, else the ink at subscribe time.
                  objects: mergeAnnotationObjects(
                    x.annotationOverlay?.objects ?? [],
                    remote.annotationOverlay.objects ?? [],
                    hasBaseline
                      ? mirroredAnnotationBaseline(
                          lastMirroredRef.current.get(shareId)
                        )
                      : (baseline?.annotationObjects ??
                          mountInkBaselineRef.current.get(shareId) ??
                          [])
                  ),
                }
              : x.annotationOverlay,
            linkedShareEnded: false,
          };
          // Prime the mirror dedupe with the share's own content, scrubbed
          // exactly as the mirror effect scrubs: a received snapshot is never
          // written back, while local edits the share has not seen stay
          // pending. Priming with the unscrubbed merged board made two open
          // tabs echo every snapshot back at each other, so a fresh edit was
          // overwritten within a second.
          lastMirroredRef.current.set(
            shareId,
            serializeForShare(
              withoutUseStamps(
                scrubDashboardPII(
                  withoutTransient({
                    ...next,
                    widgets: remoteWidgets,
                    background: remote.background ?? x.background,
                    globalStyle: remote.globalStyle ?? x.globalStyle,
                    settings: remote.settings ?? x.settings,
                    annotationOverlay:
                      remote.annotationOverlay ?? next.annotationOverlay,
                    connections: remote.connections ?? x.connections,
                  })
                )
              )
            )
          );
          if (
            !widgetsChanged &&
            background === x.background &&
            globalStyle === x.globalStyle &&
            settings === x.settings &&
            !connectionsChanged &&
            stableStringify(next.annotationOverlay ?? null) ===
              stableStringify(x.annotationOverlay ?? null) &&
            !x.linkedShareEnded
          ) {
            return prev;
          }
          return prev.map((b) => (b.id === dashboardId ? next : b));
        });
      };

      const listen = () => {
        unsubscribe = subscribeToSharedBoard(shareId, (remote, meta) => {
          if (remote && meta?.pending) {
            // A server-read share may mirror; our unaccepted write is baselined by the mirror's result.
            if (!meta.fromCache) sharedSnapshotSeenRef.current.add(shareId);
            return;
          }
          sharedSnapshotSeenRef.current.add(shareId);
          latest = remote;
          if (remote) {
            relistens = 0;
            handleSnapshot(remote, false);
          } else {
            checkGone();
          }
        });
      };
      listen();
      return () => {
        disposed = true;
        clearTimeout(relistenTimer);
        clearTimeout(legacyTimer);
        unsubscribe();
      };
    },
    [
      user,
      subscribeToSharedBoard,
      addToast,
      deleteDashboardFirestore,
      updateActiveId,
    ]
  );

  useEffect(() => {
    if (!user || !linkedShareKeys) return;
    const keys = new Set(linkedShareKeys.split('|'));
    const unsubs = dashboardsRef.current
      .filter((d) => keys.has(`${d.id}:${d.linkedShareId}`))
      .map(subscribeLinkedBoard);
    return () => {
      unsubs.forEach((u) => u());
    };
    // linkedShareKeys captures only structural changes (which share/dashboard
    // pairs exist), not content edits — so we don't re-subscribe on every edit.
  }, [linkedShareKeys, user, subscribeLinkedBoard]);

  // The open board of a shared collection: its first snapshot is the one-shot read on open (D3).
  useEffect(() => {
    if (!user || !activeTreeShareKey) return;
    const d = dashboardsRef.current.find(
      (x) => `${x.id}:${x.linkedShareId}` === activeTreeShareKey
    );
    const shareId = d?.linkedShareId;
    if (!d || !shareId) return;
    const seen = sharedSnapshotSeenRef.current;
    const baselines = sharedBaselineRef.current;
    const unsub = subscribeLinkedBoard(d);
    return () => {
      unsub();
      seen.delete(shareId);
      baselines.delete(shareId);
    };
  }, [activeTreeShareKey, user, subscribeLinkedBoard]);

  const stopSharingDashboard = useCallback(
    async (dashboardId: string) => {
      const target = dashboardsRef.current.find((d) => d.id === dashboardId);
      if (!target?.linkedShareId) return;

      const shareId = target.linkedShareId;
      const isOwner = target.linkedShareRole === 'owner';
      const isViewer = target.linkedShareRole === 'viewer';

      try {
        if (isOwner) {
          await stopSharingBoard(shareId);
        } else {
          // Guest: leave participants list. Local-side handling diverges by
          // role (see below).
          await leaveSharedBoard(shareId);
        }
      } catch (err) {
        console.error('Failed to tear down share:', err);
        addToast('Failed to stop sharing', 'error');
        return;
      }

      // The board's members stop reading this teacher's walls.
      if (user) {
        closedShareIdsRef.current.add(shareId);
        void closeWallsToBoard(user.uid, shareId, new Set()).catch((err) => {
          console.error('Failed to close walls to the left board:', err);
        });
      }

      // Viewer leaving a View-Only board: View-Only is ephemeral end-to-end,
      // so the local copy is removed instead of being kept as a detached
      // editable dashboard. Switch active dashboard away first if needed.
      if (isViewer) {
        if (activeIdRef.current === dashboardId) {
          const next = dashboardsRef.current.find((x) => x.id !== dashboardId);
          updateActiveId(next ? next.id : null);
        }
        // Delete from Firestore first, then filter local state on success.
        // Optimistically filtering before the Firestore round-trip leaves
        // the doc orphaned if the delete fails — on next load it would
        // reappear with `linkedShareId` cleared (since `leaveSharedBoard`
        // ran), which is exactly the zombie copy view-only is supposed to
        // avoid.
        try {
          await deleteDashboardFirestore(dashboardId);
        } catch (err) {
          console.error('Failed to delete view-only dashboard on leave:', err);
          addToast(
            'Left the share, but we couldn’t remove the local copy. Try deleting it manually.',
            'error'
          );
          return;
        }
        setDashboards((prev) => prev.filter((d) => d.id !== dashboardId));
        addToast('Left view-only board', 'success');
        return;
      }

      // Clear linkage on the local dashboard so the mirror/subscribe effects
      // detach. The board's contents stay as a normal local dashboard for
      // owners stopping a share and for collaborators leaving Synced.
      const detached: Dashboard = {
        ...target,
        linkedShareId: undefined,
        linkedShareRole: undefined,
        linkedShareHostName: undefined,
        linkedShareHostUid: undefined,
        linkedShareEnded: undefined,
      };
      setDashboards((prev) =>
        prev.map((d) => (d.id === dashboardId ? detached : d))
      );
      try {
        // Only the link bookkeeping changed. `detached` may be an inactive
        // board with no save baseline, so writing the whole document would
        // overwrite its widgets with whatever this device last read.
        await updateDashboardFields(detached, {
          linkedShareId: deleteField(),
          linkedShareRole: deleteField(),
          linkedShareHostName: deleteField(),
          linkedShareHostUid: deleteField(),
          linkedShareEnded: deleteField(),
        });
      } catch (err) {
        console.error('Failed to persist detached share state:', err);
      }
      addToast(isOwner ? 'Stopped sharing' : 'Left shared board', 'success');
    },
    [
      stopSharingBoard,
      leaveSharedBoard,
      updateDashboardFields,
      addToast,
      deleteDashboardFirestore,
      updateActiveId,
      user,
    ]
  );

  // --- FOLDER ACTIONS ---
  const addFolder = useCallback(
    (name: string) => {
      const newFolder: DockFolder = {
        id: crypto.randomUUID(),
        name,
        items: [],
      };
      setDockItems((prev) => {
        const next = [...prev, { type: 'folder' as const, folder: newFolder }];
        localStorage.setItem('classroom_dock_items', JSON.stringify(next));
        return next;
      });
      addToast(`Folder "${name}" created`);
    },
    [addToast]
  );

  const createFolderWithItems = useCallback(
    (name: string, items: (WidgetType | InternalToolType)[]) => {
      setDockItems((prev) => {
        // 1. Remove items from their current locations
        let currentItems = [...prev];
        items.forEach((type) => {
          currentItems = currentItems
            .map((item) => {
              if (item.type === 'folder') {
                return {
                  ...item,
                  folder: {
                    ...item.folder,
                    items: item.folder.items.filter((t) => t !== type),
                  },
                };
              }
              return item;
            })
            .filter(
              (item) => !(item.type === 'tool' && item.toolType === type)
            );
        });

        // 2. Create new folder with items
        const newFolder: DockFolder = {
          id: crypto.randomUUID(),
          name,
          items,
        };

        // 3. Add to dock
        const next = [
          ...currentItems,
          { type: 'folder' as const, folder: newFolder },
        ];
        localStorage.setItem('classroom_dock_items', JSON.stringify(next));
        return next;
      });
      addToast('Group created');
    },
    [addToast]
  );

  const renameFolder = useCallback((id: string, name: string) => {
    setDockItems((prev) => {
      const next = prev.map((item) =>
        item.type === 'folder' && item.folder.id === id
          ? { ...item, folder: { ...item.folder, name } }
          : item
      );
      localStorage.setItem('classroom_dock_items', JSON.stringify(next));
      return next;
    });
  }, []);

  const deleteFolder = useCallback(
    (id: string) => {
      setDockItems((prev) => {
        const folder = prev.find(
          (item) => item.type === 'folder' && item.folder.id === id
        );
        if (!folder || folder.type !== 'folder') return prev;

        // Move items back to root dock
        const folderItems: DockItem[] = folder.folder.items.map((type) => ({
          type: 'tool',
          toolType: type,
        }));

        const next = prev
          .filter((item) => !(item.type === 'folder' && item.folder.id === id))
          .concat(folderItems);

        localStorage.setItem('classroom_dock_items', JSON.stringify(next));
        return next;
      });
      addToast('Folder removed');
    },
    [addToast]
  );

  const addItemToFolder = useCallback(
    (folderId: string, type: WidgetType | InternalToolType) => {
      setDockItems((prev) => {
        // 1. Remove the tool from wherever it was (top-level or another folder)
        const cleaned = prev
          .map((item) => {
            if (item.type === 'folder') {
              return {
                ...item,
                folder: {
                  ...item.folder,
                  items: item.folder.items.filter((t) => t !== type),
                },
              };
            }
            return item;
          })
          .filter((item) => !(item.type === 'tool' && item.toolType === type));

        // 2. Add it to the target folder
        const next = cleaned.map((item) =>
          item.type === 'folder' && item.folder.id === folderId
            ? {
                ...item,
                folder: {
                  ...item.folder,
                  items: [...item.folder.items, type],
                },
              }
            : item
        );

        localStorage.setItem('classroom_dock_items', JSON.stringify(next));
        return next;
      });
    },
    []
  );

  const removeItemFromFolder = useCallback(
    (folderId: string, type: WidgetType | InternalToolType) => {
      setDockItems((prev) => {
        const next = prev.map((item) =>
          item.type === 'folder' && item.folder.id === folderId
            ? {
                ...item,
                folder: {
                  ...item.folder,
                  items: item.folder.items.filter((t) => t !== type),
                },
              }
            : item
        );
        localStorage.setItem('classroom_dock_items', JSON.stringify(next));
        return next;
      });
    },
    []
  );

  const moveItemOutOfFolder = useCallback(
    (folderId: string, type: WidgetType | InternalToolType, index: number) => {
      setDockItems((prev) => {
        // Remove from folder
        const cleaned = prev.map((item) =>
          item.type === 'folder' && item.folder.id === folderId
            ? {
                ...item,
                folder: {
                  ...item.folder,
                  items: item.folder.items.filter((t) => t !== type),
                },
              }
            : item
        );

        // Insert at root level at specified index
        const next = [...cleaned];
        next.splice(index, 0, { type: 'tool', toolType: type });

        localStorage.setItem('classroom_dock_items', JSON.stringify(next));
        return next;
      });
    },
    []
  );

  const reorderFolderItems = useCallback(
    (folderId: string, newItems: (WidgetType | InternalToolType)[]) => {
      setDockItems((prev) => {
        const next = prev.map((item) =>
          item.type === 'folder' && item.folder.id === folderId
            ? {
                ...item,
                folder: {
                  ...item.folder,
                  items: newItems,
                },
              }
            : item
        );
        localStorage.setItem('classroom_dock_items', JSON.stringify(next));
        return next;
      });
    },
    []
  );

  const createNewDashboard = useCallback(
    async (
      name: string,
      data?: Dashboard,
      options?: {
        collectionId?: string | null;
        silent?: boolean;
        keepId?: boolean;
      }
    ): Promise<string | undefined> => {
      if (!user) {
        if (!options?.silent)
          addToast('Must be signed in to create dashboard', 'error');
        return undefined;
      }

      const maxOrder = dashboards.reduce(
        (max, db) => Math.max(max, db.order ?? 0),
        0
      );

      // Resolving collectionId up front lets us write the new Board into its
      // target Collection in a single Firestore write — no second round-trip
      // through moveBoardToCollection.
      const collectionId = options?.collectionId ?? null;

      const newDb: Dashboard = data
        ? {
            // A new board has no Drive file of its own; the first save creates one.
            ...(options?.keepId
              ? withoutDriveFileId(data)
              : withOwnNextUpSessions(withoutDriveFileId(data))),
            id: options?.keepId ? data.id : crypto.randomUUID(),
            name,
            order: data.order ?? maxOrder + 1,
            collectionId,
          }
        : {
            id: crypto.randomUUID(),
            name,
            // The admin's building or district default; a template's own background still wins (D24).
            background: defaultBackgroundFor(
              await loadBoardBackgroundDefaults(),
              selectedBuildings
            ),
            settings: { backgroundFromApp: true },
            widgets: [],
            createdAt: Date.now(),
            order: maxOrder + 1,
            collectionId,
            isPinned: false,
          };

      try {
        await saveDashboard(newDb);
        if (!options?.silent) {
          updateActiveId(newDb.id);
          addToast(`Dashboard "${name}" ready`);
        }
        return newDb.id;
      } catch (err) {
        logError('DashboardContext.createNewDashboard', err, {
          uid: user.uid,
          name,
          collectionId,
        });
        if (options?.silent) {
          // Silent callers (e.g. importSharedCollection) need to detect
          // failure via rejection — re-throw so Promise.allSettled can count.
          throw err;
        }
        addToast('Failed to create dashboard', 'error');
        return undefined;
      }
    },
    [
      user,
      dashboards,
      saveDashboard,
      addToast,
      updateActiveId,
      selectedBuildings,
    ]
  );

  // ─────────────────────────────────────────────────────────────────────────
  // Collection share + import actions
  // ─────────────────────────────────────────────────────────────────────────

  const shareCollection = useCallback(
    async (input: {
      collection: Collection;
      boards: Dashboard[];
      tree?: CopyShareTree;
    }): Promise<string> => {
      if (!user) throw new Error('Not authenticated');
      return sharedCollectionApi.shareCollection({
        ...input,
        hostUid: user.uid,
        hostDisplayName: user.displayName,
      });
    },
    [user, sharedCollectionApi]
  );

  const shareLinkedCollection = useCallback(
    async (input: {
      collection: Collection;
      boards: Dashboard[];
      tree: CopyShareTree;
      mode: LinkedCollectionMode;
    }): Promise<string> => {
      if (!user) throw new Error('Not authenticated');
      if (input.boards.some((b) => b.linkedShareId && !b.linkedShareEnded)) {
        throw new Error('A board in this folder is already shared live');
      }
      if (
        input.boards.length > LINKED_COLLECTION_MAX_BOARDS ||
        input.tree.sections.length - 1 > LINKED_COLLECTION_MAX_SECTIONS
      ) {
        throw new Error('This folder is too big to share live');
      }
      // Stamped on each board share before the link doc exists, so no recipient sees a half-made link.
      const linkId = crypto.randomUUID();
      const hostName = user.displayName ?? user.email ?? undefined;
      const shareIdByBoard = new Map<string, string>();
      const results = await Promise.allSettled(
        input.boards.map(async (board) => {
          const shareId = await shareDashboardFirestore(
            scrubDashboardPII(withoutTransient(board)),
            input.mode,
            hostName,
            undefined,
            linkId,
            linkedBoardShareId(linkId, board.id)
          );
          shareIdByBoard.set(board.id, shareId);
        })
      );
      const failed = results.find(
        (r): r is PromiseRejectedResult => r.status === 'rejected'
      );

      const linkFields = (shareId: string) => ({
        linkedShareId: shareId,
        linkedShareRole: 'owner' as const,
        linkedShareHostName: hostName,
        linkedShareHostUid: user.uid,
        linkedShareEnded: false,
      });
      try {
        if (failed) throw failed.reason;
        setDashboards((prev) =>
          prev.map((d) => {
            const shareId = shareIdByBoard.get(d.id);
            return shareId ? { ...d, ...linkFields(shareId) } : d;
          })
        );
        // Linkage fields only, as in handleShareDashboard: most of these boards have no save baseline.
        await Promise.all(
          input.boards.map((board) => {
            const shareId = shareIdByBoard.get(board.id) ?? '';
            return updateDashboardFields(
              { ...board, ...linkFields(shareId) },
              linkFields(shareId)
            );
          })
        );
        const layout = linkedCollectionLayout(input.tree, shareIdByBoard);
        await linkedCollectionApi.createLinkedCollection({
          linkId,
          hostUid: user.uid,
          hostName: hostName ?? null,
          mode: input.mode,
          name: input.collection.name,
          color: input.collection.color,
          icon: input.collection.icon,
          ...layout,
        });
      } catch (err) {
        // Put back each board's earlier linkage (an ended share keeps its state).
        const before = new Map(input.boards.map((b) => [b.id, b]));
        const priorLink = (b: Dashboard) => ({
          linkedShareId: b.linkedShareId,
          linkedShareRole: b.linkedShareRole,
          linkedShareHostName: b.linkedShareHostName,
          linkedShareHostUid: b.linkedShareHostUid,
          linkedShareEnded: b.linkedShareEnded,
        });
        setDashboards((prev) =>
          prev.map((d) => {
            const orig = before.get(d.id);
            return orig ? { ...d, ...priorLink(orig) } : d;
          })
        );
        await Promise.allSettled([
          ...input.boards.map((board) =>
            updateDashboardFields(
              board,
              Object.fromEntries(
                Object.entries(priorLink(board)).map(([k, v]) => [
                  k,
                  v ?? deleteField(),
                ])
              )
            )
          ),
          ...[...shareIdByBoard.values()].map((id) => stopSharingBoard(id)),
        ]);
        throw err;
      }

      // The link already works for recipients, so a failed tag here is logged, not thrown.
      try {
        await collectionsApi.setCollectionLink(input.collection.id, {
          linkedCollectionId: linkId,
          linkedCollectionRole: 'owner',
          linkedCollectionEnded: false,
        });
      } catch (err) {
        logError('DashboardContext.shareLinkedCollection.collection', err, {
          linkId,
        });
      }
      return linkId;
    },
    [
      user,
      shareDashboardFirestore,
      stopSharingBoard,
      linkedCollectionApi,
      updateDashboardFields,
      collectionsApi,
    ]
  );

  const shareSubstituteCollection = useCallback(
    async (
      input: CollectionSubstituteShareInput &
        SubShareTree & {
          collection: Collection;
          boards: Dashboard[];
          sourceId: string;
          onBundle?: (bundle: SubShareBundle) => void;
          onWarnings?: (messages: string[]) => void;
        }
    ): Promise<string> => {
      if (!user) throw new Error('Not authenticated');
      const warn = subShareWarner(input.onWarnings, addToast);

      // Resolve Drive grants BEFORE the share write so they persist atomically
      // on the parent doc — identical strategy to `handleShareSubstituteDashboard`.
      // Drive's `permissions.create` is idempotent (same (file,email) returns
      // the SAME permissionId), so we pre-list each file's permissions and
      // reuse an existing grant when present. This lets the reconcile sweep's
      // refcounting skip a revoke that another active share still depends on.
      const subEmails = input.subEmails ?? [];
      const fileIds = (input.sharedRosters ?? []).map((r) => r.driveFileId);
      const { driveGrants, failedPairs } = await resolveSubShareDriveGrants({
        driveService,
        fileIds,
        emails: subEmails,
        scope: 'shareSubstituteCollection',
      });

      const namesOutcome = {
        attempted: false,
        missed: [] as string[],
        unread: [] as string[],
      };
      const shareId = await sharedCollectionApi.shareSubstituteCollection({
        ...input,
        hostUid: user.uid,
        hostDisplayName: user.displayName,
        driveGrants: driveGrants.length > 0 ? driveGrants : undefined,
        // Kept as chosen so a failed grant never drops a class; a share with no named sub carries none.
        sharedRosters: subEmails.length > 0 ? input.sharedRosters : [],
        names: {
          write: async (id, names) => {
            namesOutcome.attempted = true;
            const write = await writeSubShareNamesFile({
              drive: driveService,
              shareId: id,
              names,
              emails: subEmails,
            });
            namesOutcome.missed = write ? write.failedEmails : subEmails;
            return write;
          },
          readQueue: driveQueueReader(driveService, user?.uid),
          readWallPosts: wallPostsReader(user?.uid),
          onIncomplete: (labels) => {
            namesOutcome.unread = labels;
          },
        },
      });

      if (namesOutcome.unread.length > 0) {
        warn(
          `Share created, but this could not be read, so the sub starts without it: ${namesOutcome.unread.join(', ')}.`,
          'warning'
        );
      }

      // Names live in Drive because the board snapshot is scrubbed of them, so
      // a sub without that file sees a widget with an empty roster.
      if (namesOutcome.attempted && namesOutcome.missed.length > 0) {
        warn(
          'Share created, but the student names on these boards could not be shared with every sub. Reconnect Google Drive and update the share.',
          'warning'
        );
      }

      // Surface partial Drive-grant failures so the host can retry / hand-share
      // rather than a sub silently lacking roster access (mirrors the
      // single-board substitute-share toast). The share doc is already
      // written, so the remedy is "Add sub email" in the sub-shares manager,
      // which retries the grant, or hand-sharing the file.
      if (failedPairs.length > 0) {
        const missedEmails = Array.from(
          new Set(failedPairs.map((p) => p.email))
        );
        warn(
          `Share created, but roster access could not be granted to: ${missedEmails.join(
            ', '
          )}. Reconnect Google Drive and create a new share, or share the roster file manually.`,
          'error'
        );
      } else if (subEmails.length > 0 && fileIds.length === 0) {
        // Sub emails were entered but the active roster has no linked Drive
        // file (e.g. ClassLink-imported, not Drive-synced), so no grant was
        // even attempted. Without this the share is created with subEmails
        // persisted but zero Drive access and no feedback to the host.
        warn(
          'Share created, but your active roster has no linked Drive file — sub(s) will not get roster access. Share the roster file manually if they need it.',
          'warning'
        );
      }

      warn.flush();
      return shareId;
    },
    [user, sharedCollectionApi, driveService, addToast]
  );

  /**
   * Host action: re-push the collection's current boards into an existing sub
   * share, optionally with new named subs. Drive grants for any newly named sub
   * are resolved first, the same way create does, so the share doc lands with
   * them.
   */
  const updateSubstituteCollectionShare = useCallback(
    async (
      input: SubShareTree & {
        shareId: string;
        collection: Collection;
        boards: Dashboard[];
        expiresAt?: number;
        availableFrom?: number;
        availableThrough?: number;
        subEmails?: string[];
        sharedRosters?: SubstituteShareRoster[];
        onBundle?: (bundle: SubShareBundle) => void;
        onWarnings?: (messages: string[]) => void;
      }
    ): Promise<void> => {
      if (!user) throw new Error('Not authenticated');
      const warn = subShareWarner(input.onWarnings, addToast);
      const subEmails = input.subEmails ?? [];
      const fileIds = (input.sharedRosters ?? []).map((r) => r.driveFileId);
      const { driveGrants, failedPairs } = await resolveSubShareDriveGrants({
        driveService,
        fileIds,
        emails: subEmails,
        scope: 'updateSubstituteCollectionShare',
      });

      // An empty list is a real edit — the teacher took every named sub off —
      // so it goes through as [] rather than reading as "left alone". The
      // grants those subs hold are revoked by the sweep, not dropped here.
      const clearedEverySub =
        input.subEmails !== undefined && subEmails.length === 0;

      const namesOutcome = {
        attempted: false,
        missed: [] as string[],
        unread: [] as string[],
      };
      await sharedCollectionApi.updateSubstituteShare({
        ...input,
        ...(input.subEmails !== undefined ? { subEmails } : {}),
        ...(driveGrants.length > 0 ? { driveGrants } : {}),
        ...(clearedEverySub
          ? { sharedRosters: [] }
          : input.sharedRosters
            ? { sharedRosters: input.sharedRosters }
            : {}),
        names: {
          write: async (id, names, existingFileId) => {
            namesOutcome.attempted = true;
            const write = await writeSubShareNamesFile({
              drive: driveService,
              shareId: id,
              names,
              emails: subEmails,
              existingFileId,
            });
            namesOutcome.missed = write ? write.failedEmails : subEmails;
            return write;
          },
          readQueue: driveQueueReader(driveService, user?.uid),
          readWallPosts: wallPostsReader(user?.uid),
          onIncomplete: (labels) => {
            namesOutcome.unread = labels;
          },
        },
      });

      if (namesOutcome.unread.length > 0) {
        warn(
          `Boards updated, but this could not be read, so the sub starts without it: ${namesOutcome.unread.join(', ')}.`,
          'warning'
        );
      }

      if (namesOutcome.attempted && namesOutcome.missed.length > 0) {
        warn(
          'Boards updated, but the student names on them could not be shared with every sub. Reconnect Google Drive and try again.',
          'warning'
        );
      }

      if (failedPairs.length > 0) {
        const missedEmails = Array.from(
          new Set(failedPairs.map((g) => g.email))
        );
        warn(
          `Boards updated, but roster access could not be granted to: ${missedEmails.join(
            ', '
          )}. Reconnect Google Drive and try again.`,
          'error'
        );
      }
      warn.flush();
    },
    [user, sharedCollectionApi, driveService, addToast]
  );

  const extendSubstituteCollectionShare = useCallback(
    async (shareId: string, expiresAt: number): Promise<void> => {
      await sharedCollectionApi.extendSubstituteShare(shareId, expiresAt);
    },
    [sharedCollectionApi]
  );

  /**
   * Host action: end a share now. The expiry stamp is what cuts the sub off;
   * the sweep that follows revokes the Drive grants no other active share still
   * references and deletes the docs. A failed revoke leaves the docs for the
   * next sweep, so the share is gone for the sub either way.
   */
  const endSubstituteCollectionShare = useCallback(
    async (shareId: string): Promise<void> => {
      if (!user) throw new Error('Not authenticated');
      await sharedCollectionApi.expireSubstituteShare(shareId);
      if (!driveService) return;
      try {
        await reconcileExpiredSubShares(user.uid, driveService);
      } catch (err) {
        logError('DashboardContext.endSubstituteCollectionShare', err, {
          shareId,
        });
        addToast(
          'Share ended. Some roster access could not be withdrawn yet — reconnect Google Drive and it will be retried.',
          'warning'
        );
      }
    },
    [user, sharedCollectionApi, driveService, addToast]
  );

  const listSubstituteCollectionShares = useCallback(async (): Promise<
    SharedCollection[]
  > => {
    if (!user) return [];
    return sharedCollectionApi.listHostSubShares(user.uid);
  }, [user, sharedCollectionApi]);

  const deleteImportedCollections = useCallback(
    async (ids: string[]): Promise<void> => {
      if (isAuthBypass) {
        await Promise.all(
          ids.map((id) => collectionsApi.deleteCollection(id, 'delete-all'))
        );
        return;
      }
      if (!user) return;
      const batch = writeBatch(db);
      for (const id of ids) {
        batch.delete(doc(db, 'users', user.uid, 'collections', id));
      }
      await batch.commit();
    },
    [user, collectionsApi]
  );

  const importSharedCollection = useCallback(
    async (
      shareId: string
    ): Promise<{
      collectionId: string;
      firstBoardId: string | null;
    } | null> => {
      if (!user) {
        addToast('Must be signed in to import', 'error');
        return null;
      }
      const result = await sharedCollectionApi.loadSharedCollection(shareId);
      if (!result.ok) {
        const message =
          result.reason === 'not-found'
            ? 'Shared folder not found.'
            : result.reason === 'expired'
              ? 'This shared folder has expired.'
              : result.reason === 'unauthorized'
                ? "You don't have permission to view this folder. Reconnect your Google account or ask the host to re-share."
                : 'Could not load the shared folder. Check your connection and try again.';
        addToast(message, 'error');
        return null;
      }
      const meta = result.meta;
      if (meta.intendedMode === 'substitute') {
        addToast(
          'This link is for substitutes. Open it in the Substitute Portal.',
          'error'
        );
        return null;
      }
      const boards = await sharedCollectionApi.loadSharedCollectionBoards(
        shareId,
        meta.boardIds
      );
      if (boards.length === 0) {
        addToast('Shared folder is empty', 'error');
        return null;
      }
      // Warn if the share was partially available (some board docs missing).
      if (boards.length < meta.boardIds.length) {
        const missing = meta.boardIds.length - boards.length;
        addToast(
          `${missing.toString()} board(s) couldn't be loaded — importing the rest`,
          'error'
        );
        // Continue with the partial set; warning is surfaced above.
      }

      try {
        // Phase 1: create the recipient's Collection.
        const newCollectionId = await collectionsApi.createCollection(
          meta.collection.name,
          null // root — recipient can move it later
        );

        // Rebuild sub-collections (D1); boards of one that fails land in the root.
        const tree = planCopyImportTree(meta);
        const collectionFor = new Map<string, string>();
        const childIdsByParent = new Map<string, string[]>();
        for (const child of tree.children) {
          const parent =
            (child.parentId ? collectionFor.get(child.parentId) : undefined) ??
            newCollectionId;
          try {
            const id = await collectionsApi.createCollection(
              child.name,
              parent,
              child.color ? { color: child.color } : undefined
            );
            collectionFor.set(child.id, id);
            childIdsByParent.set(parent, [
              ...(childIdsByParent.get(parent) ?? []),
              id,
            ]);
          } catch (err) {
            logError('DashboardContext.importSharedCollection.child', err, {
              shareId,
            });
          }
        }
        await Promise.all(
          [...childIdsByParent].map(([parent, ids]) =>
            collectionsApi.reorderSiblings(parent, ids).catch((err) =>
              logError('DashboardContext.importSharedCollection.order', err, {
                shareId,
              })
            )
          )
        );

        // Capture maxOrder ONCE before the parallel fan-out so each board
        // gets a deterministic, non-colliding order value.
        const baseOrder = dashboards.reduce(
          (max, d) => Math.max(max, d.order ?? 0),
          0
        );

        // Phase 2: clone each Board into the new Collection. Use silent:true
        // so N boards don't fire N toasts and N activeId thrashes. With
        // silent:true, createNewDashboard throws on failure so
        // Promise.allSettled captures rejections (not undefined returns).
        const importResults = await Promise.allSettled(
          boards.map((b, idx) =>
            createNewDashboard(
              `${b.name} (Imported)`,
              // Deep-clone the board so nested widget state isn't shared by
              // reference across imports.
              {
                ...sanitizeBoardSnapshot(structuredClone(b)),
                id: crypto.randomUUID(),
                order: baseOrder + idx + 1,
              },
              {
                collectionId:
                  collectionFor.get(tree.sectionOf.get(b.id) ?? '') ??
                  newCollectionId,
                silent: true,
              }
            )
          )
        );

        // With silent:true, createNewDashboard throws on failure (rejected)
        // and returns the new id on success (fulfilled with a string).
        // Guard against undefined returns defensively in case a future caller
        // removes silent:true without updating this detection.
        const succeeded = importResults.filter(
          (r) => r.status === 'fulfilled' && r.value !== undefined
        ).length;
        const failed = boards.length - succeeded;

        if (failed > 0) {
          addToast(
            `Imported ${succeeded.toString()} board(s) — ${failed.toString()} failed`,
            'error'
          );
        } else {
          addToast(`Imported Collection with ${succeeded.toString()} board(s)`);
        }

        // NOTE: This cleanup runs AFTER createCollection's Firestore write
        // resolves, which means the recipient's useCollections onSnapshot
        // listener may have already received and displayed the new Collection
        // (typically ~50-200ms before this delete arrives). On total-failure
        // imports the user will see the Collection flash briefly in their
        // sidebar tree before disappearing. Acceptable for an exceptional
        // path; a transactional fix (single batch with all writes + create-or-
        // delete based on success count) would require Firestore Cloud
        // Functions or a rewrite to use a single batched transaction.
        if (succeeded === 0) {
          // All boards failed — delete the empty Collection rather than
          // leaving a labeled-but-empty shell in the recipient's tree.
          try {
            // By id: deleteCollection reads collections state that predates this import.
            await deleteImportedCollections([
              ...collectionFor.values(),
              newCollectionId,
            ]);
          } catch (cleanupErr) {
            logError(
              'DashboardContext.importSharedCollection.cleanup',
              cleanupErr,
              { newCollectionId }
            );
          }
          return null;
        }

        // Return the first successfully imported board's id directly so
        // the caller can navigate without waiting for the Firestore snapshot
        // to update the local dashboards state (which is async).
        const firstFulfilled = importResults.find(
          (r): r is PromiseFulfilledResult<string | undefined> =>
            r.status === 'fulfilled' && r.value !== undefined
        );
        const firstBoardId = firstFulfilled?.value ?? null;

        return { collectionId: newCollectionId, firstBoardId };
      } catch (err) {
        logError('DashboardContext.importSharedCollection', err, {
          shareId,
          boardCount: boards.length,
        });
        addToast('Failed to import shared folder', 'error');
        return null;
      }
    },
    [
      user,
      dashboards,
      addToast,
      sharedCollectionApi,
      collectionsApi,
      createNewDashboard,
      deleteImportedCollections,
    ]
  );

  const saveCurrentDashboard = useCallback(async () => {
    if (!user) {
      addToast('Must be signed in to save', 'error');
      return;
    }

    const active = dashboards.find((d) => d.id === activeId);
    if (active) {
      try {
        await saveDashboard(active, buildSaveBaseline(active.id));
        addToast('All changes saved to cloud', 'success');
      } catch (err) {
        console.error('Save failed:', err);
        addToast('Save failed', 'error');
      }
    }
  }, [user, dashboards, activeId, saveDashboard, buildSaveBaseline, addToast]);

  const deleteDashboardRaw = useCallback(
    async (id: string): Promise<boolean> => {
      if (!user) {
        addToast('Must be signed in to delete', 'error');
        return false;
      }

      try {
        await handleDeleteDashboard(id);
        if (activeId === id) {
          const filtered = dashboards.filter((d) => d.id !== id);
          updateActiveId(filtered.length > 0 ? filtered[0].id : null);
        }
        addToast('Dashboard removed');
        return true;
      } catch (err) {
        console.error('Delete failed:', err);
        addToast('Delete failed', 'error');
        return false;
      }
    },
    [
      user,
      activeId,
      dashboards,
      handleDeleteDashboard,
      addToast,
      updateActiveId,
    ]
  );

  const duplicateDashboard = useCallback(
    async (id: string) => {
      if (!user) {
        addToast('Must be signed in to duplicate', 'error');
        return;
      }

      const dashboard = dashboards.find((d) => d.id === id);
      if (!dashboard) return;

      const maxOrder = dashboards.reduce(
        (max, db) => Math.max(max, db.order ?? 0),
        0
      );

      // Deep-clone so widget configs / arrays aren't shared by reference
      // between the original and the optimistic copy (Firestore snapshot
      // will later reconcile with the same id — same shape).
      //
      // Sanitize first to strip host-specific linkage fields:
      //   - `driveFileId` would cause `saveDashboard` → `exportDashboard`
      //     to PATCH the SOURCE's Drive file with the copy's contents.
      //   - `linkedShareId` / `linkedShareRole` / `linkedShareHostName` /
      //     `linkedShareEnded` would falsely enroll the copy in the
      //     source's live-share linkage.
      //   - `thumbnailUrl`, `sharedGroups`, `annotationOverlay`,
      //     `isDefault`, `isPinned`, `updatedAt`, `collectionId` are
      //     also stripped — see `sanitizeBoardSnapshot` for the why.
      //
      // We re-apply `collectionId` so the copy stays in the same
      // Collection as the source (the typical user expectation for
      // single-board duplicate). `updatedAt` is stamped to `Date.now()`
      // so the optimistic card shows a "just edited" date instead of
      // inheriting the source's last-edit timestamp while we wait for
      // Firestore to ack.
      const duplicated: Dashboard = {
        ...withOwnNextUpSessions(
          sanitizeBoardSnapshot(structuredClone(dashboard))
        ),
        id: crypto.randomUUID(),
        name: suggestDuplicateTitle(dashboard.name),
        collectionId: dashboard.collectionId,
        // sanitizeBoardSnapshot strips isDefault; restore it explicitly to
        // false so the copy is never persisted as the default board (an
        // absent field would also read falsy, but an explicit boolean keeps
        // Firestore data consistent for any sort/query logic).
        isDefault: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order: maxOrder + 1,
      };

      // Optimistic insert — the new card appears in the modal immediately.
      // Mirrors the pattern in `renameDashboard` below. The Firestore
      // snapshot listener will later arrive with the same id and reconcile
      // silently (no flicker, same shape).
      setDashboards((prev) => [...prev, duplicated]);

      try {
        await saveDashboard(duplicated);
        addToast(`Board "${dashboard.name}" duplicated`);
      } catch (err) {
        logError('DashboardContext.duplicateDashboard', err, { id });
        // Revert the optimistic insert so the user doesn't see a ghost row.
        setDashboards((prev) => prev.filter((d) => d.id !== duplicated.id));
        addToast('Duplicate failed', 'error');
      }
    },
    [user, dashboards, saveDashboard, addToast]
  );

  // Flat clone: copies the Collection's metadata (name, parent, color) and
  // each direct child Board into the new Collection. Sub-Collections are
  // intentionally NOT recursed — keeps the operation bounded and predictable.
  const duplicateCollection = useCallback(
    async (id: string) => {
      if (!user) {
        addToast('Must be signed in to duplicate', 'error');
        return;
      }

      const source = collections.find((c) => c.id === id);
      if (!source) return;

      let newCollectionId: string;
      try {
        newCollectionId = await collectionsApi.createCollection(
          suggestDuplicateTitle(source.name),
          source.parentCollectionId ?? null,
          source.color ? { color: source.color } : undefined
        );
      } catch (err) {
        logError('DashboardContext.duplicateCollection', err, { id });
        addToast('Failed to duplicate folder', 'error');
        return;
      }

      const children = dashboards.filter((d) => d.collectionId === id);
      if (children.length === 0) {
        addToast(`Collection "${source.name}" duplicated`);
        return;
      }

      const maxOrder = dashboards.reduce(
        (m, db) => Math.max(m, db.order ?? 0),
        0
      );
      // Deep-clone each board so widget configs and arrays aren't shared by
      // reference between the original and the duplicate. Mirrors the pattern
      // in `importSharedCollection` and `duplicateWidget` (same file).
      //
      // `sanitizeBoardSnapshot` strips host-specific linkage (driveFileId,
      // linkedShare*, thumbnailUrl, sharedGroups, annotationOverlay,
      // isDefault, isPinned, updatedAt, collectionId) so the copy doesn't
      // PATCH the source's Drive file or inherit live-share state. We
      // then reassign `collectionId` to the new Collection and stamp
      // `updatedAt` so the optimistic card shows a "just edited" date.
      const clones: Dashboard[] = children.map((dash, i) => ({
        ...withOwnNextUpSessions(sanitizeBoardSnapshot(structuredClone(dash))),
        id: crypto.randomUUID(),
        // Explicit false (sanitizeBoardSnapshot strips isDefault) so no cloned
        // child is persisted as a default board — keeps Firestore consistent.
        isDefault: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order: maxOrder + 1 + i,
        collectionId: newCollectionId,
      }));

      // Optimistic insert — all child duplicates appear in the modal
      // immediately. The Firestore snapshot will reconcile silently with
      // the same ids. Per-child failures revert their row below.
      setDashboards((prev) => [...prev, ...clones]);

      const results = await Promise.allSettled(
        clones.map((clone) => saveDashboard(clone))
      );

      const failedIds = clones
        .filter((_, i) => results[i].status === 'rejected')
        .map((c) => c.id);
      if (failedIds.length > 0) {
        setDashboards((prev) => prev.filter((d) => !failedIds.includes(d.id)));
      }

      const failed = failedIds.length;
      if (failed === 0) {
        addToast(`Collection "${source.name}" duplicated`);
      } else if (failed === children.length) {
        addToast(
          `Collection "${source.name}" duplicated, but all ${failed} board(s) failed to copy`,
          'error'
        );
      } else {
        addToast(
          `Collection "${source.name}" duplicated, but ${failed} of ${children.length} board(s) failed to copy`,
          'error'
        );
      }
    },
    [user, dashboards, collections, collectionsApi, saveDashboard, addToast]
  );

  const renameDashboardRaw = useCallback(
    async (id: string, name: string): Promise<boolean> => {
      if (!user) {
        addToast('Must be signed in to rename', 'error');
        return false;
      }

      const dashboard = dashboards.find((d) => d.id === id);
      if (!dashboard) return false;

      const updated = { ...dashboard, name };

      // Update local state immediately
      setDashboards((prev) => prev.map((d) => (d.id === id ? updated : d)));

      if (activeId === id) {
        // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
        lastLocalUpdateAt.current = Date.now();
        // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
        lastUpdateWasSettingsOnly.current = false;
      }

      try {
        // Rename can target an inactive board, which has no save baseline —
        // write just the name rather than the whole (possibly stale) document.
        await updateDashboardFields(updated, { name });
        addToast('Dashboard renamed');
        return true;
      } catch (err) {
        console.error('Rename failed:', err);
        addToast('Rename failed', 'error');
        // Revert
        setDashboards((prev) => prev.map((d) => (d.id === id ? dashboard : d)));
        return false;
      }
    },
    [user, dashboards, activeId, updateDashboardFields, addToast]
  );

  // `ids` may be a subset (one Collection's boards); they re-sequence inside the slots they already hold.
  const reorderDashboards = useCallback(
    async (ids: string[]) => {
      if (!user) return;

      const byOrder = (a: Dashboard, b: Dashboard) =>
        (a.order ?? 0) - (b.order ?? 0);
      const baseline = [...dashboards].sort(byOrder);
      const nextIds = mergeSubsetOrder(
        baseline.map((d) => d.id),
        ids
      );
      const nextOrder = new Map(nextIds.map((id, index) => [id, index]));
      const changed = baseline.filter((d) => d.order !== nextOrder.get(d.id));
      if (changed.length === 0) return;
      const previousOrder = new Map(changed.map((d) => [d.id, d.order]));

      setDashboards((prev) =>
        prev
          .map((d) =>
            nextOrder.has(d.id) ? { ...d, order: nextOrder.get(d.id) } : d
          )
          .sort(byOrder)
      );
      if (isAuthBypass || isViewAsTab) return;

      // Order-only updates: a whole-document save would rewrite every widget on every reordered board.
      try {
        for (let i = 0; i < changed.length; i += 400) {
          const batch = writeBatch(db);
          const now = Date.now();
          for (const d of changed.slice(i, i + 400)) {
            batch.update(doc(db, 'users', user.uid, 'dashboards', d.id), {
              order: nextOrder.get(d.id),
              updatedAt: now,
            });
          }
          await batch.commit();
        }
      } catch (err) {
        logError('DashboardContext.reorderDashboards', err, {
          uid: user.uid,
          count: changed.length,
        });
        addToast('Failed to save the new board order', 'error');
        // Functional revert of `order` only, so updates that landed meanwhile survive.
        setDashboards((prev) =>
          prev
            .map((d) =>
              previousOrder.has(d.id)
                ? { ...d, order: previousOrder.get(d.id) }
                : d
            )
            .sort(byOrder)
        );
      }
    },
    [user, dashboards, addToast]
  );

  // `options.silent` suppresses the success + error toast surfaced by the
  // action itself. Rollback + logError + throw still happen. Bulk callers
  // (Promise.allSettled fan-out) pass `silent: true` and rely on their own
  // aggregate "Updated N — M failed" toast to avoid per-item notification
  // spam (notification blindness is itself a silent-failure mode).
  const setDefaultDashboard = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- existing deps kept to preserve callback identity
    async (boardId: string, options?: { silent?: boolean }): Promise<void> => {
      if (!user?.uid) throw new Error('Not authenticated');
      const target = dashboards.find((d) => d.id === boardId);
      if (!target) return;
      const targetCollectionId = target.collectionId ?? null;

      // Snapshot the previous default-flags so we can roll back if the
      // Firestore batch fails. Without this snapshot, a failed commit
      // leaves local state diverged from Firestore until the next snapshot.
      const prevDefaults = new Map(
        dashboards
          .filter((d) => (d.collectionId ?? null) === targetCollectionId)
          .map((d) => [d.id, d.isDefault] as const)
      );

      // Optimistic local state update: clear isDefault on siblings, set on target.
      setDashboards((prev) =>
        prev.map((d) => {
          const dColl = d.collectionId ?? null;
          if (dColl === targetCollectionId) {
            return { ...d, isDefault: d.id === boardId };
          }
          return d;
        })
      );

      if (isAuthBypass) {
        if (!options?.silent) addToast('Default board updated', 'success');
        return;
      }
      if (isViewAsTab) return;

      const batch = writeBatch(db);
      const now = Date.now();

      dashboards.forEach((d) => {
        const dColl = d.collectionId ?? null;
        if (dColl === targetCollectionId && d.isDefault && d.id !== boardId) {
          batch.update(doc(db, 'users', user.uid, 'dashboards', d.id), {
            isDefault: false,
            updatedAt: now,
          });
        }
      });
      batch.update(doc(db, 'users', user.uid, 'dashboards', boardId), {
        isDefault: true,
        updatedAt: now,
      });

      try {
        await batch.commit();
        if (!options?.silent) addToast('Default board updated', 'success');
      } catch (err) {
        logError('DashboardContext.setDefaultDashboard', err, {
          uid: user.uid,
          boardId,
        });
        // Roll back the optimistic state so the UI matches Firestore again.
        setDashboards((prev) =>
          prev.map((d) =>
            prevDefaults.has(d.id)
              ? { ...d, isDefault: prevDefaults.get(d.id) ?? false }
              : d
          )
        );
        if (!options?.silent) addToast('Failed to set default board', 'error');
        throw err;
      }
    },
    [user?.uid, dashboards, addToast]
  );

  const moveBoardToCollectionRaw = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- existing deps kept to preserve callback identity
    async (
      boardId: string,
      collectionId: string | null,
      options?: { silent?: boolean }
    ): Promise<void> => {
      if (!user?.uid) throw new Error('Not authenticated');
      const prev = dashboards.find((d) => d.id === boardId);
      if (!prev) return;
      const prevCollectionId = prev.collectionId ?? null;
      // No-op when the board is already in the target Collection. Avoids a
      // wasted Firestore write (school-district cost) and a lying "Moved"
      // toast when the user re-picks the same destination.
      if (prevCollectionId === collectionId) return;

      setDashboards((curr) =>
        curr.map((d) => (d.id === boardId ? { ...d, collectionId } : d))
      );
      if (isAuthBypass || isViewAsTab) return;

      try {
        await updateDoc(doc(db, 'users', user.uid, 'dashboards', boardId), {
          collectionId,
          updatedAt: Date.now(),
        });
      } catch (err) {
        logError('DashboardContext.moveBoardToCollection', err, {
          uid: user.uid,
          boardId,
          fromCollectionId: prevCollectionId,
          toCollectionId: collectionId,
        });
        // Roll back the optimistic state so the dragged board returns to its
        // original Collection on screen.
        setDashboards((curr) =>
          curr.map((d) =>
            d.id === boardId ? { ...d, collectionId: prevCollectionId } : d
          )
        );
        if (!options?.silent) addToast('Failed to move board', 'error');
        throw err;
      }
    },
    [user?.uid, dashboards, addToast]
  );

  // --- Synced / View-Only collections: membership sync (COLLECTION_SHARING slice 4) ---
  const linkedSyncDisplayName = user?.displayName ?? user?.email ?? undefined;
  const linkedSyncShareBoard = useCallback(
    (board: Dashboard, mode: LinkedCollectionMode, linkId: string) =>
      shareDashboardFirestore(
        scrubDashboardPII(withoutTransient(board)),
        mode,
        linkedSyncDisplayName,
        undefined,
        linkId,
        linkedBoardShareId(linkId, board.id)
      ),
    [shareDashboardFirestore, linkedSyncDisplayName]
  );
  const linkedSyncCreateBoard = useCallback(
    (data: Dashboard, collectionId: string) =>
      createNewDashboard(data.name, data, {
        collectionId,
        silent: true,
        keepId: true,
      }),
    [createNewDashboard]
  );
  const linkedSyncDeleteBoard = useCallback(
    async (boardId: string) => {
      if (activeIdRef.current === boardId) {
        const next = dashboardsRef.current.find((x) => x.id !== boardId);
        updateActiveId(next ? next.id : null);
      }
      await handleDeleteDashboard(boardId);
      setDashboards((prev) => prev.filter((x) => x.id !== boardId));
    },
    [handleDeleteDashboard, updateActiveId]
  );
  const linkedSyncUid = user?.uid;
  const linkedSyncSetBoardLink = useCallback(
    async (boardId: string, link: BoardLinkFields | null) => {
      const target = dashboardsRef.current.find((x) => x.id === boardId);
      if (!target) return;
      // A new link never keeps an earlier share's host.
      const fields = link
        ? { linkedShareHostUid: undefined, ...link }
        : {
            linkedShareId: undefined,
            linkedShareRole: undefined,
            linkedShareHostName: undefined,
            linkedShareHostUid: undefined,
            linkedShareEnded: undefined,
          };
      setDashboards((prev) =>
        prev.map((x) => (x.id === boardId ? { ...x, ...fields } : x))
      );
      const patch = Object.fromEntries(
        Object.entries(fields).map(([k, v]) => [k, v ?? deleteField()])
      );
      if (link || isAuthBypass || isViewAsTab || !linkedSyncUid) {
        // Linkage fields only: the board may have no save baseline.
        await updateDashboardFields({ ...target, ...fields }, patch);
        return;
      }
      // Clearing never re-creates a board another tab just deleted.
      try {
        await updateDoc(
          doc(db, 'users', linkedSyncUid, 'dashboards', boardId),
          {
            ...patch,
            updatedAt: Date.now(),
          }
        );
      } catch (err) {
        if ((err as { code?: unknown } | null)?.code !== 'not-found') throw err;
      }
    },
    [updateDashboardFields, linkedSyncUid]
  );
  const linkedSyncNotify = useCallback(
    (message: string) => addToast(message, 'info'),
    [addToast]
  );
  const linkedSyncRenameBoard = useCallback(
    async (boardId: string, name: string) => {
      const target = dashboardsRef.current.find((x) => x.id === boardId);
      if (!target || target.name === name) return;
      setDashboards((prev) =>
        prev.map((x) => (x.id === boardId ? { ...x, name } : x))
      );
      await updateDashboardFields({ ...target, name }, { name });
    },
    [updateDashboardFields]
  );
  const linkedSyncMoveBoard = useCallback(
    (boardId: string, collectionId: string) =>
      moveBoardToCollectionRaw(boardId, collectionId, { silent: true }),
    [moveBoardToCollectionRaw]
  );
  const {
    countRemovedForEveryone: countLinkedBoardRemovals,
    countCollectionMoveRemovals: countLinkedCollectionMoveRemovals,
    beforeBoardsLeave,
    pushCollectionMetadata,
    stopSharingCollection: stopSharingCollectionRaw,
    leaveSharedCollection: leaveSharedCollectionRaw,
    moveCollectionSynced,
    deleteCollectionSynced,
    holdBoardName,
    pushBoardName,
  } = useLinkedCollectionSync({
    enabled: !isViewAsTab && !loading,
    uid: user?.uid ?? null,
    displayName: linkedSyncDisplayName,
    collections,
    dashboards,
    collectionsApi,
    linkedCollectionApi,
    loadSharedBoard: loadSharedDashboardFirestore,
    joinSharedBoard,
    leaveSharedBoard,
    stopSharingBoard,
    shareBoard: linkedSyncShareBoard,
    createBoard: linkedSyncCreateBoard,
    deleteBoard: linkedSyncDeleteBoard,
    setBoardLink: linkedSyncSetBoardLink,
    moveBoard: linkedSyncMoveBoard,
    notify: linkedSyncNotify,
    renameBoard: linkedSyncRenameBoard,
  });

  const stopSharingCollection = useCallback(
    async (collectionId: string): Promise<void> => {
      try {
        await stopSharingCollectionRaw(collectionId);
      } catch (err) {
        logError('DashboardContext.stopSharingCollection', err, {
          collectionId,
        });
        addToast('Failed to stop sharing', 'error');
        return;
      }
      addToast(
        i18n.t('linkedCollection.stopped', { defaultValue: 'Stopped sharing' }),
        'success'
      );
    },
    [stopSharingCollectionRaw, addToast]
  );

  const leaveSharedCollection = useCallback(
    async (collectionId: string): Promise<void> => {
      try {
        await leaveSharedCollectionRaw(collectionId);
      } catch (err) {
        logError('DashboardContext.leaveSharedCollection', err, {
          collectionId,
        });
        addToast(
          i18n.t('linkedCollection.leaveFailed', {
            defaultValue: 'Failed to leave shared folder',
          }),
          'error'
        );
        return;
      }
      addToast(
        i18n.t('linkedCollection.left', {
          defaultValue: 'Left shared folder',
        }),
        'success'
      );
    },
    [leaveSharedCollectionRaw, addToast]
  );

  // A board's new name reaches the shared collection it sits in.
  const renameDashboard = useCallback(
    async (id: string, name: string) => {
      const release = holdBoardName(id, name);
      if (await renameDashboardRaw(id, name)) void pushBoardName(id, name);
      else release();
    },
    [renameDashboardRaw, holdBoardName, pushBoardName]
  );

  // A removal for everyone was confirmed in the UI (D4); the shared list follows the delete or move.
  const deleteDashboard = useCallback(
    async (id: string) => {
      let finish: (landed: boolean) => Promise<void>;
      try {
        finish = await beforeBoardsLeave([id], { kind: 'delete' });
      } catch (err) {
        logError('DashboardContext.deleteDashboard.linked', err, { id });
        addToast('Delete failed', 'error');
        return;
      }
      await finish(await deleteDashboardRaw(id));
    },
    [beforeBoardsLeave, deleteDashboardRaw, addToast]
  );

  const moveBoardToCollection = useCallback(
    async (
      boardId: string,
      collectionId: string | null,
      options?: { silent?: boolean }
    ): Promise<void> => {
      const prev = dashboardsRef.current.find((d) => d.id === boardId);
      if (!prev || (prev.collectionId ?? null) === collectionId) {
        return moveBoardToCollectionRaw(boardId, collectionId, options);
      }
      let finish: (landed: boolean) => Promise<void>;
      try {
        finish = await beforeBoardsLeave([boardId], {
          kind: 'move',
          collectionId,
        });
      } catch (err) {
        if (!options?.silent) addToast('Failed to move board', 'error');
        throw err;
      }
      let landed = false;
      try {
        await moveBoardToCollectionRaw(boardId, collectionId, options);
        landed = true;
      } finally {
        await finish(landed);
      }
    },
    [beforeBoardsLeave, moveBoardToCollectionRaw, addToast]
  );

  // Queued moves and deletes run later, so they read the tree as it is then.
  const collectionsApiRef = useRef(collectionsApi);
  useLayoutEffect(() => {
    collectionsApiRef.current = collectionsApi;
  });
  // Renames and recolors reach the shared collection when this teacher can edit it.
  const syncedCollectionsApi = useMemo(
    () => ({
      ...collectionsApi,
      renameCollection: async (collectionId: string, nextName: string) => {
        await collectionsApi.renameCollection(collectionId, nextName);
        void pushCollectionMetadata(collectionId, { name: nextName.trim() });
      },
      setCollectionMetadata: async (
        collectionId: string,
        patch: Partial<Pick<Collection, 'name' | 'color' | 'icon'>>
      ) => {
        await collectionsApi.setCollectionMetadata(collectionId, patch);
        void pushCollectionMetadata(collectionId, patch);
      },
      moveCollection: (
        collectionId: string,
        nextParentCollectionId: string | null
      ) =>
        moveCollectionSynced(collectionId, nextParentCollectionId, () =>
          collectionsApiRef.current.moveCollection(
            collectionId,
            nextParentCollectionId
          )
        ),
      deleteCollection: (collectionId: string, mode: DeleteCollectionMode) =>
        deleteCollectionSynced(collectionId, mode, () =>
          collectionsApiRef.current.deleteCollection(collectionId, mode)
        ),
    }),
    [
      collectionsApi,
      pushCollectionMetadata,
      moveCollectionSynced,
      deleteCollectionSynced,
    ]
  );

  const pinBoard = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- existing deps kept to preserve callback identity
    async (boardId: string, options?: { silent?: boolean }): Promise<void> => {
      if (!user?.uid) throw new Error('Not authenticated');
      const prev = dashboards.find((d) => d.id === boardId);
      const prevPinned = prev?.isPinned ?? false;
      if (prevPinned) return; // already pinned — skip the write

      setDashboards((curr) =>
        curr.map((d) => (d.id === boardId ? { ...d, isPinned: true } : d))
      );
      if (isAuthBypass || isViewAsTab) return;

      try {
        await updateDoc(doc(db, 'users', user.uid, 'dashboards', boardId), {
          isPinned: true,
          updatedAt: Date.now(),
        });
      } catch (err) {
        logError('DashboardContext.pinBoard', err, {
          uid: user.uid,
          boardId,
        });
        setDashboards((curr) =>
          curr.map((d) =>
            d.id === boardId ? { ...d, isPinned: prevPinned } : d
          )
        );
        if (!options?.silent) addToast('Failed to pin board', 'error');
        throw err;
      }
    },
    [user?.uid, dashboards, addToast]
  );

  const unpinBoard = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- existing deps kept to preserve callback identity
    async (boardId: string, options?: { silent?: boolean }): Promise<void> => {
      if (!user?.uid) throw new Error('Not authenticated');
      const prev = dashboards.find((d) => d.id === boardId);
      const prevPinned = prev?.isPinned ?? false;
      if (!prevPinned) return; // already unpinned — skip the write

      setDashboards((curr) =>
        curr.map((d) => (d.id === boardId ? { ...d, isPinned: false } : d))
      );
      if (isAuthBypass || isViewAsTab) return;

      try {
        await updateDoc(doc(db, 'users', user.uid, 'dashboards', boardId), {
          isPinned: false,
          updatedAt: Date.now(),
        });
      } catch (err) {
        logError('DashboardContext.unpinBoard', err, {
          uid: user.uid,
          boardId,
        });
        setDashboards((curr) =>
          curr.map((d) =>
            d.id === boardId ? { ...d, isPinned: prevPinned } : d
          )
        );
        if (!options?.silent) addToast('Failed to unpin board', 'error');
        throw err;
      }
    },
    [user?.uid, dashboards, addToast]
  );

  // Clear local state first: the write's only snapshot carries hasPendingWrites, which keeps the active board's local copy.
  const markClaudeBoardSeen = useCallback(
    async (boardId: string): Promise<void> => {
      setDashboards((curr) =>
        curr.map((d) => {
          if (d.id !== boardId || d.claudeUnseen === undefined) return d;
          const { claudeUnseen: _claudeUnseen, ...rest } = d;
          return rest;
        })
      );
      if (!user?.uid || isAuthBypass || isViewAsTab) return;
      await updateDoc(doc(db, 'users', user.uid, 'dashboards', boardId), {
        claudeUnseen: deleteField(),
      });
    },
    [user]
  );

  const resetDockToDefaults = useCallback(() => {
    // Re-use the shared helper so the access-filtering logic (enabled,
    // accessLevel, betaUsers) is always consistent with the init path.
    const defaultTools = getDefaultDockTools();

    const defaultDock = migrateToDockItems(defaultTools);
    setDockItems(defaultDock);
    setVisibleTools(defaultTools);
    localStorage.setItem('classroom_dock_items', JSON.stringify(defaultDock));
    localStorage.setItem(
      'classroom_visible_tools',
      JSON.stringify(defaultTools)
    );

    addToast('Dock reset to building defaults', 'success');
  }, [getDefaultDockTools, addToast]);

  const loadDashboard = useCallback(
    (id: string) => {
      updateActiveId(id);
      addToast('Board loaded');
      // Persist navigation memory (lastActiveCollectionId + per-Collection
      // last Board) only once the profile has been loaded. Writing earlier
      // races with AuthContext.loadProfile and can overwrite the freshly-read
      // values with a stale {merge: true} write before the read completes.
      if (!user?.uid || isAuthBypass || viewAsSuppressesBackgroundWrites())
        return;
      if (!profileLoaded) {
        // Tripwire: today App.tsx blocks render until profileLoaded === true
        // so this branch should be unreachable. If it ever fires, the
        // navigation-memory write is silently dropped and the user will land
        // on a stale Board on next session — log so we notice in telemetry
        // before users do.
        logError(
          'DashboardContext.loadDashboard.skippedPreProfile',
          new Error('loadDashboard called before profileLoaded'),
          { uid: user.uid, boardId: id }
        );
        return;
      }
      const target = dashboardsRef.current.find((d) => d.id === id);
      if (!target) return;
      const collectionKey = target.collectionId ?? ROOT_COLLECTION_KEY;

      // Dedup: skip the write entirely if neither value moved. A teacher
      // re-clicking the active board's sidebar entry (or rapidly cycling
      // through and landing back where they started) was previously
      // issuing a profile write per click. Across a district that adds up
      // to real Firestore cost for a strictly no-op write. The dedup
      // window is per-process, mirroring server state via the same ref.
      if (
        navigationWriteRef.current?.boardId === id &&
        navigationWriteRef.current.collectionKey === collectionKey
      ) {
        return;
      }
      navigationWriteRef.current = { boardId: id, collectionKey };

      // Debounce: collapse rapid board cycling (a teacher hopping through
      // 4-5 boards during a transition) into a single profile write. 500ms
      // is long enough to absorb interactive bursts, short enough that the
      // last-visited Board is captured before the user closes the tab.
      if (navigationDebounceRef.current !== null) {
        clearTimeout(navigationDebounceRef.current);
      }
      const uid = user.uid;
      const collectionId = target.collectionId ?? null;
      const writeNavigation = () => {
        navigationDebounceRef.current = null;
        navigationFlushRef.current = null;
        const profileRef = doc(db, 'users', uid, 'userProfile', 'profile');
        // Use the nested-object form rather than a dot-notated key
        // (`lastBoardIdByCollection.${collectionKey}: id`). `setDoc` with
        // `{ merge: true }` treats dot-notated keys as LITERAL field names
        // — it does NOT interpret them as field paths the way `updateDoc`
        // does. The nested-object form recursively merges maps under
        // merge:true, so existing per-Collection entries in
        // `lastBoardIdByCollection` are preserved and the new entry is
        // added/updated under the right key. AuthContext reads this as a
        // nested map; the dot-notated form silently wrote literal
        // `"lastBoardIdByCollection.foo"` fields at the doc root that
        // AuthContext never saw, so navigation memory never persisted.
        const updates: Record<string, unknown> = {
          lastActiveCollectionId: collectionId,
          lastBoardIdByCollection: { [collectionKey]: id },
        };
        void setDoc(profileRef, updates, { merge: true }).catch(
          (err: unknown) => {
            const last = navigationWriteRef.current;
            // A failed write must not dedup the next visit to the same board.
            if (last?.boardId === id && last.collectionKey === collectionKey)
              navigationWriteRef.current = null;
            logError('DashboardContext.loadDashboard.persistLastActive', err, {
              uid,
              boardId: id,
              collectionId,
            });
          }
        );
      };
      navigationFlushRef.current = writeNavigation;
      navigationDebounceRef.current = window.setTimeout(writeNavigation, 500);
    },
    [addToast, updateActiveId, user, profileLoaded]
  );

  const setActiveCollectionId = useCallback(
    (nextCollectionId: string | null) => {
      // Reuse pickInitialBoard but force its lastActiveCollectionId arg to
      // the new Collection — this picks the per-Collection remembered
      // Board (or the right fallback) without an extra Firestore read.
      const target = pickInitialBoard(
        dashboards,
        nextCollectionId,
        lastBoardIdByCollection,
        collections
      );
      if (!target) {
        // No Board to switch to. Surface a user-visible hint so a click on
        // an empty Collection isn't a confusing no-op — the previous
        // behaviour silently logged and returned, leaving the user wondering
        // why nothing happened. Active Board stays the same.
        const name = nextCollectionId
          ? (collections.find((c) => c.id === nextCollectionId)?.name ?? null)
          : null;
        addToast(
          name
            ? `“${name}” has no boards yet — add one to switch to it.`
            : 'This folder has no boards yet. Add one to switch to it.',
          'info'
        );
        logError(
          'DashboardContext.setActiveCollectionId.noBoardsInCollection',
          new Error('This folder has no board to open'),
          { collectionId: nextCollectionId }
        );
        return;
      }
      loadDashboard(target.id);
    },
    [dashboards, lastBoardIdByCollection, collections, loadDashboard, addToast]
  );

  const activeDashboard = dashboards.find((d) => d.id === activeId) ?? null;

  // Phase 2 PR 2.6 — relocate DrawingWidget `pages[].objects[]` to the
  // page-nested Firestore subcollection on first load. Idempotent: skips
  // any widget whose `subcollectionMigrated` flag is already set. We track
  // in-flight migrations in a ref so React StrictMode's double-invocation
  // does not fire two concurrent batch writes for the same widget. The
  // dashboard doc's `pages[]` is kept as a denormalized cache (id +
  // background only) so the page list survives without an extra read.
  //
  // The in-flight key is `uid::dashboardId::widgetId` so the ref's
  // semantics survive a sign-out / sign-in-as-different-user transition
  // (the context itself is torn down on sign-out today, but airtight keys
  // cost nothing).
  const subcollectionMigrationInFlightRef = useRef<Set<string>>(new Set());
  // Public mirror of the in-flight ref, surfaced through context so widgets
  // can render a "Migrating drawing…" overlay and gate input while their
  // migration is running. Refs don't trigger re-renders, so we maintain a
  // parallel `useState` Set as the reactive source for consumers. The ref
  // stays the source of truth for the kicker's synchronous dedup (refs are
  // observable during the same render that schedules the state update).
  const [drawingWidgetsMigrating, setDrawingWidgetsMigrating] = useState<
    ReadonlySet<string>
  >(() => new Set<string>());
  // Ref-mirror the active dashboard so the effect can read the latest
  // widgets without listing `activeDashboard` (a fresh object every render)
  // in its dep array. The migration only needs to run when uid or the
  // dashboard *identity* changes, not on every widget mutation.
  const activeDashboardForMigrationRef = useRef(activeDashboard);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  activeDashboardForMigrationRef.current = activeDashboard;
  const migrationUidRef = useRef<string | null>(null);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  migrationUidRef.current = user?.uid ?? null;
  useEffect(() => {
    const dashboard = activeDashboardForMigrationRef.current;
    const uid = migrationUidRef.current;
    if (!uid || !dashboard || isAuthBypass) return;
    if (viewAsSuppressesBackgroundWrites()) return;
    // Shared / synced boards: the migration must run under the host's uid
    // so writes land at the right Firestore path and the rules don't reject
    // them. A viewer/collaborator running under their own uid would either
    // hit a permission denial or write orphaned data under their own
    // namespace. Skip — the host's tab will run the migration when they
    // open the board.
    if (dashboard.linkedShareRole && dashboard.linkedShareRole !== 'owner') {
      return;
    }
    const dashboardId = dashboard.id;
    for (const widget of dashboard.widgets) {
      if (widget.type !== 'drawing') continue;
      const rawConfig = widget.config as DrawingConfig;
      // Run the synchronous DrawingConfig migration FIRST so pre-Phase-2
      // legacy widgets (which still carry `config.objects[]` and no
      // `pages[]`) are converted to the paged shape before we check whether
      // the subcollection migration applies. Without this, legacy widgets
      // would sit un-migrated indefinitely because `needsSubcollectionMigration`
      // requires `pages[]` to be present. The synchronous migrator is pure
      // and idempotent — calling it on already-paged configs is a no-op.
      // It also sanitizes per-page `background` against the allowlist, so
      // the subcollection-migration write sites can trust the values they
      // see in `pages[].background` (no need for re-sanitization there).
      const config = migrateDrawingConfig(rawConfig);
      if (!needsSubcollectionMigration(config)) continue;
      const key = `${uid}::${dashboardId}::${widget.id}`;
      if (subcollectionMigrationInFlightRef.current.has(key)) continue;
      subcollectionMigrationInFlightRef.current.add(key);
      // Mirror to reactive state so the widget can render its migration
      // overlay. Functional update to handle the close-coupled multi-
      // widget case (two widgets on the same dashboard migrating in
      // parallel both add themselves).
      const migratingWidgetId = widget.id;
      setDrawingWidgetsMigrating((prev) => {
        if (prev.has(migratingWidgetId)) return prev;
        const next = new Set(prev);
        next.add(migratingWidgetId);
        return next;
      });
      void (async () => {
        try {
          const { ran } = await migrateDrawingToSubcollection({
            db,
            uid,
            dashboardId,
            widgetId: widget.id,
            config,
          });
          if (ran) {
            // Re-read the latest widget config at writeback time so user
            // edits that landed in `pages[].objects` during the multi-second
            // migration window (the widget stays interactive on the legacy
            // path until `subcollectionMigrated: true` flips) are not
            // overwritten by the snapshot we captured before the batch
            // writes. We compute the emptied denormalized cache from the
            // LATEST pages, preserving any newly-added page ids/backgrounds.
            const latestDashboard = dashboardsRef.current.find(
              (d) => d.id === dashboardId
            );
            const latestWidget = latestDashboard?.widgets.find(
              (w) => w.id === widget.id
            );
            const latestConfig = latestWidget?.config as
              DrawingConfig | undefined;
            // If the widget was removed mid-migration, drop the writeback.
            if (!latestConfig) return;
            const latestPages = Array.isArray(latestConfig.pages)
              ? latestConfig.pages
              : config.pages;
            const denormalizedPages: DrawingPage[] = latestPages.map((p) => ({
              id: p.id,
              objects: [],
              background: p.background ?? 'blank',
            }));
            updateWidgetRef.current?.(widget.id, {
              config: {
                ...latestConfig,
                pages: denormalizedPages,
                subcollectionMigrated: true,
              },
            });
          }
        } catch (err) {
          logError('DashboardContext.drawingSubcollectionMigration', err, {
            dashboardId,
            widgetId: widget.id,
          });
        } finally {
          subcollectionMigrationInFlightRef.current.delete(key);
          setDrawingWidgetsMigrating((prev) => {
            if (!prev.has(migratingWidgetId)) return prev;
            const next = new Set(prev);
            next.delete(migratingWidgetId);
            return next;
          });
        }
      })();
    }
    // Including `widgets.length` in the deps catches the duplicate-widget /
    // newly-added-widget case: switching dashboards triggers off the id, but
    // a user duplicating a legacy drawing widget mid-session needs the
    // effect to re-fire so the dupe's migration runs too. The body still
    // reads via the ref, so this dep is cheap (no extra batch commits — the
    // `subcollectionMigrationInFlightRef` Set dedupes per widget id).
  }, [user?.uid, activeDashboard?.id, activeDashboard?.widgets?.length]);

  // Note: there is intentionally NO sign-out cleanup effect for
  // `subcollectionMigrationInFlightRef`. An earlier draft cleared the Set
  // on `user?.uid` change, but under React 19 StrictMode dev (which runs
  // setup → cleanup → setup on initial mount) that cleanup fired between
  // the two setup passes, emptied the Set, and the second migration-effect
  // pass re-kicked the migration — defeating the StrictMode dedup the ref
  // exists to provide. Since the Set's keys include `uid`, stale entries
  // from a previous session are inert (they don't match a new session's
  // keys) and harmless: leaving them in memory across sign-out costs a
  // handful of bytes per migrated widget per session.

  // True when the user is viewing a board they joined as a viewer in
  // View-Only mode. Read-only mutation guards check this via a ref so
  // memoized action callbacks don't have to invalidate on every change.
  const isActiveBoardReadOnly =
    activeDashboard?.linkedShareRole === 'viewer' &&
    !activeDashboard?.linkedShareEnded;
  const isActiveBoardReadOnlyRef = useRef(isActiveBoardReadOnly);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  isActiveBoardReadOnlyRef.current = isActiveBoardReadOnly;

  /**
   * Bridges the pure {@link getAdminBuildingConfigPure} helper into the
   * context's reactive dependencies (`featurePermissions`,
   * `selectedBuildings`) so consumers can call it without threading those
   * values themselves. The validation/switch logic lives in
   * `utils/adminBuildingConfig.ts` for independent testing.
   */
  const getAdminBuildingConfig = useCallback(
    (type: WidgetType): Record<string, unknown> =>
      getAdminBuildingConfigPure(type, featurePermissions, selectedBuildings),
    [featurePermissions, selectedBuildings]
  );

  // The building layer for a new widget, with the teacher's timer length and, for a plain add, their saved settings over it.
  const timerStartSeconds = timeToolStartSeconds ?? 0;
  const getNewWidgetBaseConfig = useCallback(
    (
      type: WidgetType,
      withMyDefault = false
    ): Record<string, unknown> | undefined => {
      const building = getAdminBuildingConfig(type);
      const saved = withMyDefault
        ? cleanSavedSettingsDefault(
            type,
            readSavedSettingsDefault(savedWidgetPresets, type)
          )
        : undefined;
      const ndptRedesign =
        withMyDefault &&
        type === 'need-do-put-then' &&
        !!canAccessFeature?.('need-do-put-then-redesign');
      // Under the redesign, starting items replace any items an older saved default carried.
      const mine = ndptRedesign && saved ? withoutNdptItems(saved) : saved;
      const starter = ndptRedesign
        ? {
            visibleSections: ['need', 'do'],
            ...readStarterItems(savedWidgetPresets),
          }
        : undefined;
      // A new Seating Chart starts with the teacher's newest saved room.
      const room =
        withMyDefault &&
        type === 'seating-chart' &&
        !!canAccessFeature?.('seating-chart-v2')
          ? readNewestSavedRoom(savedWidgetPresets)
          : undefined;
      const layer =
        mine || starter || room
          ? { ...building, ...starter, ...mine, ...room }
          : building;
      return type === 'time-tool'
        ? fitTimeToolClock(withTimerStartSeconds(layer, timerStartSeconds))
        : layer;
    },
    [
      getAdminBuildingConfig,
      timerStartSeconds,
      savedWidgetPresets,
      canAccessFeature,
    ]
  );

  // Need columns match the board's Materials widget (Need Do Put Then redesign).
  const needMaterialsSyncOn = !!canAccessFeature?.('need-do-put-then-redesign');
  const materialsAdminConfig = featurePermissions.find(
    (p) => p.widgetType === 'materials'
  )?.config as Partial<MaterialsGlobalConfig> | undefined;
  const materialMapFor = useCallback(
    (source?: WidgetData) =>
      getMaterialMap(materialsAdminConfig, {
        teacherMaterials: customMaterials,
        snapshots: (source?.config as Partial<MaterialsConfig> | undefined)
          ?.customMaterialSnapshots,
      }),
    [materialsAdminConfig, customMaterials]
  );
  const needMaterialsSyncRef = useRef<NeedMaterialsSync>({
    on: false,
    mapFor: materialMapFor,
  });
  useLayoutEffect(() => {
    needMaterialsSyncRef.current = {
      on: needMaterialsSyncOn,
      mapFor: materialMapFor,
    };
  }, [needMaterialsSyncOn, materialMapFor]);

  // Board-level undo/redo of widget mutations, keyed by dashboard id.
  const widgetHistoryRef = useRef(new Map<string, WidgetHistoryStack>());
  const [widgetHistoryVersion, setWidgetHistoryVersion] = useState(0);
  // Boards whose newest undo entry takes its "after" from the next commit: the whole board, or only these widgets.
  const historyAfterPendingRef = useRef(
    new Map<string, Map<string, Set<string> | 'all'> | 'all'>()
  );
  const markHistoryAfter = useCallback(
    (boardId: string, writes: HistoryWrite[] | 'all') => {
      const pending = historyAfterPendingRef.current;
      const prev = pending.get(boardId);
      if (writes === 'all' || prev === 'all') {
        pending.set(boardId, 'all');
        return;
      }
      const next = prev ?? new Map<string, Set<string> | 'all'>();
      for (const { id, configKeys } of writes) {
        const had = next.get(id);
        if (configKeys === 'all' || had === 'all') next.set(id, 'all');
        else next.set(id, new Set([...(had ?? []), ...configKeys]));
      }
      pending.set(boardId, next);
    },
    []
  );
  // The entry recordWidgetSnapshot opened; joined writes extend only that one.
  const gestureEntryRef = useRef<WidgetHistoryEntry | null>(null);

  useLayoutEffect(() => {
    const pending = historyAfterPendingRef.current;
    if (pending.size === 0) return;
    for (const [id, ids] of pending) {
      const stack = widgetHistoryRef.current.get(id);
      const board = dashboards.find((d) => d.id === id);
      if (stack && board)
        setWidgetHistoryAfter(
          stack,
          board.widgets.filter(isSavedWidget),
          ids === 'all' ? undefined : ids
        );
    }
    pending.clear();
  });

  // A gesture's follow-up writes (group drag) extend the entry its snapshot opened.
  const joinHistory = useCallback(
    (writes: HistoryWrite[]) => {
      const id = activeIdRef.current;
      const top = id ? widgetHistoryRef.current.get(id)?.undo.at(-1) : null;
      if (id && top && top === gestureEntryRef.current)
        markHistoryAfter(id, writes);
    },
    [markHistoryAfter]
  );

  const recordHistory = useCallback(
    (coalesceKey: string | null = null, writes?: HistoryWrite[]) => {
      const id = activeIdRef.current;
      if (!id) return;
      // Every mutating action already returns before reaching here on a
      // read-only board; the guard keeps that true for future callers.
      if (isActiveBoardReadOnlyRef.current) return;
      const active = dashboardsRef.current.find((d) => d.id === id);
      if (!active) return;
      let stack = widgetHistoryRef.current.get(id);
      if (!stack) {
        stack = createWidgetHistoryStack();
        widgetHistoryRef.current.set(id, stack);
      }
      const created = recordWidgetHistory(
        stack,
        active.widgets.filter(isSavedWidget),
        coalesceKey
      );
      // A write folded into an older entry refreshes only its own widgets, so system writes in between stay out.
      markHistoryAfter(id, !created && writes ? writes : 'all');
      setWidgetHistoryVersion((v) => v + 1);
    },
    [markHistoryAfter]
  );

  // Only the entry's own widgets and fields move, so system writes (running timers) and tour widgets stay.
  const applyHistoryEntry = useCallback(
    (
      entry: WidgetHistoryEntry,
      apply: (e: WidgetHistoryEntry, current: WidgetData[]) => WidgetData[]
    ) => {
      const id = activeIdRef.current;
      if (!id) return;
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      const current = dashboardsRef.current.find((d) => d.id === id);
      if (current) {
        const kept = new Set(apply(entry, current.widgets).map((w) => w.id));
        for (const w of current.widgets) {
          if (kept.has(w.id)) continue;
          window.dispatchEvent(
            new CustomEvent('spart-widget-removed', {
              detail: { id: w.id, boardId: id },
            })
          );
        }
      }
      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== id) return d;
          const widgets = apply(entry, d.widgets);
          return widgets === d.widgets ? d : { ...d, widgets };
        })
      );
      setWidgetHistoryVersion((v) => v + 1);
    },
    []
  );

  // `boardId` pins the action to the board it was offered on. Undo toasts are
  // global and outlive a board switch, so an unpinned undo would silently
  // rewrite whichever board happens to be active when the toast is clicked.
  const isHistoryTargetActive = useCallback(
    (boardId: string | undefined, id: string | null) => {
      if (!boardId || boardId === id) return true;
      addToast(i18n.t('toasts.switchBoardToUndo'), 'info');
      return false;
    },
    [addToast]
  );

  const undoWidgets = useCallback(
    (boardId?: string) => {
      const id = activeIdRef.current;
      if (!id || isActiveBoardReadOnlyRef.current) return;
      if (!isHistoryTargetActive(boardId, id)) return;
      const stack = widgetHistoryRef.current.get(id);
      const active = dashboardsRef.current.find((d) => d.id === id);
      const entry = stack && active && undoWidgetHistory(stack, active.widgets);
      if (entry) applyHistoryEntry(entry, revertWidgetHistoryEntry);
    },
    [applyHistoryEntry, isHistoryTargetActive]
  );

  // Public entry point for a gesture that mutates through several calls and
  // wants them to collapse into one undo step.
  const recordWidgetSnapshot = useCallback(() => {
    recordHistory();
    const id = activeIdRef.current;
    gestureEntryRef.current = id
      ? (widgetHistoryRef.current.get(id)?.undo.at(-1) ?? null)
      : null;
  }, [recordHistory]);

  const redoWidgets = useCallback(
    (boardId?: string) => {
      const id = activeIdRef.current;
      if (!id || isActiveBoardReadOnlyRef.current) return;
      if (!isHistoryTargetActive(boardId, id)) return;
      const stack = widgetHistoryRef.current.get(id);
      const active = dashboardsRef.current.find((d) => d.id === id);
      const entry = stack && active && redoWidgetHistory(stack, active.widgets);
      if (entry) applyHistoryEntry(entry, replayWidgetHistoryEntry);
    },
    [applyHistoryEntry, isHistoryTargetActive]
  );

  // widgetHistoryVersion only exists to re-derive these after a ref mutation.
  const activeHistory = activeId
    ? // eslint-disable-next-line react-hooks/refs -- ref read during render is intentional here
      widgetHistoryRef.current.get(activeId)
    : undefined;
  const canUndo =
    widgetHistoryVersion >= 0 && (activeHistory?.undo.length ?? 0) > 0;
  const canRedo =
    widgetHistoryVersion >= 0 && (activeHistory?.redo.length ?? 0) > 0;

  // While a cleared-stage tour runs, widgets the app adds are tour-scoped and unsaved.
  const tourSpawnsTransient = useRef(false);
  const setTourTransientSpawns = useCallback((on: boolean) => {
    tourSpawnsTransient.current = on;
  }, []);

  // A library item this teacher puts on a live shared board is theirs to publish to its members.
  const pickUserUid = user?.uid;
  const noteBoardItemPick = useCallback(
    (
      widgetId: string,
      type: WidgetType | undefined,
      patch: Record<string, unknown> | undefined,
      explicit = false
    ) => {
      const board = dashboardsRef.current.find(
        (d) => d.id === activeIdRef.current
      );
      const shareId = board?.linkedShareEnded ? null : board?.linkedShareId;
      if (!pickUserUid || !board || !shareId) return;
      const widget = board.widgets.find((w) => w.id === widgetId);
      const widgetType = type ?? widget?.type;
      if (!widgetType) return;
      // An explicit pick counts even when the widget already names the item, for example after a co-editor set it.
      const pick = explicit
        ? boardItemPickOf(widgetType, patch)
        : boardItemPickFromPatch(
            widgetType,
            widget?.config as Record<string, unknown> | undefined,
            patch
          );
      if (pick) void recordBoardItemPicks(pickUserUid, shareId, [pick]);
    },
    [pickUserUid]
  );

  // Puts a new widget on the active board and returns its id; callers guard and record history.
  const insertWidget = useCallback(
    (
      type: WidgetType,
      overrides: AddWidgetOverrides | undefined,
      opts: { transient?: boolean; exact?: boolean } = {}
    ): string => {
      // A caller's own config (AI, saved widget) and tour widgets keep stock content; the teacher's default only fills a plain add.
      const adminConfig = getNewWidgetBaseConfig(
        type,
        !addCarriesContent(overrides?.config) && !opts.transient
      );
      const newWidgetId = overrides?.id ?? crypto.randomUUID();
      locallyAddedWidgetIds.current.add(newWidgetId);
      noteBoardItemPick(newWidgetId, type, overrides?.config);

      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== activeId) return d;
          const maxZ = d.widgets.reduce((max, w) => Math.max(max, w.z), 0);
          const defaults = WIDGET_DEFAULTS[type] ?? {};

          // Anchor pixel defaults against the reference viewport so a widget
          // added on a 1366×768 laptop and one added on a 1920×1080 projector
          // get identical proportional bounds.
          const anchorX = 50;
          const anchorY = 80;
          const pixelW = defaults.w ?? 200;
          const pixelH = defaults.h ?? 200;
          const anchorProp = pixelToProp(
            { x: anchorX, y: anchorY, w: pixelW, h: pixelH },
            REFERENCE_VIEWPORT.w,
            REFERENCE_VIEWPORT.h
          );
          const stretch = WIDGET_STRETCH_BEHAVIOR[type] ?? 'preserve-aspect';
          const { vpW, vpH } = getCurrentViewport();
          const initialPixels = computeWidgetPixelRect(
            anchorProp,
            vpW,
            vpH,
            stretch
          );
          const baseWidget: WidgetData = {
            id: newWidgetId,
            type,
            x: initialPixels.x,
            y: initialPixels.y,
            w: initialPixels.w,
            h: initialPixels.h,
            xProp: anchorProp.xProp,
            yProp: anchorProp.yProp,
            wProp: anchorProp.wProp,
            hProp: anchorProp.hProp,
            aspectRatio: pixelW / pixelH,
            flipped: false,
            z: maxZ + 1,
            version: 1,
            ...defaults,
            ...overrides,
            config: mergeWidgetConfig(
              defaults.config,
              adminConfig,
              savedWidgetConfigs?.[type],
              type === 'materials'
                ? {
                    ...seedMaterialsConfig(materialsPreferences),
                    ...overrides?.config,
                  }
                : overrides?.config
            ),
          };
          // Overrides (e.g. starter packs) may have supplied legacy pixel
          // x/y/w/h without proportional fields — re-derive proportions and
          // aspect ratio from whatever pixel rect the widget ended up with,
          // anchored against the reference viewport so the same starter
          // pack produces the same proportions on every device.
          const overrodePixels =
            !!overrides &&
            ('x' in overrides ||
              'y' in overrides ||
              'w' in overrides ||
              'h' in overrides);
          const overrodeProps =
            !!overrides &&
            ('xProp' in overrides ||
              'yProp' in overrides ||
              'wProp' in overrides ||
              'hProp' in overrides);
          const sizedWidget =
            overrodePixels && !overrodeProps
              ? syncWidgetProportionsFromPixels(
                  baseWidget,
                  REFERENCE_VIEWPORT.w,
                  REFERENCE_VIEWPORT.h,
                  true
                )
              : baseWidget;
          const overrodePosition =
            !!overrides &&
            ('x' in overrides ||
              'y' in overrides ||
              'xProp' in overrides ||
              'yProp' in overrides);
          const camera = {
            zoom: zoomRef.current,
            pan: getPan() ?? { x: 0, y: 0 },
          };
          // A recorded tour layout opens exactly where it was recorded.
          const placed = opts.exact
            ? hydrateWidgetPixels(sizedWidget, vpW, vpH, stretch)
            : overrodePosition
              ? keepNewWidgetOnScreen(sizedWidget, d.widgets, stretch, camera)
              : placeNewWidget(sizedWidget, d.widgets, stretch, camera);
          const newWidget = seedNeedMaterials(
            opts.transient ? { ...placed, transient: true } : placed,
            d,
            !addCarriesContent(overrides?.config) && !opts.transient,
            needMaterialsSyncRef.current
          );
          return { ...d, widgets: [...d.widgets, newWidget] };
        })
      );
      return newWidgetId;
    },
    [
      activeId,
      getNewWidgetBaseConfig,
      materialsPreferences,
      noteBoardItemPick,
      savedWidgetConfigs,
    ]
  );

  const addWidget = useCallback(
    (type: WidgetType, overrides?: AddWidgetOverrides) => {
      if (!activeId) return;
      if (isActiveBoardReadOnlyRef.current) return;
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      const transient = tourSpawnsTransient.current;
      if (!transient) recordHistory();
      insertWidget(type, overrides, { transient });
    },
    [activeId, insertWidget, recordHistory]
  );

  const addTourWidget = useCallback(
    (
      type: WidgetType,
      layout?: Omit<TourWidgetLayout, 'slot' | 'type'>
    ): string | null => {
      if (!activeId || isActiveBoardReadOnlyRef.current) return null;
      const demo = tourDemoConfig(type);
      if (!layout) {
        return insertWidget(
          type,
          demo ? { config: demo as AddWidgetOverrides['config'] } : undefined,
          { transient: true }
        );
      }
      const { appearance, ...props } = layout;
      const config =
        demo || appearance ? { ...demo, ...appearance } : undefined;
      return insertWidget(
        type,
        {
          ...props,
          ...(config ? { config: config as AddWidgetOverrides['config'] } : {}),
        },
        { transient: true, exact: true }
      );
    },
    [activeId, insertWidget]
  );

  // Keep: the tour widgets become ordinary widgets and save with the board that owns them.
  const commitTourWidgets = useCallback(
    (ids: readonly string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const owns = (d: Dashboard) =>
        !(d.linkedShareRole === 'viewer' && !d.linkedShareEnded) &&
        d.widgets.some((w) => w.transient && idSet.has(w.id));
      const keep = (d: Dashboard): Dashboard => ({
        ...d,
        widgets: d.widgets.map((w) => {
          if (!w.transient || !idSet.has(w.id)) return w;
          const { transient: _transient, ...kept } = w;
          return kept;
        }),
      });
      const owners = dashboardsRef.current.filter(owns);
      if (owners.length === 0) return;
      const currentId = activeIdRef.current;
      if (owners.some((d) => d.id === currentId)) recordHistory();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      setDashboards((prev) => prev.map((d) => (owns(d) ? keep(d) : d)));
      // The active board rides autosave; other boards are written directly.
      const otherOwners = owners.filter((d) => d.id !== currentId);
      if (otherOwners.length > 0) {
        saveDashboards(otherOwners.map(keep), otherOwners).catch(
          (err: unknown) =>
            console.error('Failed to save kept tour widgets:', err)
        );
      }
    },
    [recordHistory, saveDashboards]
  );

  // Every board, so a board switch mid-tour cannot strand a tour widget.
  const discardTourWidgets = useCallback((ids: readonly string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    for (const id of ids) locallyAddedWidgetIds.current.delete(id);
    setDashboards((prev) =>
      prev.map((d) =>
        d.widgets.some((w) => w.transient && idSet.has(w.id))
          ? {
              ...d,
              widgets: d.widgets.filter(
                (w) => !(w.transient && idSet.has(w.id))
              ),
            }
          : d
      )
    );
  }, []);

  const addWidgets = useCallback(
    (
      widgetsToAdd: {
        type: WidgetType;
        config?: WidgetConfig;
        gridConfig?: GridPosition;
        placement?: WidgetPlacement;
      }[]
    ) => {
      if (!activeId) return;
      if (isActiveBoardReadOnlyRef.current) return;
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      const transient = tourSpawnsTransient.current;
      if (!transient) recordHistory();

      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== activeId) return d;
          let maxZ = d.widgets.reduce((max, w) => Math.max(max, w.z), 0);

          // --- GRID SYSTEM CONSTANTS ---
          // Base 16:9 canvas (1600x900), clamped to the current viewport so
          // smart-grid layouts remain visible on smaller screens.
          const { boardW: BOARD_W, boardH: BOARD_H } = (() => {
            const BASE_BOARD_W = 1600;
            const BASE_BOARD_H = 900;
            if (typeof window === 'undefined') {
              return { boardW: BASE_BOARD_W, boardH: BASE_BOARD_H };
            }
            // Use window dimensions if available, otherwise fall back to base
            // Clamping ensures that col 11 (at OFFSET_X + 11*COL_W) doesn't end up off-screen
            const viewportWidth = window.innerWidth || BASE_BOARD_W;
            const viewportHeight = window.innerHeight || BASE_BOARD_H;

            return {
              boardW: Math.min(BASE_BOARD_W, viewportWidth),
              boardH: Math.min(BASE_BOARD_H, viewportHeight),
            };
          })();

          // Margins to prevent widgets from hitting the exact edges of the screen
          const OFFSET_X = 60;
          const OFFSET_Y = 80;
          const GRID_GAP = 16; // 16px gap between widgets

          // Compute grid cell sizes from the usable area after subtracting margins.
          // Clamp to at least GRID_GAP + 1 to avoid zero/negative widget sizes.
          const usableBoardW = Math.max(BOARD_W - 2 * OFFSET_X, GRID_GAP + 1);
          const usableBoardH = Math.max(BOARD_H - 2 * OFFSET_Y, GRID_GAP + 1);
          const COL_W = usableBoardW / 12;
          const ROW_H = usableBoardH / 12;

          const added: WidgetData[] = [];
          const camera = {
            zoom: zoomRef.current,
            pan: getPan() ?? { x: 0, y: 0 },
          };
          const newWidgets = widgetsToAdd.map((item) => {
            const defaults = WIDGET_DEFAULTS[item.type] ?? {};
            const adminConfig = getNewWidgetBaseConfig(item.type);
            maxZ++;

            // Sanitize AI-provided config and grid positions
            const sanitizedInputConfig = sanitizeAIConfig(
              item.type,
              item.config
            );
            const validatedGrid = item.gridConfig
              ? validateGridConfig(item.gridConfig)
              : null;

            const baseConfig = mergeWidgetConfig(
              defaults.config,
              adminConfig,
              savedWidgetConfigs?.[item.type],
              sanitizedInputConfig
            );

            const newWidgetId = crypto.randomUUID();
            locallyAddedWidgetIds.current.add(newWidgetId);

            const stretch =
              WIDGET_STRETCH_BEHAVIOR[item.type] ?? 'preserve-aspect';

            const buildFromProp = (
              prop: ProportionalRect,
              aspectRatio: number
            ): WidgetData => {
              const { vpW: curW, vpH: curH } = getCurrentViewport();
              const hydrated = computeWidgetPixelRect(
                prop,
                curW,
                curH,
                stretch
              );
              return {
                id: newWidgetId,
                type: item.type,
                flipped: false,
                z: maxZ,
                version: 1,
                ...defaults,
                x: hydrated.x,
                y: hydrated.y,
                w: hydrated.w,
                h: hydrated.h,
                xProp: prop.xProp,
                yProp: prop.yProp,
                wProp: prop.wProp,
                hProp: prop.hProp,
                aspectRatio,
                config: baseConfig,
              };
            };

            const buildWidget = (pixels: {
              x: number;
              y: number;
              w: number;
              h: number;
            }): WidgetData =>
              buildFromProp(
                pixelToProp(pixels, BOARD_W, BOARD_H),
                pixels.w / Math.max(1, pixels.h)
              );

            // 0. TEMPLATE LAYOUT: a board-template zone from the shared layout engine
            const validatedPlacement = validatePlacement(item.placement);
            if (validatedPlacement) {
              const { aspectRatio, ...prop } = validatedPlacement;
              const { vpW, vpH } = getCurrentViewport();
              const { safeW, safeH } = getSafeViewport(vpW, vpH);
              const flat = buildFromProp(
                prop,
                aspectRatio ?? (prop.wProp * safeW) / (prop.hProp * safeH)
              );
              // A panned or zoomed view gets the zone laid over what the teacher sees.
              const atRest =
                camera.zoom === 1 && camera.pan.x === 0 && camera.pan.y === 0;
              // Zones scale about the view centre by one factor, so they still tile when zoomed out.
              const scale = Math.max(1, camera.zoom);
              const centre = viewportToWrapper(
                { x: vpW / 2, y: vpH / 2 },
                camera.zoom,
                camera.pan,
                vpW,
                vpH
              );
              const seen = {
                x: centre.x + (flat.x - vpW / 2) / scale,
                y: centre.y + (flat.y - vpH / 2) / scale,
                w: flat.w / scale,
                h: flat.h / scale,
              };
              const zoneWidget: WidgetData = atRest
                ? flat
                : { ...flat, ...seen, ...pixelToProp(seen, vpW, vpH) };
              added.push(zoneWidget);
              return zoneWidget;
            }

            // 1. SMART LAYOUT: If AI provided spatial data
            if (validatedGrid) {
              const { col, row, colSpan, rowSpan } = validatedGrid;
              const gridWidget = buildWidget({
                x: col * COL_W + OFFSET_X,
                y: row * ROW_H + OFFSET_Y,
                w: Math.max(1, colSpan * COL_W - GRID_GAP),
                h: Math.max(1, rowSpan * ROW_H - GRID_GAP),
              });
              added.push(gridWidget);
              return gridWidget;
            }

            // 2. FALLBACK LAYOUT: open space in view, counting widgets added earlier in this batch
            const placed = placeNewWidget(
              buildWidget({
                x: OFFSET_X,
                y: OFFSET_Y,
                w: defaults.w ?? 250,
                h: defaults.h ?? 250,
              }),
              [...d.widgets, ...added],
              stretch,
              camera
            );
            added.push(placed);
            return placed;
          });

          return {
            ...d,
            widgets: [
              ...d.widgets,
              ...(transient
                ? newWidgets.map((w) => ({ ...w, transient: true }))
                : newWidgets),
            ],
          };
        })
      );
    },
    [activeId, getNewWidgetBaseConfig, savedWidgetConfigs, recordHistory]
  );

  const removeWidget = useCallback(
    (id: string) => {
      if (!activeId) return;
      if (isActiveBoardReadOnlyRef.current) return;
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      recordHistory();
      window.dispatchEvent(
        new CustomEvent('spart-widget-removed', {
          detail: { id, boardId: activeId },
        })
      );
      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== activeId) return d;
          const target = d.widgets.find((w) => w.id === id);
          const gid = target?.groupId;
          // Closing the Materials widget leaves its list in the Need columns.
          const before =
            target?.type === 'materials' && needMaterialsSyncRef.current.on
              ? syncNeedFromMaterials(
                  d.widgets,
                  d.connections,
                  needMaterialsSyncRef.current.mapFor
                )
              : d.widgets;
          // Cascade-delete blooms-detail companions whose config points back at this widget.
          let widgets = before.filter(
            (w) =>
              w.id !== id &&
              !(
                w.type === 'blooms-detail' &&
                (w.config as { parentWidgetId?: unknown }).parentWidgetId === id
              )
          );
          // Auto-dissolve group if only 1 member left
          if (gid) {
            const remaining = widgets.filter((w) => w.groupId === gid);
            if (remaining.length <= 1) {
              widgets = widgets.map((w) =>
                w.groupId === gid ? { ...w, groupId: undefined } : w
              );
            }
          }
          return { ...d, widgets };
        })
      );
    },
    [activeId, recordHistory]
  );

  const duplicateWidget = useCallback(
    (id: string) => {
      if (!activeId) return;
      if (isActiveBoardReadOnlyRef.current) return;
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      recordHistory();
      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== activeId) return d;
          const target = d.widgets.find((w) => w.id === id);
          if (!target) return d;

          const maxZ = d.widgets.reduce((max, w) => Math.max(max, w.z), 0);
          const { vpW, vpH } = getCurrentViewport();
          const offsetTarget = {
            ...target,
            x: target.x + 20,
            y: target.y + 20,
          };
          const withProps = syncWidgetProportionsFromPixels(
            offsetTarget,
            vpW,
            vpH,
            false // duplication is a position change only
          );
          const duplicated: WidgetData = {
            ...withProps,
            id: crypto.randomUUID(),
            z: maxZ + 1,
            version: 1,
            groupId: undefined, // Duplicated widgets are independent
            config: duplicatedWidgetConfig(target),
          };
          return { ...d, widgets: [...d.widgets, duplicated] };
        })
      );
    },
    [activeId, recordHistory]
  );

  const removeWidgets = useCallback(
    (ids: string[]) => {
      if (!activeId) return;
      if (isActiveBoardReadOnlyRef.current) return;
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      recordHistory();
      const idSet = new Set(ids);
      ids.forEach((id) =>
        window.dispatchEvent(
          new CustomEvent('spart-widget-removed', {
            detail: { id, boardId: activeId },
          })
        )
      );
      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== activeId) return d;
          // Collect groupIds of removed widgets for auto-dissolve check
          const affectedGroupIds = new Set<string>();
          d.widgets.forEach((w) => {
            if (idSet.has(w.id) && w.groupId) affectedGroupIds.add(w.groupId);
          });
          // Closing a Materials widget leaves its list in the Need columns.
          const before =
            needMaterialsSyncRef.current.on &&
            d.widgets.some((w) => idSet.has(w.id) && w.type === 'materials')
              ? syncNeedFromMaterials(
                  d.widgets,
                  d.connections,
                  needMaterialsSyncRef.current.mapFor
                )
              : d.widgets;
          // Cascade-delete blooms-detail companions whose config points back at a removed widget.
          const widgets = before.filter(
            (w) =>
              !idSet.has(w.id) &&
              !(
                w.type === 'blooms-detail' &&
                idSet.has(
                  (w.config as { parentWidgetId?: string }).parentWidgetId ?? ''
                )
              )
          );

          if (affectedGroupIds.size === 0) return { ...d, widgets };

          // Count remaining members for each affected group
          const groupCounts = new Map<string, number>();
          widgets.forEach((w) => {
            if (w.groupId && affectedGroupIds.has(w.groupId)) {
              groupCounts.set(w.groupId, (groupCounts.get(w.groupId) ?? 0) + 1);
            }
          });

          // Identify groups with <= 1 remaining member
          const groupsToDissolve = new Set<string>();
          for (const gid of affectedGroupIds) {
            if ((groupCounts.get(gid) ?? 0) <= 1) {
              groupsToDissolve.add(gid);
            }
          }

          // Auto-dissolve identified groups
          const finalWidgets =
            groupsToDissolve.size > 0
              ? widgets.map((w) =>
                  w.groupId && groupsToDissolve.has(w.groupId)
                    ? { ...w, groupId: undefined }
                    : w
                )
              : widgets;

          return { ...d, widgets: finalWidgets };
        })
      );
    },
    [activeId, recordHistory]
  );
  const clearAllStickers = useCallback(() => {
    if (!activeDashboard) return;
    const stickerWidgetIds = activeDashboard.widgets
      .filter((w) => w.type === 'sticker')
      .map((w) => w.id);
    if (stickerWidgetIds.length > 0) {
      removeWidgets(stickerWidgetIds);
    }
  }, [activeDashboard, removeWidgets]);

  const clearAllWidgets = useCallback(() => {
    if (!activeId) return;
    if (isActiveBoardReadOnlyRef.current) return;
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastLocalUpdateAt.current = Date.now();
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastUpdateWasSettingsOnly.current = false;
    recordHistory();
    setDashboards((prev) =>
      prev.map((d) => (d.id === activeId ? { ...d, widgets: [] } : d))
    );
    addToast('All windows cleared', 'info', {
      label: 'Undo',
      onClick: () => undoWidgets(activeId),
    });
  }, [activeId, addToast, recordHistory, undoWidgets]);

  const updateWidget = useCallback(
    (
      id: string,
      updates: Partial<WidgetData>,
      opts?: {
        immediate?: boolean;
        skipHistory?: boolean;
        joinHistory?: boolean;
        pickItem?: boolean;
      }
    ) => {
      if (!activeIdRef.current) return;
      if (isActiveBoardReadOnlyRef.current) return;
      if (updates.minimized === true) releaseTourRestore(id);
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      if (opts?.immediate) pendingImmediateWrite.current = true;
      noteBoardItemPick(
        id,
        undefined,
        updates.config as Record<string, unknown> | undefined,
        opts?.pickItem
      );
      const writes: HistoryWrite[] = [
        { id, configKeys: Object.keys(updates.config ?? {}) },
      ];
      const syncNeed =
        !!updates.config &&
        needMaterialsSyncRef.current.on &&
        dashboardsRef.current
          .find((d) => d.id === activeIdRef.current)
          ?.widgets.some(
            (w) => w.id === id && w.type === 'materials' && !w.transient
          );
      if (syncNeed) {
        const board = dashboardsRef.current.find(
          (d) => d.id === activeIdRef.current
        );
        const source = board
          ? boardMaterialsSource(board.widgets, board.connections)
          : null;
        if (source && source.id !== id) {
          writes.push({ id: source.id, configKeys: 'all' });
        }
        for (const w of board?.widgets ?? []) {
          if (w.type === 'need-do-put-then') {
            writes.push({ id: w.id, configKeys: ['needItems'] });
          }
        }
      }
      if (opts?.joinHistory) joinHistory(writes);
      else if (!opts?.skipHistory) recordHistory(id, writes);

      // A pixel-size change implies the user resized — refresh aspectRatio.
      // A pure position change keeps the locked aspect ratio.
      const isResize = 'w' in updates || 'h' in updates;
      const isPositionOrSize =
        'x' in updates || 'y' in updates || 'w' in updates || 'h' in updates;

      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== activeIdRef.current) return d;

          let widgetType: WidgetType | undefined;

          const newWidgets = d.widgets.map((w) => {
            if (w.id === id) {
              widgetType = w.type;
              let newVersion = w.version;

              let newConfig = w.config;
              if (updates.config) {
                newConfig = { ...w.config, ...updates.config };
                // stableStringify: a nested value rebuilt in different key order (e.g. after a Firestore round-trip) must not read as a real change.
                if (stableStringify(w.config) !== stableStringify(newConfig)) {
                  newVersion = (w.version ?? 1) + 1;
                }
              }

              const merged: WidgetData = {
                ...w,
                ...updates,
                version: newVersion,
                config: newConfig,
              };

              // After a pixel position/size change, re-derive proportional
              // bounds from the new pixel state. This is what makes the
              // canonical proportional storage track local edits.
              if (isPositionOrSize) {
                const { vpW, vpH } = getCurrentViewport();
                return syncWidgetProportionsFromPixels(
                  merged,
                  vpW,
                  vpH,
                  isResize
                );
              }
              return merged;
            }
            return w;
          });

          // Widget id not on this board — keep the dashboard object identity
          // so memoized consumers don't re-render on a no-op.
          if (!widgetType) return d;

          return {
            ...d,
            widgets: syncNeed
              ? syncNeedFromMaterials(
                  newWidgets,
                  d.connections,
                  needMaterialsSyncRef.current.mapFor
                )
              : newWidgets,
          };
        })
      );
    },
    [joinHistory, noteBoardItemPick, recordHistory]
  );

  // Mirror the latest updateWidget closure into the forward-declared ref
  // so callbacks defined upstream (the drawing-subcollection migration
  // effect, etc.) can invoke it without circular `useCallback` dependencies.
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  updateWidgetRef.current = updateWidget;

  // Applies `transform` to every widget of `type` on every board. Returning null
  // from the transform leaves that widget untouched. The active board rides the
  // normal autosave; other changed boards are written in one batch.
  const updateWidgetConfigsAcrossBoards = useCallback(
    async (
      type: WidgetType,
      transform: (config: WidgetConfig) => WidgetConfig | null
    ) => {
      const changedById = new Map<string, Dashboard>();

      dashboardsRef.current.forEach((d) => {
        let changed = false;
        const widgets = d.widgets.map((w) => {
          if (w.type !== type) return w;
          const nextConfig = transform(w.config);
          if (!nextConfig) return w;
          changed = true;
          return { ...w, config: nextConfig, version: (w.version ?? 1) + 1 };
        });
        if (changed) changedById.set(d.id, { ...d, widgets });
      });

      if (changedById.size === 0) return;

      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      setDashboards((prev) => prev.map((d) => changedById.get(d.id) ?? d));

      const otherBoards = Array.from(changedById.values()).filter(
        (d) => d.id !== activeIdRef.current
      );
      if (otherBoards.length > 0) {
        // Snapshot only the boards actually being saved — the active board's
        // update isn't part of this save (it rides the normal autosave) and
        // must not be reverted if this save fails.
        const previousOtherById = new Map(
          otherBoards.map((d) => [
            d.id,
            dashboardsRef.current.find((prev) => prev.id === d.id),
          ])
        );
        try {
          await saveDashboards(
            otherBoards,
            otherBoards.flatMap((d) => previousOtherById.get(d.id) ?? [])
          );
        } catch (err) {
          console.error('Failed to save widget config across boards:', err);
          addToast(
            'Change saved locally, but syncing it to other boards failed.',
            'error'
          );
          // Revert only the boards this save didn't land on, via the functional form —
          // a stale full-array revert could clobber a concurrent update.
          const failed =
            err instanceof BoardSaveError ? new Set(err.failedIds) : null;
          setDashboards((prev) =>
            prev.map((d) =>
              failed && !failed.has(d.id)
                ? d
                : (previousOtherById.get(d.id) ?? d)
            )
          );
        }
      }
    },
    [saveDashboards, addToast]
  );

  // A Connection Run's own writes: no undo entry, and a board that isn't shown is saved straight away.
  const applyConnectionChanges = useCallback(
    (
      boardId: string,
      widgetPatches: Record<string, Record<string, unknown>>,
      connections?: WidgetConnection[]
    ) => {
      const board = dashboardsRef.current.find((d) => d.id === boardId);
      if (!board) return;
      const isActive = boardId === activeIdRef.current;
      if (isActive && isActiveBoardReadOnlyRef.current) return;
      const patchBoard = (d: Dashboard): Dashboard => ({
        ...d,
        widgets: d.widgets.map((w) => {
          const patch = widgetPatches[w.id];
          if (!patch || Object.keys(patch).length === 0) return w;
          return {
            ...w,
            config: { ...w.config, ...patch },
            version: (w.version ?? 1) + 1,
          };
        }),
        ...(connections && { connections }),
      });
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      setDashboards((prev) =>
        prev.map((d) => (d.id === boardId ? patchBoard(d) : d))
      );
      if (!isActive) {
        saveDashboards([patchBoard(board)], [board]).catch((err: unknown) =>
          logError('DashboardContext.applyConnectionChanges', err, { boardId })
        );
      }
    },
    [saveDashboards]
  );

  // --- Widget grouping ---

  const updateWidgets = useCallback(
    (
      updates: Array<{ id: string; changes: Partial<WidgetData> }>,
      opts?: { skipHistory?: boolean; joinHistory?: boolean }
    ) => {
      if (!activeIdRef.current) return;
      if (isActiveBoardReadOnlyRef.current) return;
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      const writes: HistoryWrite[] = updates.map((u) => ({
        id: u.id,
        configKeys: 'config' in u.changes ? 'all' : [],
      }));
      if (opts?.joinHistory) joinHistory(writes);
      else if (!opts?.skipHistory)
        recordHistory(
          writes
            .map((w) => w.id)
            .sort()
            .join(','),
          writes
        );
      const updateMap = new Map(updates.map((u) => [u.id, u.changes]));
      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== activeIdRef.current) return d;
          const { vpW, vpH } = getCurrentViewport();
          return {
            ...d,
            widgets: d.widgets.map((w) => {
              const changes = updateMap.get(w.id);
              if (!changes) return w;
              const merged = { ...w, ...changes };
              // Bump version so version-gated dirty checks (onSnapshot merge, autosave) see this config edit.
              if (
                'config' in changes &&
                stableStringify(w.config) !== stableStringify(changes.config)
              ) {
                merged.version = (w.version ?? 1) + 1;
              }
              const isResize = 'w' in changes || 'h' in changes;
              // Flip-only batches must not re-derive proportional bounds (plan §4.9).
              if (!isResize && !('x' in changes) && !('y' in changes))
                return merged;
              return syncWidgetProportionsFromPixels(
                merged,
                vpW,
                vpH,
                isResize
              );
            }),
          };
        })
      );
    },
    [joinHistory, recordHistory]
  );

  const groupWidgets = useCallback(
    (widgetIds: string[]) => {
      if (!activeIdRef.current || widgetIds.length < 2) return;
      if (isActiveBoardReadOnlyRef.current) return;

      // Find the active dashboard to check widget states
      const active = dashboardsRef.current.find(
        (d) => d.id === activeIdRef.current
      );
      if (!active) return;

      const widgetMap = new Map(active.widgets.map((w) => [w.id, w]));
      const eligible: string[] = [];
      let excluded = 0;
      for (const id of widgetIds) {
        const w = widgetMap.get(id);
        if (!w) continue;
        if (w.isPinned || w.isLocked || w.minimized) {
          excluded++;
        } else {
          eligible.push(id);
        }
      }

      if (excluded > 0) {
        addToast(
          `${excluded} widget${excluded > 1 ? 's' : ''} skipped (pinned, locked, or minimized)`,
          'info'
        );
      }

      if (eligible.length < 2) return;

      recordHistory();
      const gid = crypto.randomUUID();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      const idSet = new Set(eligible);
      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== activeIdRef.current) return d;
          return {
            ...d,
            widgets: d.widgets.map((w) =>
              idSet.has(w.id) ? { ...w, groupId: gid } : w
            ),
          };
        })
      );
    },
    [addToast, recordHistory]
  );

  const ungroupWidgets = useCallback(
    (groupId: string) => {
      if (!activeIdRef.current) return;
      if (isActiveBoardReadOnlyRef.current) return;
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      recordHistory();
      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== activeIdRef.current) return d;
          return {
            ...d,
            widgets: d.widgets.map((w) =>
              w.groupId === groupId ? { ...w, groupId: undefined } : w
            ),
          };
        })
      );
    },
    [recordHistory]
  );

  const bringToFront = useCallback((id: string) => {
    if (!activeIdRef.current) return;
    // Read-only guard, consistent with every other mutating action here.
    // Without it, clicking any widget on a read-only board (DraggableWindow
    // calls bringToFront on pointer-down) writes a z-index change through
    // setDashboards and marks lastLocalUpdateAt, triggering a Firestore sync.
    if (isActiveBoardReadOnlyRef.current) return;

    setDashboards((prev) => {
      const active = prev.find((d) => d.id === activeIdRef.current);
      if (!active) return prev;

      // Single pass: locate the target and the board-wide max z. Runs in the
      // pointer-down handler, so avoid the reduce/filter/sort/spread chain
      // and its transient array allocations.
      let maxZ = 0;
      let target: WidgetData | undefined;
      for (const w of active.widgets) {
        if (w.z > maxZ) maxZ = w.z;
        if (w.id === id) target = w;
      }
      if (!target) return prev;

      // If widget is in a group, bring the entire group to front
      if (target.groupId) {
        const groupId = target.groupId;
        const groupMembers: WidgetData[] = [];
        let groupMinZ = Number.POSITIVE_INFINITY;
        let nonGroupMaxZ = Number.NEGATIVE_INFINITY;
        for (const w of active.widgets) {
          if (w.groupId === groupId) {
            groupMembers.push(w);
            if (w.z < groupMinZ) groupMinZ = w.z;
          } else if (w.z > nonGroupMaxZ) {
            nonGroupMaxZ = w.z;
          }
        }
        if (groupMinZ > nonGroupMaxZ) return prev; // entire group is already on top
        // Preserve internal z-order within the group
        groupMembers.sort((a, b) => a.z - b.z);
        const newZById = new Map(
          groupMembers.map((gw, idx) => [gw.id, maxZ + 1 + idx])
        );
        lastLocalUpdateAt.current = Date.now();
        lastUpdateWasSettingsOnly.current = false;
        return prev.map((d) => {
          if (d.id !== activeIdRef.current) return d;
          return {
            ...d,
            widgets: d.widgets.map((w) => {
              const newZ = newZById.get(w.id);
              return newZ === undefined ? w : { ...w, z: newZ };
            }),
          };
        });
      }

      if (target.z < maxZ) {
        lastLocalUpdateAt.current = Date.now();
        lastUpdateWasSettingsOnly.current = false;
        return prev.map((d) => {
          if (d.id !== activeIdRef.current) return d;
          return {
            ...d,
            widgets: d.widgets.map((w) =>
              w.id === id ? { ...w, z: maxZ + 1 } : w
            ),
          };
        });
      }
      return prev;
    });
  }, []);

  const moveWidgetLayer = useCallback(
    (id: string, direction: 'up' | 'down') => {
      if (!activeIdRef.current) return;
      if (isActiveBoardReadOnlyRef.current) return;

      // Record only once the move is known to mutate — a boundary widget is a
      // no-op below, and a stray snapshot would cost the user a dead Ctrl+Z.
      const current = dashboardsRef.current.find(
        (d) => d.id === activeIdRef.current
      );
      if (!current) return;
      const byZ = [...current.widgets].sort((a, b) => a.z - b.z);
      const currentIdx = byZ.findIndex((w) => w.id === id);
      if (currentIdx === -1) return;
      if (direction === 'up' ? currentIdx >= byZ.length - 1 : currentIdx <= 0)
        return;
      recordHistory();

      setDashboards((prev) => {
        const active = prev.find((d) => d.id === activeIdRef.current);
        if (!active) return prev;

        // Deep copy widgets to avoid mutation and prepare for sort/modify
        const widgets = active.widgets.map((w) => ({ ...w }));

        // Sort by Z
        widgets.sort((a, b) => a.z - b.z);

        // Normalize Zs to ensure contiguous 0..N-1
        widgets.forEach((w, i) => {
          w.z = i;
        });

        const idx = widgets.findIndex((w) => w.id === id);
        if (idx === -1) return prev;

        if (direction === 'up') {
          if (idx < widgets.length - 1) {
            // Swap with next
            widgets[idx].z = idx + 1;
            widgets[idx + 1].z = idx;
            lastLocalUpdateAt.current = Date.now();
            lastUpdateWasSettingsOnly.current = false;
          } else {
            return prev;
          }
        } else {
          // down
          if (idx > 0) {
            // Swap with prev
            widgets[idx].z = idx - 1;
            widgets[idx - 1].z = idx;
            lastLocalUpdateAt.current = Date.now();
            lastUpdateWasSettingsOnly.current = false;
          } else {
            return prev;
          }
        }

        return prev.map((d) =>
          d.id === activeIdRef.current ? { ...d, widgets } : d
        );
      });
    },
    [recordHistory]
  );

  const minimizeAllWidgets = useCallback(() => {
    if (!activeIdRef.current) return;
    if (isActiveBoardReadOnlyRef.current) return;
    const current = dashboardsRef.current.find(
      (d) => d.id === activeIdRef.current
    );
    if (!current) return;
    // Nothing to minimize means nothing to record — see moveWidgetLayer.
    if (!current.widgets.some((w) => !w.minimized || w.flipped)) return;
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastLocalUpdateAt.current = Date.now();
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastUpdateWasSettingsOnly.current = false;
    recordHistory();
    setDashboards((prev) =>
      prev.map((d) => {
        if (d.id !== activeIdRef.current) return d;
        // Keep object identity for widgets that are already minimized so
        // memoized renderers skip them; only rebuild when something changes.
        let changed = false;
        const widgets = d.widgets.map((w) => {
          if (w.minimized && !w.flipped) return w;
          changed = true;
          return { ...w, minimized: true, flipped: false };
        });
        return changed ? { ...d, widgets } : d;
      })
    );
  }, [recordHistory]);

  const restoreAllWidgets = useCallback(() => {
    if (!activeIdRef.current) return;
    if (isActiveBoardReadOnlyRef.current) return;
    const current = dashboardsRef.current.find(
      (d) => d.id === activeIdRef.current
    );
    if (!current) return;
    if (
      !current.widgets.some(
        (w) =>
          w.minimized === true || w.flipped === true || w.maximized === true
      )
    )
      return;
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastLocalUpdateAt.current = Date.now();
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastUpdateWasSettingsOnly.current = false;
    recordHistory();
    setDashboards((prev) =>
      prev.map((d) => {
        if (d.id !== activeIdRef.current) return d;
        // Same identity-preservation pattern as minimizeAllWidgets.
        let changed = false;
        const widgets = d.widgets.map((w) => {
          if (!w.minimized && !w.flipped && !w.maximized) return w;
          changed = true;
          return { ...w, minimized: false, flipped: false, maximized: false };
        });
        return changed ? { ...d, widgets } : d;
      })
    );
  }, [recordHistory]);

  const deleteAllWidgets = useCallback(() => {
    if (!activeId) return;
    if (isActiveBoardReadOnlyRef.current) return;
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastLocalUpdateAt.current = Date.now();
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastUpdateWasSettingsOnly.current = false;
    recordHistory();
    setDashboards((prev) =>
      prev.map((d) => (d.id === activeId ? { ...d, widgets: [] } : d))
    );
    addToast('All widgets removed', 'info', {
      label: 'Undo',
      onClick: () => undoWidgets(activeId),
    });
  }, [activeId, addToast, recordHistory, undoWidgets]);

  const resetWidgetSize = useCallback(
    (id: string) => {
      if (!activeId) return;
      if (isActiveBoardReadOnlyRef.current) return;
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      recordHistory();
      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== activeId) return d;
          return {
            ...d,
            widgets: d.widgets.map((w) => {
              if (w.id !== id) return w;
              const defaults = WIDGET_DEFAULTS[w.type] ?? {};
              return {
                ...w,
                w: defaults.w ?? w.w,
                h: defaults.h ?? w.h,
              };
            }),
          };
        })
      );
    },
    [activeId, recordHistory]
  );

  const setBackground = useCallback((bg: string) => {
    if (!activeIdRef.current) return;
    if (isActiveBoardReadOnlyRef.current) return;
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastLocalUpdateAt.current = Date.now();
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastUpdateWasSettingsOnly.current = false;
    setDashboards((prev) =>
      prev.map((d) =>
        d.id === activeIdRef.current
          ? { ...d, background: bg, settings: withoutAppBackground(d.settings) }
          : d
      )
    );
    // Recording the choice as a "recent" is intentionally NOT done here.
    // setBackground is also called by widgets that drive the background
    // (e.g. WeatherWidget reflecting the current condition) — recording
    // those would waste Firestore writes on values that aren't user picks.
    // Modal-side call sites (BackgroundsModal handleSelect, uploads, custom
    // color/gradient apply buttons) explicitly call `recordRecentBackground`
    // from useAuth after invoking setBackground.
  }, []);

  const updateDashboardSettings = useCallback(
    (
      updates: Partial<Dashboard['settings']>,
      opts?: { immediate?: boolean }
    ) => {
      if (!activeIdRef.current) return;
      if (isActiveBoardReadOnlyRef.current) return;
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = true;
      if (opts?.immediate) pendingImmediateWrite.current = true;
      setDashboards((prev) =>
        prev.map((d) =>
          d.id === activeIdRef.current
            ? {
                ...d,
                settings: {
                  ...(d.settings ?? {}),
                  ...updates,
                },
              }
            : d
        )
      );
    },
    []
  );

  const updateDashboard = useCallback((updates: Partial<Dashboard>) => {
    if (!activeIdRef.current) return;
    // Allow updates that only change link bookkeeping (so we can mark a
    // viewer's board as "share ended" or detach a guest) but block any
    // content edits when the board is read-only.
    if (isActiveBoardReadOnlyRef.current) {
      const onlyLinkFields = Object.keys(updates).every((k) =>
        k.startsWith('linkedShare')
      );
      if (!onlyLinkFields) return;
    }
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastLocalUpdateAt.current = Date.now();
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastUpdateWasSettingsOnly.current = false;
    setDashboards((prev) =>
      prev.map((d) =>
        d.id === activeIdRef.current
          ? {
              ...d,
              ...updates,
              ...('background' in updates && updates.settings === undefined
                ? { settings: withoutAppBackground(d.settings) }
                : {}),
            }
          : d
      )
    );
  }, []);

  const setGlobalStyle = useCallback((style: Partial<GlobalStyle>) => {
    if (!activeIdRef.current) return;
    if (isActiveBoardReadOnlyRef.current) return;
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastLocalUpdateAt.current = Date.now();
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastUpdateWasSettingsOnly.current = false;
    setDashboards((prev) =>
      prev.map((d) =>
        d.id === activeIdRef.current
          ? {
              ...d,
              globalStyle: {
                ...(d.globalStyle ?? DEFAULT_GLOBAL_STYLE),
                ...style,
              },
            }
          : d
      )
    );
  }, []);

  // --- Annotation actions ---
  // Helper: write a new annotationOverlay onto the active dashboard. Used by
  // every mutator below so all writes go through the same mirror-friendly
  // path. Read-only check is intentionally NOT applied here for annotation —
  // annotations on Synced boards are bidirectional by design (host and
  // collaborator both push). For viewers, the pencil button is hidden in
  // the UI, so they have no way to invoke these.
  // Widget bytes only change when widgets do; cache by array identity so a
  // pen stroke never re-serializes a widget-heavy board.
  const widgetBytesCacheRef = useRef<{
    widgets: WidgetData[] | undefined;
    bytes: number;
  } | null>(null);
  const getWidgetBytes = useCallback(
    (widgets: WidgetData[] | undefined): number => {
      const cached = widgetBytesCacheRef.current;
      if (cached && cached.widgets === widgets) return cached.bytes;
      const bytes = estimateWidgetBytes(widgets);
      widgetBytesCacheRef.current = { widgets, bytes };
      return bytes;
    },
    []
  );

  // Every write lands here, so the size guard lives here too. Returns
  // false when the write was refused (no active board or size cap).
  // The mounted overlay reports the canvas it renders into; ink is stamped
  // with that, not with a rect re-derived from `window` at write time.
  const annotationCanvasSizeRef = useRef<{
    width: number;
    height: number;
  } | null>(null);
  const reportAnnotationCanvasSize = useCallback(
    (size: { width: number; height: number } | null) => {
      annotationCanvasSizeRef.current = size;
    },
    []
  );

  const setActiveAnnotationObjects = useCallback(
    (next: DrawableObject[]): boolean => {
      const id = activeIdRef.current;
      if (!id) return false;
      const board = dashboardsRef.current.find((d) => d.id === id);
      const overlay = board?.annotationOverlay;
      const current = overlay?.objects ?? [];
      // Ink and widgets share one 1 MiB document: measure both together.
      const nextBytes = estimateAnnotationBytes(next);
      const currentBytes = estimateAnnotationBytes(current);
      const widgetBytes = getWidgetBytes(board?.widgets);
      if (nextBytes > currentBytes) {
        const capped = getAnnotationCapReason(nextBytes, widgetBytes);
        if (capped) {
          addToast(
            capped === 'ink'
              ? 'The annotation layer is full. Clear it (trash) to keep drawing.'
              : 'This board is full, so the annotation layer cannot take more ink. Clear it (trash) or remove a widget.',
            'error'
          );
          return false;
        }
        const warning = getAnnotationSoftWarning(
          currentBytes,
          nextBytes,
          widgetBytes
        );
        if (warning === 'ink') {
          addToast(
            'Annotations on this board are getting large. Clear old ink soon.',
            'warning'
          );
        } else if (warning === 'document') {
          addToast(
            'This board is nearly full. Remove a widget or clear old ink soon.',
            'warning'
          );
        }
      }
      // Ink stores coordinates in the canvas it was authored on. Stamp that
      // size once (when the layer goes from empty to inked) and keep it, so
      // a different window scales the ink instead of clipping it. The size
      // comes from the overlay itself — measuring `window` here could stamp a
      // rect the stroke was never drawn in.
      const authored =
        current.length > 0 && overlay?.canvasWidth && overlay?.canvasHeight
          ? { width: overlay.canvasWidth, height: overlay.canvasHeight }
          : (annotationCanvasSizeRef.current ??
            getAnnotationWorldRect(
              typeof window === 'undefined' ? 1280 : window.innerWidth,
              typeof window === 'undefined' ? 720 : window.innerHeight
            ));
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      setDashboards((prev) =>
        prev.map((d) =>
          d.id === id
            ? {
                ...d,
                annotationOverlay: {
                  objects: next,
                  updatedAt: Date.now(),
                  ...(next.length > 0
                    ? {
                        canvasWidth: authored.width,
                        canvasHeight: authored.height,
                      }
                    : {}),
                },
              }
            : d
        )
      );
      return true;
    },
    [addToast, getWidgetBytes]
  );

  // Forward-declared setter for the Wave 5 redo stack — declared below but
  // referenced from `openAnnotation` (fresh session) and `addAnnotationObject`
  // (a fresh stroke drops the redo branch, standard undo/redo semantics).
  // We use a ref dance to avoid the temporal-dead-zone problem of referencing
  // a useState setter that's defined later in the function body.
  const annotationRedoSetterRef = useRef<React.Dispatch<
    React.SetStateAction<DrawableObject[]>
  > | null>(null);

  const openAnnotation = useCallback(() => {
    // Seed width from admin building defaults; the color palette comes from
    // usePenColors and the chosen color carries across sessions.
    const adminConfig = getAdminBuildingConfig('drawing') as {
      width?: number;
    };
    setAnnotationLocalState((prev) => ({
      color: prev.color,
      width: adminConfig.width ?? DRAWING_DEFAULTS.WIDTH,
      activeTool: prev.activeTool,
      shapeFill: prev.shapeFill,
    }));
    // Ink persists per board until trashed; opening only starts a fresh
    // undo/redo session over whatever is already there.
    const existing =
      dashboardsRef.current.find((d) => d.id === activeIdRef.current)
        ?.annotationOverlay?.objects ?? [];
    annotationSessionIdsRef.current = new Set(existing.map((o) => o.id));
    annotationRedoSetterRef.current?.([]);
    setAnnotationActive(true);
  }, [getAdminBuildingConfig]);

  // Exit hides the toolbar only; the ink stays on the board (inert) and
  // stays mirrored to live-share participants.
  const closeAnnotation = useCallback(() => {
    setAnnotationActive(false);
  }, []);

  // Returns false when an `objects` write was refused (no board or size cap).
  const updateAnnotationState = useCallback(
    (updates: Partial<AnnotationState>): boolean => {
      // Canvas size is derived from the stored ink, never set by a consumer.
      const {
        objects: nextObjects,
        canvasWidth: _cw,
        canvasHeight: _ch,
        ...rest
      } = updates;
      if (Object.keys(rest).length > 0) {
        setAnnotationLocalState((prev) => ({ ...prev, ...rest }));
      }
      if (nextObjects !== undefined) {
        return setActiveAnnotationObjects(nextObjects);
      }
      return true;
    },
    [setActiveAnnotationObjects]
  );

  // Returns false when the ink was refused (no active board or size cap).
  const addAnnotationObject = useCallback(
    (obj: DrawableObject): boolean => {
      const id = activeIdRef.current;
      if (!id) return false;
      const stamped: DrawableObject = {
        ...obj,
        authorUid: obj.authorUid ?? user?.uid,
      };
      const current =
        dashboardsRef.current.find((d) => d.id === id)?.annotationOverlay
          ?.objects ?? [];
      if (!setActiveAnnotationObjects([...current, stamped])) return false;
      // Wave 5: invalidate the redo branch on every fresh add. Guarded so
      // `redoAnnotation` (which calls addAnnotationObject internally) doesn't
      // wipe the stack it's trying to drain — see `redoAnnotation` for the
      // bypass.
      if (!isRedoingAnnotationRef.current) {
        annotationRedoSetterRef.current?.((prev) =>
          prev.length === 0 ? prev : []
        );
      }
      return true;
    },
    [setActiveAnnotationObjects, user?.uid]
  );

  // Ref-based flag flipped on inside `redoAnnotation` so the
  // `addAnnotationObject` call it makes doesn't also clear the redo stack
  // it's currently draining.
  const isRedoingAnnotationRef = useRef(false);

  // Wave 5 — Redo stack for annotation overlay.
  //
  // IMPORTANT: we deliberately do NOT replace the per-author undo above with
  // the widget's command-stack model. The overlay's undo is per-author by
  // design so two teachers on a synced share can't clobber each other's
  // strokes (see `undoAnnotation` body for the per-author scan). The widget's
  // command stack is per-instance and treats commands as global writes,
  // which would break that multi-author safety. Wave 5 layers redo on TOP:
  // each `undoAnnotation` pushes the removed object onto `annotationRedoStack`,
  // and `redoAnnotation` pops the top and re-emits via `addAnnotationObject`.
  // Any new `addAnnotationObject` call (a fresh stroke) invalidates the redo
  // branch, matching standard undo/redo semantics.
  const [annotationRedoStack, setAnnotationRedoStack] = useState<
    DrawableObject[]
  >([]);
  // Expose the setter to `addAnnotationObject` via the forward-declared ref
  // so a fresh stroke can drop the redo branch without circular hook deps.
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  annotationRedoSetterRef.current = setAnnotationRedoStack;

  const undoAnnotation = useCallback(() => {
    const id = activeIdRef.current;
    if (!id) return;
    const current =
      dashboardsRef.current.find((d) => d.id === id)?.annotationOverlay
        ?.objects ?? [];
    if (current.length === 0) return;
    // Per-author undo: only remove the local user's most recent stroke so
    // collaborators on a synced board can't accidentally clobber each
    // other's drawings. Falls back to the very last object when the
    // user's uid isn't known (auth-bypass / pre-stamped legacy data).
    // Undo is scoped to this toolbar session: ink that predates open is
    // only removable via select + delete or the trash.
    const sessionIds = annotationSessionIdsRef.current;
    const uid = user?.uid;
    let removeAt = -1;
    for (let i = current.length - 1; i >= 0; i--) {
      if (sessionIds.has(current[i].id)) continue;
      if (!uid || current[i].authorUid === uid) {
        removeAt = i;
        break;
      }
    }
    if (removeAt < 0) return;
    const removed = current[removeAt];
    const next = [
      ...current.slice(0, removeAt),
      ...current.slice(removeAt + 1),
    ];
    setActiveAnnotationObjects(next);
    // Push onto the redo stack so a subsequent redoAnnotation can re-emit
    // the exact same object (preserving id, authorUid, geometry, etc.).
    setAnnotationRedoStack((prev) => [...prev, removed]);
  }, [setActiveAnnotationObjects, user?.uid]);

  const redoAnnotation = useCallback(() => {
    setAnnotationRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const top = prev[prev.length - 1];
      // Flag the upcoming addAnnotationObject so it doesn't also clear our
      // redo branch — without this, `redo` would always leave the stack at 0.
      isRedoingAnnotationRef.current = true;
      let added: boolean;
      try {
        // Re-emit through the canonical add path so the live-share mirror,
        // author-uid stamping, and listener semantics all stay consistent.
        added = addAnnotationObject(top);
      } finally {
        isRedoingAnnotationRef.current = false;
      }
      // A refused add (size cap) keeps the stroke redoable after a clear.
      return added ? prev.slice(0, -1) : prev;
    });
  }, [addAnnotationObject]);

  const clearAnnotation = useCallback(() => {
    setActiveAnnotationObjects([]);
    // Clearing also drops any pending redo branch — there's nothing
    // sensible to redo back into after a full wipe.
    setAnnotationRedoStack([]);
  }, [setActiveAnnotationObjects]);

  // Phase 2 PR 2.1c — selection mutations on the overlay. Go through the
  // same shared `setActiveAnnotationObjects` path so live-share mirrors any
  // edits made via the Select tool.
  const updateAnnotationObject = useCallback(
    (next: DrawableObject) => {
      const id = activeIdRef.current;
      if (!id) return;
      const current =
        dashboardsRef.current.find((d) => d.id === id)?.annotationOverlay
          ?.objects ?? [];
      setActiveAnnotationObjects(
        current.map((o) => (o.id === next.id ? next : o))
      );
    },
    [setActiveAnnotationObjects]
  );

  const removeAnnotationObject = useCallback(
    (id: string) => {
      const activeId = activeIdRef.current;
      if (!activeId) return;
      const current =
        dashboardsRef.current.find((d) => d.id === activeId)?.annotationOverlay
          ?.objects ?? [];
      setActiveAnnotationObjects(current.filter((o) => o.id !== id));
    },
    [setActiveAnnotationObjects]
  );

  // Exposed `annotationState` merges per-user UI state with the active
  // dashboard's shared object list. This keeps a single shape for consumers
  // while making `objects` reactive to remote sync updates.
  const annotationState = useMemo<AnnotationState>(
    () => ({
      ...annotationLocalState,
      objects: activeDashboard?.annotationOverlay?.objects ?? [],
      canvasWidth: activeDashboard?.annotationOverlay?.canvasWidth,
      canvasHeight: activeDashboard?.annotationOverlay?.canvasHeight,
    }),
    [
      annotationLocalState,
      activeDashboard?.annotationOverlay?.objects,
      activeDashboard?.annotationOverlay?.canvasWidth,
      activeDashboard?.annotationOverlay?.canvasHeight,
    ]
  );

  // Undo is session-scoped and per-author, so "there is ink" is not enough —
  // mirror `undoAnnotation`'s scan so the button disables when it is a no-op.
  // eslint-disable-next-line react-hooks/refs -- ref read during render is intentional here
  const canUndoAnnotation = useMemo(() => {
    if (!annotationActive) return false;
    const sessionIds = annotationSessionIdsRef.current;
    const uid = user?.uid;
    return (activeDashboard?.annotationOverlay?.objects ?? []).some(
      (o) => !sessionIds.has(o.id) && (!uid || o.authorUid === uid)
    );
  }, [
    annotationActive,
    activeDashboard?.annotationOverlay?.objects,
    user?.uid,
  ]);

  // ---- Canvas hot-path surfaces (whole-board re-render fix, Stage 1) ----
  // Latest-ref delegation: the ref is reassigned with the freshest action
  // closures on every render (same render-body-assignment pattern as
  // `isActiveBoardReadOnlyRef` above), and `stableActions` below exposes
  // thin wrappers with a fixed identity. Consumers of the actions context
  // therefore never re-render on provider state changes, yet every call
  // dispatches to the freshest closure — no stale-closure hazard even for
  // actions whose useCallback deps churn.
  const liveActions: DashboardActions = {
    addWidget,
    updateWidget,
    updateWidgets,
    removeWidget,
    undoWidgets,
    recordWidgetSnapshot,
    duplicateWidget,
    bringToFront,
    moveWidgetLayer,
    addToast,
    resetWidgetSize,
    deleteAllWidgets,
    ungroupWidgets,
    groupWidgets,
    setSelectedWidgetId,
    setSelectedWidgetIds,
    setGroupBuildMode,
    setZoom,
    addTourWidget,
    commitTourWidgets,
    discardTourWidgets,
    setTourTransientSpawns,
    updateDashboard,
  };
  const liveActionsRef = useRef(liveActions);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  liveActionsRef.current = liveActions;
  // Empty deps is the point: identity fixed for the provider's lifetime.
  const stableActions = useMemo<DashboardActions>(
    () => ({
      addWidget: (type, overrides) =>
        liveActionsRef.current.addWidget(type, overrides),
      updateWidget: (id, updates, opts) =>
        liveActionsRef.current.updateWidget(id, updates, opts),
      updateWidgets: (updates, opts) =>
        liveActionsRef.current.updateWidgets(updates, opts),
      removeWidget: (id) => liveActionsRef.current.removeWidget(id),
      undoWidgets: (boardId) => liveActionsRef.current.undoWidgets(boardId),
      recordWidgetSnapshot: () => liveActionsRef.current.recordWidgetSnapshot(),
      duplicateWidget: (id) => liveActionsRef.current.duplicateWidget(id),
      bringToFront: (id) => liveActionsRef.current.bringToFront(id),
      moveWidgetLayer: (id, direction) =>
        liveActionsRef.current.moveWidgetLayer(id, direction),
      addToast: (message, type, action) =>
        liveActionsRef.current.addToast(message, type, action),
      resetWidgetSize: (id) => liveActionsRef.current.resetWidgetSize(id),
      deleteAllWidgets: () => liveActionsRef.current.deleteAllWidgets(),
      ungroupWidgets: (groupId) =>
        liveActionsRef.current.ungroupWidgets(groupId),
      groupWidgets: (widgetIds) =>
        liveActionsRef.current.groupWidgets(widgetIds),
      setSelectedWidgetId: (id) =>
        liveActionsRef.current.setSelectedWidgetId(id),
      setSelectedWidgetIds: (ids) =>
        liveActionsRef.current.setSelectedWidgetIds(ids),
      setGroupBuildMode: (active) =>
        liveActionsRef.current.setGroupBuildMode(active),
      setZoom: (value) => liveActionsRef.current.setZoom(value),
      addTourWidget: (type, layout) =>
        liveActionsRef.current.addTourWidget?.(type, layout) ?? null,
      commitTourWidgets: (ids) =>
        liveActionsRef.current.commitTourWidgets?.(ids),
      discardTourWidgets: (ids) =>
        liveActionsRef.current.discardTourWidgets?.(ids),
      setTourTransientSpawns: (on) =>
        liveActionsRef.current.setTourTransientSpawns?.(on),
      updateDashboard: (updates) =>
        liveActionsRef.current.updateDashboard(updates),
    }),
    []
  );

  // Derived mirror of the canvas hot slice. The provider stays the single
  // source of truth: the store is only ever written here, during render,
  // and `setStateFromRender` keeps object identity when nothing changed.
  const [canvasStore] = useState(() =>
    createDashboardCanvasStore({
      activeDashboard,
      selectedWidgetId,
      selectedWidgetIds,
      groupBuildMode,
      zoom,
      isActiveBoardReadOnly,
      rosters,
    })
  );
  canvasStore.setStateFromRender({
    activeDashboard,
    selectedWidgetId,
    selectedWidgetIds,
    groupBuildMode,
    zoom,
    isActiveBoardReadOnly,
    rosters,
  });
  // Post-commit notification (sync-with-external-store effect). Deliberately
  // NO dependency array: it must run after EVERY provider commit so no
  // hot-slice change is ever missed; subscribers bail via Object.is on their
  // cached selections, so the blanket notify costs ~nothing. StrictMode
  // double-invocation is safe: setStateFromRender is idempotent and a
  // duplicate notify finds unchanged snapshots.
  //
  // useLayoutEffect is LOAD-BEARING here — do not "simplify" to useEffect.
  // Passive effects only flush pre-paint for discrete-event updates (clicks);
  // continuous-priority updates (Ctrl+wheel zoom via DashboardView's onWheel
  // -> setZoom) and async updates (Firestore listeners flipping
  // isActiveBoardReadOnly) paint BEFORE a passive effect runs, so store
  // subscribers (e.g. GroupBoundingBoxLayer's zoom selector) would trail the
  // prop-driven surface transform by one painted frame per wheel tick. A
  // layout effect runs pre-paint and subscriber setState inside it flushes
  // synchronously, so store-subscribed components always paint in the same
  // frame as prop-driven ones — preserving DashboardView's "zoom + pan flush
  // together, no mismatched intermediate frame" invariant.
  useLayoutEffect(() => {
    canvasStore.notify();
  });

  const contextValue = useMemo(
    () => ({
      driveService,
      collectionsApi: syncedCollectionsApi,
      dashboards,
      activeDashboard,
      toasts,
      loading,
      isSaving,
      saveRetrying,
      gradeFilter,
      setGradeFilter: handleSetGradeFilter,
      addToast,
      removeToast,
      createNewDashboard,
      saveCurrentDashboard,
      deleteDashboard,
      duplicateDashboard,
      duplicateCollection,
      renameDashboard,
      loadDashboard,
      reorderDashboards,
      setDefaultDashboard,
      moveBoardToCollection,
      pinBoard,
      unpinBoard,
      markClaudeBoardSeen,
      setActiveCollectionId,
      addWidget,
      addWidgets,
      removeWidget,
      duplicateWidget,
      removeWidgets,
      addTourWidget,
      commitTourWidgets,
      discardTourWidgets,
      setTourTransientSpawns,
      updateWidget,
      bringToFront,
      moveWidgetLayer,
      minimizeAllWidgets,
      restoreAllWidgets,
      deleteAllWidgets,
      resetWidgetSize,
      setBackground,
      updateDashboardSettings,
      updateDashboard,
      setGlobalStyle,
      selectedWidgetId,
      setSelectedWidgetId,
      groupWidgets,
      ungroupWidgets,
      updateWidgets,
      updateWidgetConfigsAcrossBoards,
      applyConnectionChanges,
      selectedWidgetIds,
      setSelectedWidgetIds,
      groupBuildMode,
      setGroupBuildMode,
      clearAllStickers,
      clearAllWidgets,
      undoWidgets,
      redoWidgets,
      recordWidgetSnapshot,
      canUndo,
      canRedo,
      rosters,
      viewerRosterId,
      addRoster,
      updateRoster,
      deleteRoster,
      setViewerRoster,
      setAbsentStudents,
      appendRosterGroups,
      shareDashboard: handleShareDashboard,
      shareSubstituteDashboard: handleShareSubstituteDashboard,
      loadSharedDashboard: handleLoadSharedDashboard,
      pendingShareId,
      clearPendingShare,
      pendingShareImport,
      cancelPendingShareImport,
      importSharedBoard,
      readWidgetPii,
      stopSharingDashboard,
      isActiveBoardReadOnly,
      drawingWidgetsMigrating,
      pendingLibraryShare,
      setPendingLibraryShare,
      clearPendingLibraryShare,
      pendingAssignmentSetupId,
      setPendingAssignmentSetup,
      clearPendingAssignmentSetup,
      pendingAssignmentEditId,
      setPendingAssignmentEdit,
      clearPendingAssignmentEdit,
      pendingQuizReveal,
      setPendingQuizReveal,
      clearPendingQuizReveal,
      shareCollection,
      shareLinkedCollection,
      countLinkedBoardRemovals,
      stopSharingCollection,
      leaveSharedCollection,
      countLinkedCollectionMoveRemovals,
      shareSubstituteCollection,
      updateSubstituteCollectionShare,
      extendSubstituteCollectionShare,
      endSubstituteCollectionShare,
      listSubstituteCollectionShares,
      loadSharedCollection: sharedCollectionApi.loadSharedCollection,
      loadSharedCollectionBoards:
        sharedCollectionApi.loadSharedCollectionBoards,
      importSharedCollection,
      pendingSharedCollectionId,
      setPendingSharedCollectionId,
      clearPendingSharedCollection,
      zoom,
      setZoom,
      annotationActive,
      annotationState,
      openAnnotation,
      closeAnnotation,
      updateAnnotationState,
      addAnnotationObject,
      updateAnnotationObject,
      removeAnnotationObject,
      undoAnnotation,
      redoAnnotation,
      canUndoAnnotation,
      canRedoAnnotation: annotationRedoStack.length > 0,
      clearAnnotation,
      reportAnnotationCanvasSize,
    }),
    [
      driveService,
      syncedCollectionsApi,
      dashboards,
      activeDashboard,
      toasts,
      loading,
      isSaving,
      saveRetrying,
      gradeFilter,
      handleSetGradeFilter,
      addToast,
      removeToast,
      createNewDashboard,
      saveCurrentDashboard,
      deleteDashboard,
      duplicateDashboard,
      duplicateCollection,
      renameDashboard,
      loadDashboard,
      reorderDashboards,
      setDefaultDashboard,
      moveBoardToCollection,
      pinBoard,
      unpinBoard,
      markClaudeBoardSeen,
      setActiveCollectionId,
      addWidget,
      addWidgets,
      removeWidget,
      duplicateWidget,
      removeWidgets,
      addTourWidget,
      commitTourWidgets,
      discardTourWidgets,
      setTourTransientSpawns,
      updateWidget,
      bringToFront,
      moveWidgetLayer,
      minimizeAllWidgets,
      restoreAllWidgets,
      deleteAllWidgets,
      resetWidgetSize,
      setBackground,
      updateDashboardSettings,
      updateDashboard,
      setGlobalStyle,
      selectedWidgetId,
      setSelectedWidgetId,
      groupWidgets,
      ungroupWidgets,
      updateWidgets,
      updateWidgetConfigsAcrossBoards,
      applyConnectionChanges,
      selectedWidgetIds,
      setSelectedWidgetIds,
      groupBuildMode,
      setGroupBuildMode,
      clearAllStickers,
      clearAllWidgets,
      undoWidgets,
      redoWidgets,
      recordWidgetSnapshot,
      canUndo,
      canRedo,
      rosters,
      viewerRosterId,
      addRoster,
      updateRoster,
      deleteRoster,
      setViewerRoster,
      setAbsentStudents,
      appendRosterGroups,
      handleShareDashboard,
      handleShareSubstituteDashboard,
      handleLoadSharedDashboard,
      pendingShareId,
      clearPendingShare,
      pendingShareImport,
      cancelPendingShareImport,
      importSharedBoard,
      readWidgetPii,
      stopSharingDashboard,
      isActiveBoardReadOnly,
      drawingWidgetsMigrating,
      pendingLibraryShare,
      setPendingLibraryShare,
      clearPendingLibraryShare,
      pendingAssignmentSetupId,
      setPendingAssignmentSetup,
      clearPendingAssignmentSetup,
      pendingAssignmentEditId,
      setPendingAssignmentEdit,
      clearPendingAssignmentEdit,
      pendingQuizReveal,
      setPendingQuizReveal,
      clearPendingQuizReveal,
      shareCollection,
      shareLinkedCollection,
      countLinkedBoardRemovals,
      stopSharingCollection,
      leaveSharedCollection,
      countLinkedCollectionMoveRemovals,
      shareSubstituteCollection,
      sharedCollectionApi.loadSharedCollection,
      sharedCollectionApi.loadSharedCollectionBoards,
      importSharedCollection,
      updateSubstituteCollectionShare,
      extendSubstituteCollectionShare,
      endSubstituteCollectionShare,
      listSubstituteCollectionShares,
      pendingSharedCollectionId,
      setPendingSharedCollectionId,
      clearPendingSharedCollection,
      zoom,
      setZoom,
      annotationActive,
      annotationState,
      openAnnotation,
      closeAnnotation,
      updateAnnotationState,
      addAnnotationObject,
      updateAnnotationObject,
      removeAnnotationObject,
      undoAnnotation,
      redoAnnotation,
      annotationRedoStack.length,
      canUndoAnnotation,
      clearAnnotation,
      reportAnnotationCanvasSize,
    ]
  );

  // F9 — tool-visibility slice. Split out of `contextValue` so a tool toggle
  // (or dock/library reorder) recreates ONLY this object, re-rendering its few
  // consumers (Dock / NewUserSetup / WidgetLibrary) instead of
  // every `useDashboard()` consumer. State + persistence effects stay in this
  // provider; this memo just exposes the same 17 callbacks/values from a
  // narrower context. Deps mirror exactly the tool-vis fields the deleted
  // entries used to contribute to `contextValue`'s dep array.
  const toolVisibilityValue = useMemo(
    () => ({
      visibleTools,
      dockItems,
      libraryOrder,
      hiddenTools,
      toggleToolHidden,
      toggleToolVisibility,
      setAllToolsVisibility,
      reorderTools,
      reorderLibrary,
      reorderDockItems,
      resetDockToDefaults,
      addFolder,
      createFolderWithItems,
      renameFolder,
      deleteFolder,
      addItemToFolder,
      removeItemFromFolder,
      moveItemOutOfFolder,
      reorderFolderItems,
    }),
    [
      visibleTools,
      dockItems,
      libraryOrder,
      hiddenTools,
      toggleToolHidden,
      toggleToolVisibility,
      setAllToolsVisibility,
      reorderTools,
      reorderLibrary,
      reorderDockItems,
      resetDockToDefaults,
      addFolder,
      createFolderWithItems,
      renameFolder,
      deleteFolder,
      addItemToFolder,
      removeItemFromFolder,
      moveItemOutOfFolder,
      reorderFolderItems,
    ]
  );

  return (
    <DashboardContext.Provider value={contextValue}>
      <ToolVisibilityContext.Provider value={toolVisibilityValue}>
        <DashboardActionsContext.Provider value={stableActions}>
          <DashboardCanvasStoreContext.Provider value={canvasStore}>
            {children}
          </DashboardCanvasStoreContext.Provider>
        </DashboardActionsContext.Provider>
      </ToolVisibilityContext.Provider>
    </DashboardContext.Provider>
  );
};

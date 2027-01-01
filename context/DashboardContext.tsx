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
  FeaturePermission,
  DrawableObject,
  DrawingConfig,
  DrawingPage,
  UserProfile,
  SharedCollection,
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
  collection,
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
import {
  hydrateBoardMiniApps,
  MAX_HYDRATED_BOARD_BYTES,
} from '@/utils/hydrateMiniAppHtml';
import {
  MINI_APPS_TOO_LARGE_TOAST_KEY,
  miniAppsTooLargeMessage,
} from '@/utils/miniAppShareNotice';
import { useFirestore, type SharedBoardSnapshot } from '@/hooks/useFirestore';
import { BoardSaveError } from '@/utils/boardSaveError';
import { TOOLS } from '@/config/tools';
import { canonicalizeBuildingKeyedRecord } from '@/config/buildings';
import { DEFAULT_BOARD_BACKGROUND } from '@/functions/src/shared/backgrounds';
import { markFirstRun } from '@/utils/gettingStartedProgress';
import { FIRST_BOARD_NAME, firstBoardId } from '@/utils/starterBoard';
import {
  editedOnSavedCopy,
  holdsUnsavedEdit,
  hasSavedDock,
  readCachedDock,
  readProfileUntilReachable,
  unconfirmedProfileError,
} from '@/utils/savedDock';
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
  migrateWidget,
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
  forDriveBackup,
  sharesDriveBackup,
} from '@/utils/dashboardSanitize';
import { grantedRosters, subShareWarner } from '@/utils/subShareDriveGrants';
import { wallPostsReader } from '@/utils/subShareWallPosts';
import { shareSubShareRosterCopies } from '@/utils/subShareRosterCopies';
import { subShareRosterSupports } from '@/utils/subShareRosterSupports';
import {
  driveQueueReader,
  writeSubShareNamesFile,
} from '@/utils/subShareNames';
import { reconcileExpiredSubShares } from '@/hooks/useReconcileExpiredSubShares';
import { logError } from '@/utils/logError';
import { keepOwnDrawings } from '@/utils/keepOwnDrawings';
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
import { endLiveSessionForDeletedBoard } from '@/hooks/useLiveSession';
import type { DeleteCollectionMode } from '@/hooks/useCollections';
import {
  useSharedCollection,
  type SubShareTree,
  type CopyShareTree,
  type SubShareRosterCopyWriter,
} from '@/hooks/useSharedCollection';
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
  type UpdateSubstituteCollectionShareInput,
  type ShareSubstituteCollectionInput,
  type ShareLinkedCollectionInput,
  type AddWidgetsEntry,
  type UpdateWidgetOptions,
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
import { newNoteText, withoutNoteSize } from '@/utils/newNoteText';
import { getAdminBuildingConfig as getAdminBuildingConfigPure } from '@/utils/adminBuildingConfig';
import { seedMaterialsConfig } from '@/utils/materialsPreferences';
import { isBetaUser } from '@/utils/betaAccess';
import { packageAllowsWidget } from '@/functions/src/shared/districtPackages';
import { districtAllowsWidget } from '@/config/districtSettings';
import { resolveWidgetAccess } from '@/utils/widgetAccess';
import { AnnotationState } from './DashboardContextValue';
import { DRAWING_DEFAULTS } from '@/components/widgets/DrawingWidget/constants';
import { getMaterialMap } from '@/components/widgets/MaterialsWidget/constants';
import { DEFAULT_NEED_ITEMS } from '@/components/widgets/NeedDoPutThen/constants';
import {
  boardMaterialsSource,
  materialsToTiles,
  closeMaterials,
  releaseNeedFromMaterials,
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
  forgetWidgetInHistory,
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

const DOCK_HYDRATION_TIMEOUT_MS = 10000;
const TOAST_EXIT_MS = 200;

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

const announceWidgetsRemoved = (boardId: string, ids: string[]): void => {
  for (const id of ids) {
    window.dispatchEvent(
      new CustomEvent('spart-widget-removed', { detail: { id, boardId } })
    );
  }
};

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

const stripDerivedPixels = (w: WidgetData) => {
  const { x: _x, y: _y, w: _w, h: _h, ...rest } = w;
  return rest;
};

const isSavedWidget = (w: WidgetData) => !w.transient;
type HistoryWrite = { id: string; configKeys: readonly string[] | 'all' };

type NeedMaterialsSync = {
  on: boolean;
  mapFor: (source?: WidgetData) => ReadonlyMap<string, MaterialDefinition>;
};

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

const PII_CONFIG_KEYS: ReadonlySet<string> = new Set([
  ...PII_WIDGET_FIELDS,
  'assignments',
  'savedPlans',
  'teams',
  'history',
]);

const withoutTransient = (d: Dashboard): Dashboard =>
  d.widgets.some((w) => w.transient)
    ? { ...d, widgets: d.widgets.filter(isSavedWidget) }
    : d;

const MAX_UNSAVED_EDIT_AGE_MS = 3000;
const SAVE_CHAIN_MAX_WAIT_MS = 15000;
const MAX_UNSAVED_INK_AGE_MS = 8000;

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

const widgetHistorySignature = (widgets: WidgetData[]): string =>
  stableStringify(
    widgets.map(({ configVersion: _configVersion, ...rest }) => rest)
  );

const widgetMirrorSignature = (widgets: WidgetData[]): string =>
  stableStringify(
    withoutUseStamps({ widgets: scrubWidgetsPII(widgets) }).widgets.map(
      stripDerivedPixels
    )
  );

const UNTARGETED_DASHBOARD_FIELDS: readonly MergedDashboardField[] = [
  'globalStyle',
  'sharedGroups',
  'connections',
];

const serializeForShare = (d: Dashboard): string => {
  const connections = sharedConnections(d);
  return serializeDashboard({
    ...d,
    connections: connections.length > 0 ? connections : undefined,
  });
};

const withoutAppBackground = (
  settings: Dashboard['settings']
): Dashboard['settings'] => {
  if (!settings?.backgroundFromApp) return settings;
  const rest = { ...settings };
  delete rest.backgroundFromApp;
  return rest;
};

const serializeDashboard = (d: Dashboard): string =>
  stableStringify({
    widgets: d.widgets.filter(isSavedWidget).map((w) => {
      const { config, ...rest } = stripDerivedPixels(w);
      return {
        ...rest,
        ...(w.version === undefined ? { config } : {}),
      };
    }),
    background: d.background,
    name: d.name,
    libraryOrder: d.libraryOrder,
    settings: d.settings,
    untargetedDashboardFields: UNTARGETED_DASHBOARD_FIELDS.map(
      (f) => d[f] ?? null
    ),
    annotationOverlay: serializeAnnotationOverlay(d),
  });

const serializeWithoutInk = (serialized: string): string => {
  try {
    const parsed = JSON.parse(serialized) as Record<string, unknown>;
    delete parsed.annotationOverlay;
    return JSON.stringify(parsed);
  } catch {
    return serialized;
  }
};

interface CachedPiiSupplement {
  supplement: DashboardPiiSupplement;
  versions: Record<string, number | undefined>;
}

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

const saveRetryDelayMs = (failures: number): number =>
  Math.min(60_000, 2000 * 2 ** Math.max(0, failures - 1));

const getDashboardSaveState = (d: Dashboard) => ({
  serializedData: serializeDashboard(d),
  fields: {
    widgets: JSON.stringify(
      d.widgets.filter(isSavedWidget).map(stripDerivedPixels)
    ),
    background: d.background,
    name: d.name,
    libraryOrder: JSON.stringify(d.libraryOrder ?? []),
    settings: stableStringify(d.settings ?? {}),
    annotationOverlay: serializeAnnotationOverlay(d),
    dashboardFields: Object.fromEntries(
      DASHBOARD_FIELDS.map((f) => [f, serializeDashboardField(d[f])])
    ) as Record<MergedDashboardField, string>,
  },
});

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

const saveBaselineFromFields = (
  fields: SavedFields
): SaveBaseline | undefined => {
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

interface ParkedBoard {
  data: string;
  fields: SavedFields;
  generations: ReadonlySet<number>;
  flush: 'idle' | 'queued' | 'waiting';
  failures: number;
  retryTimer?: ReturnType<typeof setTimeout>;
  toastId?: string;
  serverCopy?: Dashboard;
  lastWriteAt?: number;
  lastWriteSeenCount?: number;
  teardownData?: string;
}

const SEEN_UPDATED_AT_LIMIT = 20;

const PARKED_FLUSH_TIMEOUT_MS = 60_000;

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

const SHARE_RELISTEN_MS = [5_000, 30_000, 120_000];
const LEGACY_HOST_CHECK_TRIES = 4;

const shareHostBoardId = (share: SharedBoardSnapshot): string | null =>
  (share.intendedMode === 'synced' || share.intendedMode === 'view-only') &&
  typeof share.hostDashboardId === 'string' &&
  share.hostDashboardId
    ? share.hostDashboardId
    : null;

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

const readStoredJson = <T,>(key: string, failure: string): T | null => {
  const saved = localStorage.getItem(key);
  if (!saved) return null;
  try {
    return JSON.parse(saved) as T;
  } catch (e) {
    console.error(failure, e);
    return null;
  }
};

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
    deleteDashboard: deleteDashboardDoc,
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

  const [pendingAssignmentSetupId, setPendingAssignmentSetup] = useState<
    string | null
  >(null);

  const clearPendingAssignmentSetup = useCallback(() => {
    setPendingAssignmentSetup(null);
  }, []);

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
  const initialBoardSelectedRef = useRef(false);
  const viewAsPlaceholderBoardRef = useRef<Dashboard | null>(null);
  const navigationWriteRef = useRef<{
    boardId: string;
    collectionKey: string;
  } | null>(null);
  const navigationDebounceRef = useRef<number | null>(null);
  const navigationFlushRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => {
      if (navigationDebounceRef.current !== null) {
        clearTimeout(navigationDebounceRef.current);
        navigationDebounceRef.current = null;
      }
      navigationFlushRef.current = null;
    };
  }, []);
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

  const [annotationActive, setAnnotationActive] = useState(false);
  const annotationSessionIdsRef = useRef<Set<string>>(new Set());
  const [annotationLocalState, setAnnotationLocalState] = useState<
    Omit<AnnotationState, 'objects'>
  >(() => ({
    color: STANDARD_COLORS.slate,
    width: DRAWING_DEFAULTS.WIDTH,
    activeTool: DRAWING_DEFAULTS.ACTIVE_TOOL,
    shapeFill: DRAWING_DEFAULTS.SHAPE_FILL,
  }));

  const updateActiveId = useCallback((id: string | null) => {
    const outgoingId = activeIdRef.current;
    if (outgoingId && outgoingId !== id) {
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
    activeIdRef.current = id;
    setZoom(1);
    setAnnotationActive(false);
  }, []);

  const dockCacheUidRaw =
    typeof window !== 'undefined'
      ? localStorage.getItem('classroom_dock_cache_uid')
      : null;
  const dockCacheMatchesUser = user
    ? dockCacheUidRaw === null || dockCacheUidRaw === user.uid
    : dockCacheUidRaw === null;

  const [isDockInitialized, setIsDockInitialized] = useState<boolean>(() => {
    if (!dockCacheMatchesUser) return false;
    return localStorage.getItem('classroom_dock_initialized') === 'true';
  });
  const isDockInitializedRef = useRef(isDockInitialized);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  isDockInitializedRef.current = isDockInitialized;

  const [visibleTools, setVisibleTools] = useState<
    (WidgetType | InternalToolType)[]
  >(() => {
    if (!dockCacheMatchesUser) return [];
    return (
      readStoredJson<(WidgetType | InternalToolType)[]>(
        'classroom_visible_tools',
        'Failed to parse saved tools'
      ) ?? []
    );
  });

  const [libraryOrder, setLibraryOrder] = useState<
    (WidgetType | InternalToolType)[]
  >(() => {
    if (!dockCacheMatchesUser) return TOOLS.map((t) => t.type);
    return (
      readStoredJson<(WidgetType | InternalToolType)[]>(
        'spartboard_library_order',
        'Failed to parse library order'
      ) ?? TOOLS.map((t) => t.type)
    );
  });

  const [hiddenTools, setHiddenTools] = useState<
    (WidgetType | InternalToolType)[]
  >(() => {
    if (!dockCacheMatchesUser) return [];
    return (
      readStoredJson<(WidgetType | InternalToolType)[]>(
        'spartboard_hidden_tools',
        'Failed to parse hidden tools'
      ) ?? []
    );
  });

  const [dockItems, setDockItems] = useState<DockItem[]>(() => {
    if (!dockCacheMatchesUser) return [];
    const saved = readStoredJson<DockItem[]>(
      'classroom_dock_items',
      'Failed to parse saved dock items'
    );
    if (saved) return saved;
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
  const [saveRetrying, setSaveRetrying] = useState(false);
  const [migrated, setMigrated] = useState(false);
  const migrationStartedForUidRef = useRef<string | null>(null);
  const defaultBoardStartedForUidRef = useRef<string | null>(null);
  const firstBoardOnlineRetryRef = useRef<(() => void) | null>(null);
  const userUidRef = useRef<string | undefined>(undefined);
  const emptyBoardsUidRef = useRef<string | null>(null);
  const emptyBoardsUnconfirmedRef = useRef(false);
  const boardsListenFailedUidRef = useRef<string | null>(null);
  const [boardsRelistenCount, setBoardsRelistenCount] = useState(0);
  const [firstBoardRetryCount, setFirstBoardRetryCount] = useState(0);

  const [dockHydrated, setDockHydrated] = useState(isAuthBypass);
  const [dockReadUid, setDockReadUid] = useState<string | null>(null);
  const [dockOwnerUid, setDockOwnerUid] = useState(user?.uid);
  const dockHydratedForUidRef = useRef<string | null>(null);
  const dockBaselineRef = useRef<
    (ReturnType<typeof readCachedDock> & { uid: string }) | null
  >(null);
  const tabDockRef = useRef({ dockItems, libraryOrder, hiddenTools });
  useLayoutEffect(() => {
    tabDockRef.current = { dockItems, libraryOrder, hiddenTools };
  }, [dockItems, libraryOrder, hiddenTools]);
  if (dockReadUid !== null && dockReadUid !== user?.uid) setDockReadUid(null);
  if (user && user.uid !== dockOwnerUid) {
    setDockOwnerUid(user.uid);
    if (dockOwnerUid) {
      setDockHydrated(false);
      setIsDockInitialized(false);
      setDockItems([]);
      setVisibleTools([]);
      setHiddenTools([]);
      setLibraryOrder(TOOLS.map((t) => t.type));
    }
  }
  const dockPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const lastSavedDockDataRef = useRef<string | null>(null);

  const toastTimersRef = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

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
      const duration = action ? 10000 : 3000;
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(timer);
        removeToast(id);
      }, duration);
      toastTimersRef.current.add(timer);
    },
    [removeToast]
  );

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

  useEffect(() => {
    if (hadEmptyShareCollectionUrl) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state synced from an external system or reset on open
      addToast('Invalid share link — missing share id.', 'error');
      window.history.replaceState(null, '', '/');
    }
  }, [hadEmptyShareCollectionUrl, addToast]);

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

  const getDefaultDockTools = useCallback((): (
    WidgetType | InternalToolType
  )[] => {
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

    const permByType = new Map<string, FeaturePermission>(
      (featurePermissions ?? []).map((p) => [p.widgetType, p])
    );

    if (selectedBuildings.length === 0) {
      return TOOLS.filter((tool) => {
        return isPermAccessible(tool.type, permByType.get(tool.type));
      }).map((tool) => tool.type);
    }

    const tools: (WidgetType | InternalToolType)[] = [];

    (featurePermissions ?? []).forEach((perm) => {
      const rawDockDefaults = perm.config?.dockDefaults as
        Record<string, boolean> | undefined;

      const dockDefaults = rawDockDefaults
        ? canonicalizeBuildingKeyedRecord(rawDockDefaults)
        : undefined;

      const isDefaultForAnyBuilding =
        dockDefaults !== undefined &&
        selectedBuildings.some((bid) => dockDefaults[bid] === true);
      if (!isDefaultForAnyBuilding) return;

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

  useEffect(() => {
    if (isAuthBypass) return;
    if (!dockHydrated) return;
    if (!setupCompleted) return;
    if (!isDockInitialized) return;
    if (dockItems.length > 0) return;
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
    if (!dockHydrated) return;
    if (!setupCompleted) return;

    const savedDockRaw = localStorage.getItem('classroom_dock_items');
    const savedVisibleToolsRaw = localStorage.getItem(
      'classroom_visible_tools'
    );
    const hasPersistedDockState =
      savedDockRaw !== null || savedVisibleToolsRaw !== null;

    if (hasPersistedDockState) {
      try {
        if (savedDockRaw !== null) {
          const parsedDock = JSON.parse(savedDockRaw) as DockItem[];
          // eslint-disable-next-line react-hooks/set-state-in-effect -- state synced from an external system or reset on open
          setDockItems(parsedDock);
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

    if (
      (selectedBuildings.length > 0 &&
        (featurePermissions ?? []).length === 0) ||
      isAdmin === null
    ) {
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

  useEffect(() => {
    if (isAuthBypass) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state synced from an external system or reset on open
      setDockHydrated(true);
      return;
    }
    if (dockHydratedForUidRef.current !== user?.uid) {
      dockHydratedForUidRef.current = null;
    }
    if (!user || !profileLoaded) return;
    if (dockHydratedForUidRef.current === user.uid) return;
    dockHydratedForUidRef.current = user.uid;
    if (dockBaselineRef.current?.uid !== user.uid) {
      dockBaselineRef.current = {
        uid: user.uid,
        ...readCachedDock(user.uid),
      };
    }
    const cached = dockBaselineRef.current;

    let cancelled = false;
    let succeeded = false;
    const hydrationTimer = setTimeout(() => {
      if (!cancelled) setDockHydrated(true);
    }, DOCK_HYDRATION_TIMEOUT_MS);
    const settle = () => {
      clearTimeout(hydrationTimer);
      setDockHydrated(true);
    };
    const readDock = async () => {
      const profileRef = doc(db, 'users', user.uid, 'userProfile', 'profile');
      const snap = await getDoc(profileRef);
      if (cancelled) return;
      if (snap.metadata?.fromCache === true) throw unconfirmedProfileError();
      const data = snap.exists() ? (snap.data() as Partial<UserProfile>) : null;

      const cloudDock =
        data && Array.isArray(data.dockItems) ? data.dockItems : null;
      const cloudLibrary =
        data && Array.isArray(data.libraryOrder) ? data.libraryOrder : null;

      if (
        cloudDock !== null &&
        !(
          cloudDock.length > 0 &&
          editedOnSavedCopy(
            'classroom_dock_items',
            cached.dockItems,
            cloudDock,
            tabDockRef.current.dockItems
          )
        )
      ) {
        setDockItems(cloudDock);
        const derivedVisible = cloudDock.flatMap((item) =>
          item.type === 'tool' ? item.toolType : item.folder.items
        );
        setVisibleTools(derivedVisible);
        if (
          !holdsUnsavedEdit('classroom_dock_items', cached.dockItems, cloudDock)
        ) {
          localStorage.setItem(
            'classroom_dock_items',
            JSON.stringify(cloudDock)
          );
          localStorage.setItem(
            'classroom_visible_tools',
            JSON.stringify(derivedVisible)
          );
        }
      }
      if (
        cloudLibrary !== null &&
        !editedOnSavedCopy(
          'spartboard_library_order',
          cached.libraryOrder,
          cloudLibrary,
          tabDockRef.current.libraryOrder
        )
      ) {
        setLibraryOrder(cloudLibrary);
        if (
          !holdsUnsavedEdit(
            'spartboard_library_order',
            cached.libraryOrder,
            cloudLibrary
          )
        ) {
          localStorage.setItem(
            'spartboard_library_order',
            JSON.stringify(cloudLibrary)
          );
        }
      }
      const cloudHidden =
        data && Array.isArray(data.hiddenTools) ? data.hiddenTools : null;
      if (
        cloudHidden !== null &&
        !editedOnSavedCopy(
          'spartboard_hidden_tools',
          cached.hiddenTools,
          cloudHidden,
          tabDockRef.current.hiddenTools
        )
      ) {
        setHiddenTools(cloudHidden);
        if (
          !holdsUnsavedEdit(
            'spartboard_hidden_tools',
            cached.hiddenTools,
            cloudHidden
          )
        ) {
          localStorage.setItem(
            'spartboard_hidden_tools',
            JSON.stringify(cloudHidden)
          );
        }
      }
      if (hasSavedDock(data)) {
        setIsDockInitialized(true);
        localStorage.setItem('classroom_dock_initialized', 'true');
      }
      localStorage.setItem('classroom_dock_cache_uid', user.uid);
      lastSavedDockDataRef.current = JSON.stringify({
        dockItems: cloudDock ?? null,
        libraryOrder: cloudLibrary ?? null,
        hiddenTools: cloudHidden ?? null,
      });
      succeeded = true;
      settle();
      setDockReadUid(user.uid);
    };
    const stopReading = readProfileUntilReachable(readDock, (err) => {
      console.error('[DashboardContext] Failed to hydrate dock state:', err);
      settle();
    });

    return () => {
      cancelled = true;
      stopReading();
      clearTimeout(hydrationTimer);
      if (!succeeded && dockHydratedForUidRef.current === user.uid) {
        dockHydratedForUidRef.current = null;
      }
    };
  }, [user, profileLoaded]);

  useEffect(() => {
    if (isAuthBypass || viewAsSuppressesBackgroundWrites()) return;
    if (!user || dockReadUid !== user.uid) return;
    if (!isDockInitialized) return;

    const serialized = JSON.stringify({ dockItems, libraryOrder, hiddenTools });
    if (serialized === lastSavedDockDataRef.current) return;

    if (dockPersistTimerRef.current !== null) {
      clearTimeout(dockPersistTimerRef.current);
    }
    const uid = user.uid;
    dockPersistTimerRef.current = setTimeout(() => {
      dockPersistTimerRef.current = null;
      const previouslySaved = lastSavedDockDataRef.current;
      lastSavedDockDataRef.current = serialized;
      const profileRef = doc(db, 'users', uid, 'userProfile', 'profile');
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
    dockReadUid,
    isDockInitialized,
    dockItems,
    libraryOrder,
    hiddenTools,
  ]);

  useEffect(() => {
    if (isAuthBypass || !user) return;
    const cachedUid = localStorage.getItem('classroom_dock_cache_uid');
    if (cachedUid !== null && cachedUid !== user.uid) {
      localStorage.removeItem('classroom_dock_items');
      localStorage.removeItem('classroom_visible_tools');
      localStorage.removeItem('classroom_dock_initialized');
      localStorage.removeItem('spartboard_library_order');
      localStorage.removeItem('spartboard_hidden_tools');
    }
    localStorage.setItem('classroom_dock_cache_uid', user.uid);
  }, [user]);

  const {
    rosters,
    fileOverridesFor,
    viewerRosterId,
    addRoster,
    updateRoster,
    deleteRoster,
    setViewerRoster,
    setAbsentStudents,
    appendRosterGroups,
  } = useRosters(user);

  const lastLocalUpdateAt = useRef<number>(0);
  const lastUpdateWasSettingsOnly = useRef<boolean>(false);
  const pendingImmediateWrite = useRef<boolean>(false);
  const pendingSaveCountRef = useRef<number>(0);
  const parkedBoardsRef = useRef(new Map<string, ParkedBoard>());
  const seenUpdatedAtsRef = useRef(new Map<string, number[]>());
  const seenCountsRef = useRef(new Map<string, number>());
  const resumedGenerationsRef = useRef<{
    anchor: number;
    generations: ReadonlySet<number>;
  }>({ anchor: -1, generations: new Set() });
  const piiDriveFileIdRef = useRef<Map<string, string>>(new Map());
  const dashboardPiiRef = useRef<Map<string, CachedPiiSupplement>>(new Map());
  const [piiRestoreNonce, setPiiRestoreNonce] = useState(0);
  const lunchNotesReadRef = useRef<Set<string>>(new Set());
  const lunchNotesKeptRef = useRef<Map<string, LunchNotesRead>>(new Map());
  const pendingPiiClearRef = useRef<Set<string>>(new Set());
  const piiNotOnDriveRef = useRef<Set<string>>(new Set());
  const selfWrittenUpdatedAtRef = useRef<Set<number>>(new Set());
  const rememberSelfWrite = useCallback((updatedAt: number) => {
    const seen = selfWrittenUpdatedAtRef.current;
    seen.add(updatedAt);
    while (seen.size > 20) seen.delete(seen.values().next().value as number);
  }, []);
  const locallyAddedWidgetIds = useRef<Set<string>>(new Set());
  const recentlySavedWidgetIds = useRef(new RecentlySavedWidgetIds());

  // Sync refs during render (safe — refs are mutable containers, not state)
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  activeIdRef.current = activeId;
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  dashboardsRef.current = dashboards;

  const deletedBoardIdsRef = useRef(new Set<string>());
  const deleteDashboardFirestore = useCallback(
    async (id: string) => {
      const board = dashboardsRef.current.find((d) => d.id === id);
      deletedBoardIdsRef.current.add(id);
      try {
        await deleteDashboardDoc(id);
      } catch (err) {
        deletedBoardIdsRef.current.delete(id);
        throw err;
      }
      if (!board || !user || isAuthBypass || isViewAsTab) {
        deletedBoardIdsRef.current.delete(id);
        return;
      }
      void endLiveSessionForDeletedBoard(
        user.uid,
        board,
        dashboardsRef.current.filter(
          (d) => !deletedBoardIdsRef.current.has(d.id)
        )
      ).finally(() => deletedBoardIdsRef.current.delete(id));
    },
    [deleteDashboardDoc, user]
  );

  const backupDashboardPIIToDrive = useCallback(
    async (board: Dashboard): Promise<void> => {
      let dashboard = board;
      let keepDriveFile = false;
      const lackingKey = driveService ? lackingLunchNotesKey(board) : null;
      if (driveService && lackingKey) {
        try {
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
        const clearPending = pendingPiiClearRef.current.has(dashboard.id);
        if (
          !clearPending &&
          (!cached || Object.keys(cached.supplement).length === 0)
        )
          return;
        dashboardPiiRef.current.delete(dashboard.id);
        const staleFileId = piiDriveFileIdRef.current.get(dashboard.id);
        if (!staleFileId) {
          pendingPiiClearRef.current.delete(dashboard.id);
          return;
        }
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
            piiDriveFileIdRef.current.delete(dashboard.id);
          } catch (e) {
            console.warn('[PII] Could not clear stale PII supplement:', e);
          }
        }
        return;
      }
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
        dashboardPiiRef.current.set(
          dashboard.id,
          stampPiiVersions(dashboard, pii)
        );
      } catch (e) {
        console.error('[PII] Failed to save PII supplement to Drive:', e);
        if (onlyQuizTeams) return keepQuizTeamsLocal();
        throw new Error(
          '[PII] Aborted dashboard save because PII supplement could not be saved to Drive',
          { cause: e }
        );
      }
    },
    [driveService]
  );

  const readWidgetPii = useCallback(
    async (
      widgetId: string,
      boardId: string
    ): Promise<Record<string, unknown> | null> => {
      if (!driveService) return null;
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
      options?: {
        skipDrive?: boolean;
        createOnly?: boolean;
        shouldWrite?: () => boolean;
      }
    ): Promise<number> => {
      if (isViewAsTab) return Date.now();
      if (options?.shouldWrite && !options.shouldWrite()) return 0;
      const dashboard = withoutTransient(withTourWidgets);
      let driveFileId = dashboard.driveFileId;
      const createOnly = options?.createOnly === true;
      const skipDrive = options?.skipDrive === true;

      if (!skipDrive && !createOnly && !isAdmin && driveService) {
        try {
          driveFileId ??= await driveService.exportDashboard(dashboard);
        } catch (e) {
          console.error('Failed to export to Drive during save:', e);
        }
      }

      if (options?.shouldWrite && !options.shouldWrite()) return 0;
      if (createOnly) {
        // No Drive work.
      } else if (skipDrive) {
        void backupDashboardPIIToDrive(dashboard).catch((e) =>
          console.error('[PII] Teardown PII backup failed:', e)
        );
      } else {
        await backupDashboardPIIToDrive(dashboard);
      }

      const scrubbed = scrubDashboardPII(dashboard);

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
  const saveDashboardRef = useRef(saveDashboard);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  saveDashboardRef.current = saveDashboard;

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
        if ((err as { code?: unknown } | null)?.code !== 'not-found') throw err;
        await saveDashboard(dashboard);
      }
    },
    [user?.uid, saveDashboard]
  );

  const restyledFirstBoard = useRef(false);
  const lastBuildingsKey = useRef<string | null>(null);
  const buildingsKey = selectedBuildings.join(',');
  const restyleFirstBoard = useEffectEvent(() => {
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
    async (withTourWidgets: Dashboard[], previous?: Dashboard[]) => {
      if (isViewAsTab) return;
      const dashboardsToSave = withTourWidgets.map(withoutTransient);
      const baselines = previous
        ? new Map(previous.map((d) => [d.id, saveBaselineOf(d)]))
        : undefined;
      await Promise.all(dashboardsToSave.map(backupDashboardPIIToDrive));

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

      if (!isAdmin && driveService) {
        void (async () => {
          for (const db of dashboardsToSave) {
            try {
              await driveService.exportDashboard(
                forDriveBackup(db, dashboardsRef.current)
              );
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

  const deletingBoardsRef = useRef(new Map<string, Dashboard>());
  const confirmedDeletesRef = useRef(new Set<string>());

  const handleDeleteDashboard = useCallback(
    async (id: string) => {
      const dashboard = dashboards.find((d) => d.id === id);
      const backupInUse = (board: Dashboard) =>
        sharesDriveBackup(
          board,
          [
            ...dashboardsRef.current,
            ...deletingBoardsRef.current.values(),
          ].filter((d) => !confirmedDeletesRef.current.has(d.id))
        );
      const removeBackup = async (board: Dashboard) => {
        if (isAdmin || !driveService || !board.driveFileId) return;
        if (backupInUse(board)) return;
        try {
          await driveService.deleteFile(board.driveFileId);
        } catch (e) {
          console.error('Failed to delete dashboard from Drive:', e);
        }
      };

      const shared = dashboard ? backupInUse(dashboard) : false;
      if (dashboard) deletingBoardsRef.current.set(id, dashboard);
      try {
        if (dashboard && !shared) await removeBackup(dashboard);
        await deleteDashboardFirestore(id);
        confirmedDeletesRef.current.add(id);
      } finally {
        deletingBoardsRef.current.delete(id);
      }
      if (dashboard && shared) await removeBackup(dashboard);
      piiDriveFileIdRef.current.delete(id);
    },
    [isAdmin, driveService, dashboards, deleteDashboardFirestore]
  );

  const warnMiniAppsTooLarge = useCallback(() => {
    addToast(miniAppsTooLargeMessage(), 'warning', undefined, {
      replaceKey: MINI_APPS_TOO_LARGE_TOAST_KEY,
      persist: true,
    });
  }, [addToast]);

  const fillMiniAppsForShare = useCallback(
    async (board: Dashboard, budgetBytes?: number) => {
      let tooLarge = false;
      const filled = await hydrateBoardMiniApps(
        board,
        user?.uid,
        budgetBytes,
        () => {
          tooLarge = true;
        }
      );
      return {
        filled,
        warnIfTooLarge: () => {
          if (tooLarge) warnMiniAppsTooLarge();
        },
      };
    },
    [user?.uid, warnMiniAppsTooLarge]
  );

  const handleShareDashboard = useCallback(
    async (
      withTourWidgets: Dashboard,
      intendedMode?: SharedBoardImportMode,
      plcId?: string
    ): Promise<string> => {
      const dashboard = withoutTransient(withTourWidgets);
      const staysLive =
        intendedMode === 'synced' || intendedMode === 'view-only';
      if (!plcId && !isAdmin && driveService && !staysLive) {
        try {
          const { driveFileId: _backupId, ...shareCopy } =
            scrubDashboardPII(dashboard);
          const { filled, warnIfTooLarge } =
            await fillMiniAppsForShare(shareCopy);
          const file = await uploadDriveAsset(driveService, {
            blob: new Blob([JSON.stringify(filled, null, 2)], {
              type: 'application/json',
            }),
            name: `${dashboard.name}.spart`,
            folder: 'Shared Boards',
            audience: 'domain',
            domain: userDomain,
          });
          warnIfTooLarge();
          return `drive-${file.id}`;
        } catch (e) {
          console.error('Drive sharing failed, falling back to Firestore:', e);
        }
      }

      const hostName = user?.displayName ?? user?.email ?? undefined;
      const { filled: scrubbedSeed, warnIfTooLarge } =
        await fillMiniAppsForShare(scrubDashboardPII(dashboard));
      const shareId = await shareDashboardFirestore(
        scrubbedSeed,
        intendedMode,
        hostName,
        plcId
      );
      warnIfTooLarge();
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
      setDashboards((prev) =>
        prev.map((d) => (d.id === dashboard.id ? tagged : d))
      );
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
      fillMiniAppsForShare,
      // NOTE: substitute-share handler below has its own dep list; this block
      // intentionally tracks `handleShareDashboard` deps only.
    ]
  );

  const handleShareSubstituteDashboard = useCallback(
    async (input: SubstituteShareInput): Promise<SubstituteShareResult> => {
      const hostName = user?.displayName ?? user?.email ?? undefined;
      const { filled: scrubbedSeed, warnIfTooLarge } =
        await fillMiniAppsForShare(
          scrubDashboardPII(input.dashboard),
          MAX_HYDRATED_BOARD_BYTES / 2
        );

      const subEmails = input.subEmails ?? [];
      const shared = input.sharedRosters ?? [];
      const reservedShareId = doc(collection(db, 'shared_boards')).id;
      const { sharedRosters, driveGrants, failedPairs } =
        subEmails.length > 0
          ? await shareSubShareRosterCopies({
              drive: driveService,
              shareId: reservedShareId,
              shared,
              rosters,
              emails: subEmails,
              scope: 'shareSubstituteDashboard',
            })
          : { sharedRosters: [], driveGrants: [], failedPairs: [] };

      const shareId = await shareSubstituteDashboardFirestore({
        shareId: reservedShareId,
        dashboard: scrubbedSeed,
        expiresAt: input.expiresAt,
        buildingId: input.buildingId,
        subEmails: input.subEmails,
        driveGrants: driveGrants.length > 0 ? driveGrants : undefined,
        sharedRosters: grantedRosters(sharedRosters, driveGrants),
        hostDisplayName: hostName,
      });
      warnIfTooLarge();

      const attempted = subEmails.length * shared.length;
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
    [
      shareSubstituteDashboardFirestore,
      driveService,
      user,
      fillMiniAppsForShare,
      rosters,
    ]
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

  const rebaselineForSwitch = useCallback(
    (
      active: Dashboard,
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
      baselineGenerationRef.current++;
      resumedGenerationsRef.current = {
        anchor: returning ? baselineGenerationRef.current : -1,
        generations: returning?.generations ?? new Set(),
      };
      return heldCopy ? 'adopted' : returning ? 'resumed' : 'fresh';
    },
    [hasDeferredSave]
  );

  const ensureFirstBoard = useEffectEvent(() => {
    if (
      !user ||
      emptyBoardsUidRef.current !== user.uid ||
      emptyBoardsUnconfirmedRef.current ||
      migrated ||
      !roleResolved ||
      isStudentRole ||
      roleId === 'student'
    )
      return;
    const { uid } = user;
    const defaultDb: Dashboard = {
      id: firstBoardId(uid),
      name: FIRST_BOARD_NAME,
      background: DEFAULT_BOARD_BACKGROUND,
      settings: { backgroundFromApp: true },
      widgets: [],
      createdAt: Date.now(),
    };
    if (isViewAsTab) {
      viewAsPlaceholderBoardRef.current ??= defaultDb;
      setDashboards([viewAsPlaceholderBoardRef.current]);
      updateActiveId(viewAsPlaceholderBoardRef.current.id);
      return;
    }
    if (defaultBoardStartedForUidRef.current === uid) return;
    defaultBoardStartedForUidRef.current = uid;
    void saveDashboardRef
      .current(defaultDb, undefined, { createOnly: true })
      .then((savedAt) => {
        if (savedAt === 0) return;
        const created = user.metadata.creationTime;
        void markFirstRun(uid, created ? Date.parse(created) : null);
        addToast('Welcome! Board created');
      })
      .catch((err) => {
        console.error(err);
        if (defaultBoardStartedForUidRef.current === uid)
          defaultBoardStartedForUidRef.current = null;
        if (userUidRef.current !== uid || navigator.onLine) return;
        firstBoardOnlineRetryRef.current?.();
        const retry = () => {
          firstBoardOnlineRetryRef.current = null;
          setFirstBoardRetryCount((n) => n + 1);
        };
        window.addEventListener('online', retry, { once: true });
        firstBoardOnlineRetryRef.current = () => {
          window.removeEventListener('online', retry);
          firstBoardOnlineRetryRef.current = null;
        };
      });
  });

  const isRoleResolved = useEffectEvent(() => roleResolved);

  const relistenBoardsAfterRole = useEffectEvent(() => {
    if (!user || !roleResolved) return;
    const listenFailed = boardsListenFailedUidRef.current === user.uid;
    const emptyUnconfirmed =
      emptyBoardsUidRef.current === user.uid &&
      emptyBoardsUnconfirmedRef.current;
    if (!listenFailed && !emptyUnconfirmed) return;
    boardsListenFailedUidRef.current = null;
    emptyBoardsUidRef.current = null;
    setBoardsRelistenCount((n) => n + 1);
  });

  useEffect(() => {
    userUidRef.current = user?.uid;
    emptyBoardsUidRef.current = null;
    boardsListenFailedUidRef.current = null;
    if (!user) {
      defaultBoardStartedForUidRef.current = null;
      firstBoardOnlineRetryRef.current?.();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state synced from an external system or reset on open
      setLoading(false);
      return;
    }

    setLoading(true);

    const roleWasResolvedAtStart = isRoleResolved();
    let receivedSnapshot = false;
    const unsubscribe = subscribeToDashboards(
      (updatedDashboards, hasPendingWrites, pendingDashboardIds, fromCache) => {
        receivedSnapshot = true;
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
        const activeUnsavedWidgetIds =
          lastSavedDashboardIdRef.current === activeIdRef.current
            ? unsavedConfigWidgetIds(
                dashboardsRef.current.find((d) => d.id === activeIdRef.current),
                lastSavedFieldsRef.current.widgets
              )
            : new Set<string>();
        const migratedDashboards = sortedDashboards.map((db) => {
          const collectionsMigrated = migrateBoardForCollections(db);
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
              continue;
            } else {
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

        if (staleSupplementBoardIds.has(activeIdRef.current ?? '')) {
          lastPiiRestoredIdRef.current = null;
          setPiiRestoreNonce((n) => n + 1);
        }

        if (updatedDashboards.length > 0)
          defaultBoardStartedForUidRef.current = null;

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

        for (const db of migratedDashboards) {
          const local = dashboardsRef.current.find((d) => d.id === db.id);
          if (local)
            recentlySavedWidgetIds.current.forgetRemovedElsewhere(
              db.id,
              db.widgets,
              local.widgets
            );
        }

        const currentActive = dashboardsRef.current.find(
          (p) => p.id === activeIdRef.current
        );

        if (
          currentActive &&
          (lastSavedDataRef.current === '' ||
            currentActive.id !== lastSavedDashboardIdRef.current)
        ) {
          rebaselineForSwitch(currentActive);
        }

        const now = Date.now();
        const isRecentlyUpdatedLocally = now - lastLocalUpdateAt.current < 2500;

        const hasUnsavedLocalChanges =
          currentActive &&
          lastSavedDataRef.current !== '' &&
          serializeDashboard(currentActive) !== lastSavedDataRef.current;

        const serverActive = migratedDashboards.find(
          (d) => d.id === activeIdRef.current
        );

        const isSelfEcho =
          serverActive?.updatedAt !== undefined &&
          selfWrittenUpdatedAtRef.current.has(serverActive.updatedAt);

        const activeHasDeferredSave =
          !!activeIdRef.current &&
          hasDeferredSave?.(activeIdRef.current) === true;

        let newDashboards: Dashboard[];

        if (isViewAsTab) {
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
              if (hasPendingWrites || activeHasDeferredSave) {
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
              const annotationOverlayChangedLocally =
                serializeAnnotationOverlay(currentActive) !==
                lastSavedFieldsRef.current.annotationOverlay;

              const untargetedDashboardFieldOverrides: Partial<Dashboard> = {};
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

              const serverIds = new Set(db.widgets.map((w) => w.id));
              for (const sid of serverIds) {
                locallyAddedWidgetIds.current.delete(sid);
              }

              const localOnlyWidgets = currentActive.widgets.filter(
                (w) =>
                  !serverIds.has(w.id) &&
                  locallyAddedWidgetIds.current.has(w.id)
              );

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
                annotationOverlay: annotationOverlayChangedLocally
                  ? {
                      ...currentActive.annotationOverlay,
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

        newDashboards = newDashboards.map((db) => {
          if (db.id === activeIdRef.current) return db;
          const parked = parkedBoardsRef.current.get(db.id);
          if (!parked && !hasDeferredSave?.(db.id)) return db;
          if (parked) parked.serverCopy = db;
          return dashboardsRef.current.find((d) => d.id === db.id) ?? db;
        });

        const nextActive = newDashboards.find(
          (d) => d.id === activeIdRef.current
        );
        if (
          nextActive &&
          currentActive &&
          nextActive !== currentActive &&
          widgetHistorySignature(nextActive.widgets) !==
            widgetHistorySignature(currentActive.widgets)
        ) {
          widgetHistoryRef.current.delete(nextActive.id);
        }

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

        const activeOnServer = newDashboards.find(
          (d) => d.id === activeIdRef.current
        );
        if (activeOnServer?.libraryOrder) {
          setLibraryOrder(activeOnServer.libraryOrder);
        }

        if (migratedDashboards.length > 0 && !activeIdRef.current) {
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

        emptyBoardsUidRef.current =
          updatedDashboards.length === 0 ? user.uid : null;
        emptyBoardsUnconfirmedRef.current = fromCache === true;
        ensureFirstBoard();

        setLoading(false);
      },
      () => {
        emptyBoardsUidRef.current = null;
        if (roleWasResolvedAtStart) return;
        if (receivedSnapshot && isRoleResolved()) return;
        boardsListenFailedUidRef.current = user.uid;
        relistenBoardsAfterRole();
      }
    );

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
    boardsRelistenCount,
  ]);

  useEffect(() => {
    relistenBoardsAfterRole();
    ensureFirstBoard();
  }, [roleId, isStudentRole, roleResolved, firstBoardRetryCount]);

  useEffect(() => {
    if (initialBoardSelectedRef.current) return;
    if (!profileLoaded) return;
    if (loading) return;
    if (dashboards.length === 0) return;
    if (activeIdRef.current) {
      initialBoardSelectedRef.current = true;
      return;
    }
    const initial = pickInitialBoard(
      dashboards,
      lastActiveCollectionId,
      lastBoardIdByCollection,
      collections
    );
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

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const oldestUnsavedEditAtRef = useRef<number | null>(null);
  const saveFailureCountRef = useRef(0);
  const saveRetryAtRef = useRef(0);
  const [saveRetryNonce, setSaveRetryNonce] = useState(0);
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
  const auxTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const lastSavedDataRef = useRef<string>('');
  const lastWidgetCountRef = useRef<number>(0);
  const lastSavedDashboardIdRef = useRef<string | null>(null);
  const lastSavedFieldsRef = useRef<SavedFields>({
    widgets: '',
    background: '',
    name: '',
    libraryOrder: '',
    settings: '',
    annotationOverlay: '',
    dashboardFields: {},
  });
  const baselineGenerationRef = useRef(0);
  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const chainedSavesInFlightRef = useRef(0);
  const buildSaveBaseline = useCallback(
    (dashboardId: string): SaveBaseline | undefined => {
      if (lastSavedDashboardIdRef.current === dashboardId)
        return saveBaselineFromFields(lastSavedFieldsRef.current);
      const parked = parkedBoardsRef.current.get(dashboardId);
      return parked ? saveBaselineFromFields(parked.fields) : undefined;
    },
    []
  );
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
  const chainSave = useCallback(<T,>(save: () => Promise<T>): Promise<T> => {
    chainedSavesInFlightRef.current++;
    const previous = saveChainRef.current.catch(() => undefined);
    let chainTimer: ReturnType<typeof setTimeout> | undefined;
    const write = Promise.race([
      previous,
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
    const auxTimers = auxTimersRef.current;

    if (!user || loading || !activeId) return;

    const active = dashboards.find((d) => d.id === activeId);
    if (!active) return;

    const currentData = serializeDashboard(active);

    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    const isDashboardSwitch =
      lastSavedDashboardIdRef.current !== null &&
      lastSavedDashboardIdRef.current !== active.id;
    if (lastSavedDataRef.current === '' || isDashboardSwitch) {
      const switched = rebaselineForSwitch(active, true);
      if (switched === 'adopted') return;
      const resumedParkedBoard = switched === 'resumed';
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastWidgetCountRef.current = resumedParkedBoard
        ? (saveBaselineFromFields(lastSavedFieldsRef.current)?.widgets.length ??
          0)
        : active.widgets.filter(isSavedWidget).length;
      oldestUnsavedEditAtRef.current = null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the save-retry toast for the board just left
      clearSaveRetry();
    }
    for (const [parkedId, entry] of parkedBoardsRef.current) {
      if (entry.flush === 'idle') flushParkedBoard(parkedId);
    }

    if (currentData === lastSavedDataRef.current) {
      oldestUnsavedEditAtRef.current = null;
      clearSaveRetry();
      if (pendingSaveCountRef.current === 0) {
        setIsSaving(false);
      }
      return;
    }

    const isStructuralChange =
      active.widgets.filter(isSavedWidget).length !==
      lastWidgetCountRef.current;
    const isInkOnlyChange =
      serializeWithoutInk(currentData) ===
      serializeWithoutInk(lastSavedDataRef.current);
    const baseDebounceMs = pendingImmediateWrite.current
      ? 0
      : isStructuralChange
        ? 200
        : lastUpdateWasSettingsOnly.current
          ? 100
          : isInkOnlyChange
            ? 2500
            : 800;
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
      saveRetryAtRef.current - Date.now()
    );
    pendingImmediateWrite.current = false;

    const showSavingTimer = setTimeout(() => setIsSaving(true), 0);
    auxTimers.add(showSavingTimer);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      oldestUnsavedEditAtRef.current = null;
      lastUpdateWasSettingsOnly.current = false;
      const savedData = currentData;
      const savedFields = {
        widgets: JSON.stringify(active.widgets.filter(isSavedWidget)),
        background: active.background,
        name: active.name,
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
      const write = chainSave(() => {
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
          advanceSavedBaseline(
            active.id,
            savedData,
            savedFields,
            baselineGenerationAtSave,
            writtenAt
          );
          clearSaveRetry();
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
          oldestUnsavedEditAtRef.current ??= Date.now();
          if (pendingSaveCountRef.current === 0) {
            setIsSaving(false);
          }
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

  const lastExportedDataRef = useRef<string>('');
  const driveSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingExportDataRef = useRef<string | null>(null);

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
        .exportDashboard(forDriveBackup(withoutTransient(active), dashboards))
        .then((newFileId) => {
          lastExportedDataRef.current = currentData;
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
          console.error('[Drive Sync] Background export failed:', err);
        });
    }, 5000);
  }, [user, isAdmin, driveService, dashboards, activeId, loading]);

  const lastPiiRestoredIdRef = useRef<string | null>(null);

  useDriveReconnected(() => {
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastPiiRestoredIdRef.current = null;
  });

  useEffect(() => {
    if (!driveService || !activeId || loading) return;
    if (lastPiiRestoredIdRef.current === activeId) return;
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastPiiRestoredIdRef.current = activeId;

    const currentId = activeId;

    void findPiiFile(driveService, currentId)
      .then(async (piiFile) => {
        if (!piiFile) {
          piiDriveFileIdRef.current.delete(currentId);
          dashboardPiiRef.current.delete(currentId);
          return;
        }
        piiDriveFileIdRef.current.set(currentId, piiFile.id);
        const blob = await driveService.downloadFile(piiFile.id);
        const text = await blob.text();
        const pii = JSON.parse(text) as ReturnType<typeof extractDashboardPII>;
        if (Object.keys(pii).length === 0) {
          dashboardPiiRef.current.delete(currentId);
          return;
        }

        const current = dashboardsRef.current.find((d) => d.id === currentId);
        const unsaved =
          lastSavedDashboardIdRef.current === currentId
            ? unsavedPiiWidgetIds(current, lastSavedFieldsRef.current.widgets)
            : new Set<string>();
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
        const isNotFound = err instanceof Error && err.message.includes('404');
        if (isNotFound) {
          piiDriveFileIdRef.current.delete(currentId);
          return;
        }
        console.warn('[PII Restore] Could not load supplement:', err);
      });
    // piiRestoreNonce re-runs this when the snapshot handler dropped a stale
    // supplement entry; the latch above is cleared alongside the bump.
  }, [activeId, loading, driveService, piiRestoreNonce]);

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

  useEffect(() => {
    const flushPendingSave = (mode: 'teardown' | 'hidden') => {
      if (user && !loading) {
        for (const [parkedId, entry] of parkedBoardsRef.current) {
          const board = dashboardsRef.current.find((d) => d.id === parkedId);
          if (!board || serializeDashboard(board) === entry.data) continue;
          if (mode === 'teardown') {
            const data = serializeDashboard(board);
            if (entry.teardownData === data) continue;
            entry.teardownData = data;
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
      if (
        oldestUnsavedEditAtRef.current === null ||
        !user ||
        loading ||
        !activeId
      )
        return;
      const active = dashboards.find((d) => d.id === activeId);
      if (!active) return;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      oldestUnsavedEditAtRef.current = null;
      const onFailed = (err: unknown) => {
        console.error('Flush save failed:', err);
        oldestUnsavedEditAtRef.current ??= Date.now();
      };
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

      setDockItems((prev) => {
        const exists = prev.some(
          (item) =>
            (item.type === 'tool' && item.toolType === type) ||
            (item.type === 'folder' && item.folder.items.includes(type))
        );
        let next: DockItem[];

        if (exists) {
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

  const applySavedDock = useCallback(
    (items: DockItem[]) => {
      reorderDockItems(items);
      const tools = items.flatMap((item) =>
        item.type === 'tool' ? item.toolType : item.folder.items
      );
      setVisibleTools(tools);
      localStorage.setItem('classroom_visible_tools', JSON.stringify(tools));
      setIsDockInitialized(true);
      localStorage.setItem('classroom_dock_initialized', 'true');
      if (dockBaselineRef.current) {
        dockBaselineRef.current.dockItems = JSON.stringify(items);
      }
    },
    [reorderDockItems]
  );

  const processingRef = useRef<string | null>(null);

  const [pendingShareImport, setPendingShareImport] =
    useState<PendingShareImport | null>(null);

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

        const driveBacked = currentShareId.startsWith('drive-');
        const sharedSnap = sharedDb as SharedBoardSnapshot | null;
        const docIntendedMode = sharedSnap?.intendedMode;
        const importableMode: SharedBoardImportMode | undefined =
          docIntendedMode && docIntendedMode !== 'substitute'
            ? docIntendedMode
            : undefined;
        const intendedMode: SharedBoardImportMode | undefined = driveBacked
          ? 'copy'
          : importableMode;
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

      if (pending.hostChecking && mode !== 'copy') return;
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

  const lastMirroredRef = useRef<Map<string, string>>(new Map());
  const refusedMirrorRef = useRef<Map<string, string>>(new Map());
  const pendingMirrorRef = useRef<Map<string, string>>(new Map());
  const linkedMirrorShareIdsRef = useRef<Set<string>>(new Set());
  const mountInkBaselineRef = useRef<Map<string, DrawableObject[]>>(new Map());
  const linkedTreeIds = useMemo(
    () => linkedTreeCollectionIds(collections),
    [collections]
  );
  const linkedTreeIdsRef = useRef(linkedTreeIds);
  useLayoutEffect(() => {
    linkedTreeIdsRef.current = linkedTreeIds;
  });
  const sharedSnapshotSeenRef = useRef<Set<string>>(new Set());
  const sharedBaselineRef = useRef<Map<string, SharedBoardBaseline>>(new Map());
  const sharedSnapshotGenRef = useRef<Map<string, number>>(new Map());

  const mirrorTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  useEffect(() => {
    if (!user) return;

    const liveShareIds = new Set<string>();
    const linkedShareIds = new Set<string>();

    dashboards.forEach((d) => {
      if (d.linkedShareId) linkedShareIds.add(d.linkedShareId);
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
      if (
        linkedTreeIds.has(d.collectionId ?? '') &&
        (d.id !== activeIdRef.current ||
          !sharedSnapshotSeenRef.current.has(shareId))
      ) {
        return;
      }

      const scrubbed = withoutUseStamps(scrubDashboardPII(withoutTransient(d)));

      const payload = serializeForShare(scrubbed);
      const existing = mirrorTimersRef.current.get(shareId);
      const pendingPayload = pendingMirrorRef.current.get(shareId);
      if (
        (lastMirroredRef.current.get(shareId) === payload &&
          (pendingPayload === undefined || pendingPayload === payload)) ||
        pendingMirrorRef.current.get(shareId) === payload ||
        refusedMirrorRef.current.get(shareId) === payload
      ) {
        if (existing) {
          clearTimeout(existing);
          mirrorTimersRef.current.delete(shareId);
        }
        return;
      }
      if (existing) clearTimeout(existing);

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
            if (
              linkedMirrorShareIdsRef.current.has(shareId) &&
              sharedSnapshotGenRef.current.get(shareId) === gen
            ) {
              lastMirroredRef.current.set(shareId, payload);
            }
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
            if ((err as { code?: string }).code === 'permission-denied') {
              refusedMirrorRef.current.set(shareId, payload);
            }
          });
      }, 500);
      mirrorTimersRef.current.set(shareId, timer);
    });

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

  useEffect(() => {
    const timers = mirrorTimersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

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

  const closedShareIdsRef = useRef(new Set<string>());
  const recordedHostBoardIdsRef = useRef(new Set<string>());
  const retryHostCheckRef = useRef(new Map<string, () => void>());
  const savingHostBoardRef = useRef(new Map<string, string | null>());

  const linkedShareHandlersRef = useRef<{
    closeWallsToEndedShare: (shareId: string, host?: string) => void;
    recordShareHost: (board: Dashboard, hostUid: string) => void;
    recordHostBoard: (board: Dashboard, hostBoardId: string | null) => void;
  }>({
    closeWallsToEndedShare: () => undefined,
    recordShareHost: () => undefined,
    recordHostBoard: () => undefined,
  });

  const closeWallsToEndedShare = (
    shareId: string,
    recordedHost: string | undefined
  ) => {
    if (isAuthBypass || !user) return;
    if (closedShareIdsRef.current.has(shareId)) return;
    closedShareIdsRef.current.add(shareId);
    const uid = user.uid;
    void (async () => {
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

  const recordHostBoard = (board: Dashboard, hostBoardId: string | null) => {
    if (
      board.linkedShareRole === 'owner' ||
      board.linkedShareHostDashboardId === hostBoardId
    )
      return;
    const patch = { linkedShareHostDashboardId: hostBoardId };
    setDashboards((prev) =>
      prev.map((x) => (x.id === board.id ? { ...x, ...patch } : x))
    );
    const saving = savingHostBoardRef.current;
    if (saving.get(board.id) === hostBoardId) return;
    saving.set(board.id, hostBoardId);
    void updateDashboardFields({ ...board, ...patch }, patch)
      .catch((err: unknown) => {
        logError('DashboardContext.recordHostBoard', err, {
          dashboardId: board.id,
        });
      })
      .finally(() => {
        if (saving.get(board.id) === hostBoardId) saving.delete(board.id);
      });
  };

  useLayoutEffect(() => {
    linkedShareHandlersRef.current = {
      closeWallsToEndedShare,
      recordShareHost,
      recordHostBoard,
    };
  });

  const subscribeLinkedBoard = useCallback(
    (d: Dashboard): (() => void) => {
      if (!user) return () => undefined;
      const dashboardId = d.id;
      const shareId = d.linkedShareId;
      if (!shareId) return () => undefined;

      if (!mountInkBaselineRef.current.has(shareId)) {
        mountInkBaselineRef.current.set(
          shareId,
          d.annotationOverlay?.objects ?? []
        );
      }

      let latest: SharedBoardSnapshot | null = null;
      let endChecking = false;
      let hostChecking = false;
      let verifiedHost: string | undefined;
      let recreated = false;
      let legacyChecking = false;
      let legacyTries = 0;
      let legacyTimer: ReturnType<typeof setTimeout> | undefined;
      let disposed = false;
      let relistenTimer: ReturnType<typeof setTimeout> | undefined;
      let relistens = 0;
      let unsubscribe: () => void = () => undefined;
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
        const hostChanged =
          !!remote &&
          (recreated ||
            (!!recordedHost && remote.linkedShareHostUid !== recordedHost));
        if (!remote || hostChanged) {
          if (!known?.linkedShareEnded) {
            linkedShareHandlersRef.current.closeWallsToEndedShare(
              shareId,
              recordedHost
            );
          }
          const local = dashboardsRef.current.find((x) => x.id === dashboardId);
          const inSharedCollection = linkedTreeIdsRef.current.has(
            local?.collectionId ?? ''
          );
          if (local?.linkedShareRole === 'viewer' && !inSharedCollection) {
            const hostName = local.linkedShareHostName;
            if (activeIdRef.current === dashboardId) {
              const next = dashboardsRef.current.find(
                (x) => x.id !== dashboardId
              );
              updateActiveId(next ? next.id : null);
            }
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

        const remoteHost = remote.linkedShareHostUid;
        const hostBoardId = shareHostBoardId(remote);
        const hostIsKnown =
          !!recordedHost || remoteHost === user.uid || isAuthBypass;
        if (known && (hostIsKnown || hostBoardId === null)) {
          linkedShareHandlersRef.current.recordHostBoard(known, hostBoardId);
        }
        if (known && !recordedHost && !known.linkedShareEnded) {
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
                legacyTries = 0;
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

        const hasBaseline = lastMirroredRef.current.has(shareId);
        setDashboards((prev) => {
          const x = prev.find((b) => b.id === dashboardId);
          if (!x) return prev;
          const { vpW, vpH } = getCurrentViewport();
          const hydrate = (widgets: WidgetData[]): WidgetData[] =>
            hydrateDashboardForViewport({ ...x, widgets }, vpW, vpH).widgets;
          const remoteWidgets = remote.widgets
            ? hydrate(remote.widgets)
            : x.widgets;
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
          const widgetsChanged =
            widgetMirrorSignature(widgets) !== widgetMirrorSignature(x.widgets);
          if (widgetsChanged) widgetHistoryRef.current.delete(dashboardId);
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
            annotationOverlay: remote.annotationOverlay
              ? {
                  ...remote.annotationOverlay,
                  canvasWidth:
                    remote.annotationOverlay.canvasWidth ??
                    x.annotationOverlay?.canvasWidth,
                  canvasHeight:
                    remote.annotationOverlay.canvasHeight ??
                    x.annotationOverlay?.canvasHeight,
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
      const retryHostCheck = () => {
        if (legacyTries === 0 || legacyChecking) return;
        clearTimeout(legacyTimer);
        legacyTimer = undefined;
        legacyTries = 0;
        rerun();
      };
      const retries = retryHostCheckRef.current;
      retries.set(dashboardId, retryHostCheck);
      window.addEventListener('online', retryHostCheck);
      listen();
      return () => {
        disposed = true;
        window.removeEventListener('online', retryHostCheck);
        if (retries.get(dashboardId) === retryHostCheck) {
          retries.delete(dashboardId);
        }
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

  useEffect(() => {
    if (activeId) retryHostCheckRef.current.get(activeId)?.();
  }, [activeId]);

  const sharedCanvasOn = !!canAccessFeature?.('drawing-shared-canvas');
  const keepDrawingsOf = useCallback(
    async (board: Dashboard): Promise<void> => {
      if (!sharedCanvasOn || !user || isAuthBypass || isViewAsTab) return;
      await keepOwnDrawings(db, user.uid, board);
    },
    [sharedCanvasOn, user]
  );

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
          await keepDrawingsOf(target);
          await leaveSharedBoard(shareId);
        }
      } catch (err) {
        console.error('Failed to tear down share:', err);
        addToast('Failed to stop sharing', 'error');
        return;
      }

      if (user) {
        closedShareIdsRef.current.add(shareId);
        void closeWallsToBoard(user.uid, shareId, new Set()).catch((err) => {
          console.error('Failed to close walls to the left board:', err);
        });
      }

      if (isViewer) {
        if (activeIdRef.current === dashboardId) {
          const next = dashboardsRef.current.find((x) => x.id !== dashboardId);
          updateActiveId(next ? next.id : null);
        }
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

      const detached: Dashboard = {
        ...target,
        linkedShareId: undefined,
        linkedShareRole: undefined,
        linkedShareHostName: undefined,
        linkedShareHostUid: undefined,
        linkedShareHostDashboardId: undefined,
        linkedShareEnded: undefined,
      };
      setDashboards((prev) =>
        prev.map((d) => (d.id === dashboardId ? detached : d))
      );
      try {
        await updateDashboardFields(detached, {
          linkedShareId: deleteField(),
          linkedShareRole: deleteField(),
          linkedShareHostName: deleteField(),
          linkedShareHostUid: deleteField(),
          linkedShareHostDashboardId: deleteField(),
          linkedShareEnded: deleteField(),
        });
      } catch (err) {
        console.error('Failed to persist detached share state:', err);
      }
      addToast(isOwner ? 'Stopped sharing' : 'Left shared board', 'success');
    },
    [
      stopSharingBoard,
      keepDrawingsOf,
      leaveSharedBoard,
      updateDashboardFields,
      addToast,
      deleteDashboardFirestore,
      updateActiveId,
      user,
    ]
  );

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

  const moveItemOutOfFolder = useCallback(
    (folderId: string, type: WidgetType | InternalToolType, index: number) => {
      setDockItems((prev) => {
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

      const collectionId = options?.collectionId ?? null;

      const newDb: Dashboard = data
        ? {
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

      confirmedDeletesRef.current.delete(newDb.id);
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
        onMiniAppsTooLarge: warnMiniAppsTooLarge,
      });
    },
    [user, sharedCollectionApi, warnMiniAppsTooLarge]
  );

  const shareLinkedCollection = useCallback(
    async (input: ShareLinkedCollectionInput): Promise<string> => {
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
      const linkId = crypto.randomUUID();
      const hostName = user.displayName ?? user.email ?? undefined;
      const shareIdByBoard = new Map<string, string>();
      const miniAppWarnings: (() => void)[] = [];
      const results = await Promise.allSettled(
        input.boards.map(async (board) => {
          const { filled, warnIfTooLarge } = await fillMiniAppsForShare(
            scrubDashboardPII(withoutTransient(board))
          );
          const shareId = await shareDashboardFirestore(
            filled,
            input.mode,
            hostName,
            undefined,
            linkId,
            linkedBoardShareId(linkId, board.id)
          );
          shareIdByBoard.set(board.id, shareId);
          miniAppWarnings.push(warnIfTooLarge);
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
        miniAppWarnings.forEach((warn) => warn());
      } catch (err) {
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
      fillMiniAppsForShare,
    ]
  );

  const shareSubstituteCollection = useCallback(
    async (
      input: CollectionSubstituteShareInput &
        SubShareTree &
        ShareSubstituteCollectionInput
    ): Promise<string> => {
      if (!user) throw new Error('Not authenticated');
      const warn = subShareWarner(input.onWarnings, addToast);

      const subEmails = input.subEmails ?? [];
      const fileIds = (input.sharedRosters ?? []).map((r) => r.driveFileId);
      let failedPairs: Array<{ email: string; fileId: string }> = [];
      const rosterCopies: SubShareRosterCopyWriter = async (id) => {
        const copies = await shareSubShareRosterCopies({
          drive: driveService,
          shareId: id,
          shared: input.sharedRosters ?? [],
          rosters,
          emails: subEmails,
          scope: 'shareSubstituteCollection',
        });
        failedPairs = copies.failedPairs;
        return copies;
      };

      const namesOutcome = {
        attempted: false,
        missed: [] as string[],
        unread: [] as string[],
      };
      const shareId = await sharedCollectionApi.shareSubstituteCollection({
        ...input,
        hostUid: user.uid,
        hostDisplayName: user.displayName,
        sharedRosters: subEmails.length > 0 ? input.sharedRosters : [],
        ...(subEmails.length > 0 && fileIds.length > 0 ? { rosterCopies } : {}),
        rosterSupports: subShareRosterSupports(
          rosters,
          subEmails.length > 0 ? (input.sharedRosters ?? []) : [],
          fileOverridesFor,
          Date.now()
        ),
        onMiniAppsTooLarge: warnMiniAppsTooLarge,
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

      if (namesOutcome.attempted && namesOutcome.missed.length > 0) {
        warn(
          'Share created, but the student names on these boards could not be shared with every sub. Reconnect Google Drive and update the share.',
          'warning'
        );
      }

      if (failedPairs.length > 0) {
        const missedEmails = Array.from(
          new Set(failedPairs.map((p) => p.email))
        );
        warn(
          `Share created. These subs can't open the class list: ${missedEmails.join(
            ', '
          )}. Reconnect Google Drive. Then update the share.`,
          'error'
        );
      } else if (subEmails.length > 0 && fileIds.length === 0) {
        warn(
          'Share created without a class list. Check Classes to include. Then update the share.',
          'warning'
        );
      }

      warn.flush();
      return shareId;
    },
    [
      user,
      sharedCollectionApi,
      driveService,
      addToast,
      warnMiniAppsTooLarge,
      rosters,
      fileOverridesFor,
    ]
  );

  const updateSubstituteCollectionShare = useCallback(
    async (
      input: SubShareTree & UpdateSubstituteCollectionShareInput
    ): Promise<void> => {
      if (!user) throw new Error('Not authenticated');
      const warn = subShareWarner(input.onWarnings, addToast);
      const subEmails = input.subEmails ?? [];
      let failedPairs: Array<{ email: string; fileId: string }> = [];
      const rosterCopies: SubShareRosterCopyWriter = async (id, existing) => {
        const copies = await shareSubShareRosterCopies({
          drive: driveService,
          shareId: id,
          shared: input.sharedRosters ?? [],
          rosters,
          existing,
          emails: subEmails,
          scope: 'updateSubstituteCollectionShare',
        });
        failedPairs = copies.failedPairs;
        return copies;
      };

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
        ...(subEmails.length > 0 ? { rosterCopies } : {}),
        ...(clearedEverySub
          ? { sharedRosters: [], rosterSupports: null }
          : input.sharedRosters
            ? {
                sharedRosters: input.sharedRosters,
                rosterSupports: subShareRosterSupports(
                  rosters,
                  input.sharedRosters,
                  fileOverridesFor,
                  Date.now()
                ),
              }
            : {}),
        onMiniAppsTooLarge: warnMiniAppsTooLarge,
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
    [
      user,
      sharedCollectionApi,
      driveService,
      addToast,
      warnMiniAppsTooLarge,
      rosters,
      fileOverridesFor,
    ]
  );

  const extendSubstituteCollectionShare = useCallback(
    async (shareId: string, expiresAt: number): Promise<void> => {
      await sharedCollectionApi.extendSubstituteShare(shareId, expiresAt);
    },
    [sharedCollectionApi]
  );

  const endSubstituteCollectionShare = useCallback(
    async (shareId: string): Promise<void> => {
      if (!user) throw new Error('Not authenticated');
      await sharedCollectionApi.expireSubstituteShare(shareId);
      if (!driveService) return;
      try {
        await reconcileExpiredSubShares(user.uid, driveService, user.email);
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
      if (boards.length < meta.boardIds.length) {
        const missing = meta.boardIds.length - boards.length;
        addToast(
          `${missing.toString()} board(s) couldn't be loaded — importing the rest`,
          'error'
        );
        // Continue with the partial set; warning is surfaced above.
      }

      try {
        const newCollectionId = await collectionsApi.createCollection(
          meta.collection.name,
          null
        );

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

        const baseOrder = dashboards.reduce(
          (max, d) => Math.max(max, d.order ?? 0),
          0
        );

        const importResults = await Promise.allSettled(
          boards.map((b, idx) =>
            createNewDashboard(
              `${b.name} (Imported)`,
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

        if (succeeded === 0) {
          try {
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

  const deleteDashboardRaw = useCallback(
    async (id: string): Promise<boolean> => {
      if (!user) {
        addToast('Must be signed in to delete', 'error');
        return false;
      }

      try {
        await handleDeleteDashboard(id);
        if (activeIdRef.current === id) {
          const filtered = dashboardsRef.current.filter((d) => d.id !== id);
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
    [user, handleDeleteDashboard, addToast, updateActiveId]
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

      const duplicated: Dashboard = {
        ...withOwnNextUpSessions(
          sanitizeBoardSnapshot(structuredClone(dashboard))
        ),
        id: crypto.randomUUID(),
        name: suggestDuplicateTitle(dashboard.name),
        collectionId: dashboard.collectionId,
        isDefault: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order: maxOrder + 1,
      };

      setDashboards((prev) => [...prev, duplicated]);

      try {
        await saveDashboard(duplicated);
        addToast(`Board "${dashboard.name}" duplicated`);
      } catch (err) {
        logError('DashboardContext.duplicateDashboard', err, { id });
        setDashboards((prev) => prev.filter((d) => d.id !== duplicated.id));
        addToast('Duplicate failed', 'error');
      }
    },
    [user, dashboards, saveDashboard, addToast]
  );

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
      const clones: Dashboard[] = children.map((dash, i) => ({
        ...withOwnNextUpSessions(sanitizeBoardSnapshot(structuredClone(dash))),
        id: crypto.randomUUID(),
        isDefault: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        order: maxOrder + 1 + i,
        collectionId: newCollectionId,
      }));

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

      setDashboards((prev) => prev.map((d) => (d.id === id ? updated : d)));

      if (activeId === id) {
        // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
        lastLocalUpdateAt.current = Date.now();
        // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
        lastUpdateWasSettingsOnly.current = false;
      }

      try {
        await updateDashboardFields(updated, { name });
        addToast('Dashboard renamed');
        return true;
      } catch (err) {
        console.error('Rename failed:', err);
        addToast('Rename failed', 'error');
        setDashboards((prev) => prev.map((d) => (d.id === id ? dashboard : d)));
        return false;
      }
    },
    [user, dashboards, activeId, updateDashboardFields, addToast]
  );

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

  const setDefaultDashboard = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- existing deps kept to preserve callback identity
    async (boardId: string, options?: { silent?: boolean }): Promise<void> => {
      if (!user?.uid) throw new Error('Not authenticated');
      const target = dashboards.find((d) => d.id === boardId);
      if (!target) return;
      const targetCollectionId = target.collectionId ?? null;

      const prevDefaults = new Map(
        dashboards
          .filter((d) => (d.collectionId ?? null) === targetCollectionId)
          .map((d) => [d.id, d.isDefault] as const)
      );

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

  const linkedSyncDisplayName = user?.displayName ?? user?.email ?? undefined;
  const linkedSyncShareBoard = useCallback(
    async (board: Dashboard, mode: LinkedCollectionMode, linkId: string) => {
      const { filled, warnIfTooLarge } = await fillMiniAppsForShare(
        scrubDashboardPII(withoutTransient(board))
      );
      const shareId = await shareDashboardFirestore(
        filled,
        mode,
        linkedSyncDisplayName,
        undefined,
        linkId,
        linkedBoardShareId(linkId, board.id)
      );
      warnIfTooLarge();
      return shareId;
    },
    [shareDashboardFirestore, linkedSyncDisplayName, fillMiniAppsForShare]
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
      const fields = link
        ? {
            linkedShareHostUid: undefined,
            linkedShareHostDashboardId: undefined,
            ...link,
          }
        : {
            linkedShareId: undefined,
            linkedShareRole: undefined,
            linkedShareHostName: undefined,
            linkedShareHostUid: undefined,
            linkedShareHostDashboardId: undefined,
            linkedShareEnded: undefined,
          };
      setDashboards((prev) =>
        prev.map((x) => (x.id === boardId ? { ...x, ...fields } : x))
      );
      const patch = Object.fromEntries(
        Object.entries(fields).map(([k, v]) => [k, v ?? deleteField()])
      );
      if (link || isAuthBypass || isViewAsTab || !linkedSyncUid) {
        await updateDashboardFields({ ...target, ...fields }, patch);
        return;
      }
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
    keepDrawings: keepDrawingsOf,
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

  const renameDashboard = useCallback(
    async (id: string, name: string) => {
      const release = holdBoardName(id, name);
      if (await renameDashboardRaw(id, name)) void pushBoardName(id, name);
      else release();
    },
    [renameDashboardRaw, holdBoardName, pushBoardName]
  );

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

  const collectionsApiRef = useRef(collectionsApi);
  useLayoutEffect(() => {
    collectionsApiRef.current = collectionsApi;
  });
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

  const setBoardPinned = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- existing deps kept to preserve callback identity
    async (
      boardId: string,
      pinned: boolean,
      options?: { silent?: boolean }
    ): Promise<void> => {
      if (!user?.uid) throw new Error('Not authenticated');
      const prev = dashboards.find((d) => d.id === boardId);
      const prevPinned = prev?.isPinned ?? false;
      if (prevPinned === pinned) return;

      setDashboards((curr) =>
        curr.map((d) => (d.id === boardId ? { ...d, isPinned: pinned } : d))
      );
      if (isAuthBypass || isViewAsTab) return;

      try {
        await updateDoc(doc(db, 'users', user.uid, 'dashboards', boardId), {
          isPinned: pinned,
          updatedAt: Date.now(),
        });
      } catch (err) {
        logError(
          pinned ? 'DashboardContext.pinBoard' : 'DashboardContext.unpinBoard',
          err,
          {
            uid: user.uid,
            boardId,
          }
        );
        setDashboards((curr) =>
          curr.map((d) =>
            d.id === boardId ? { ...d, isPinned: prevPinned } : d
          )
        );
        if (!options?.silent)
          addToast(
            pinned ? 'Failed to pin board' : 'Failed to unpin board',
            'error'
          );
        throw err;
      }
    },
    [user?.uid, dashboards, addToast]
  );

  const pinBoard = useCallback(
    (boardId: string, options?: { silent?: boolean }) =>
      setBoardPinned(boardId, true, options),
    [setBoardPinned]
  );

  const unpinBoard = useCallback(
    (boardId: string, options?: { silent?: boolean }) =>
      setBoardPinned(boardId, false, options),
    [setBoardPinned]
  );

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
      if (!user?.uid || isAuthBypass || viewAsSuppressesBackgroundWrites())
        return;
      if (!profileLoaded) {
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

      if (
        navigationWriteRef.current?.boardId === id &&
        navigationWriteRef.current.collectionKey === collectionKey
      ) {
        return;
      }
      navigationWriteRef.current = { boardId: id, collectionKey };

      if (navigationDebounceRef.current !== null) {
        clearTimeout(navigationDebounceRef.current);
      }
      const uid = user.uid;
      const collectionId = target.collectionId ?? null;
      const writeNavigation = () => {
        navigationDebounceRef.current = null;
        navigationFlushRef.current = null;
        const profileRef = doc(db, 'users', uid, 'userProfile', 'profile');
        const updates: Record<string, unknown> = {
          lastActiveCollectionId: collectionId,
          lastBoardIdByCollection: { [collectionKey]: id },
        };
        void setDoc(profileRef, updates, { merge: true }).catch(
          (err: unknown) => {
            const last = navigationWriteRef.current;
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
      const target = pickInitialBoard(
        dashboards,
        nextCollectionId,
        lastBoardIdByCollection,
        collections
      );
      if (!target) {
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

  const subcollectionMigrationInFlightRef = useRef<Set<string>>(new Set());
  const [drawingWidgetsMigrating, setDrawingWidgetsMigrating] = useState<
    ReadonlySet<string>
  >(() => new Set<string>());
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
    if (dashboard.linkedShareRole && dashboard.linkedShareRole !== 'owner') {
      return;
    }
    const dashboardId = dashboard.id;
    for (const widget of dashboard.widgets) {
      if (widget.type !== 'drawing') continue;
      const rawConfig = widget.config as DrawingConfig;
      const config = migrateDrawingConfig(rawConfig, widget.id);
      if (!needsSubcollectionMigration(config)) continue;
      const key = `${uid}::${dashboardId}::${widget.id}`;
      if (subcollectionMigrationInFlightRef.current.has(key)) continue;
      subcollectionMigrationInFlightRef.current.add(key);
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
            const latestDashboard = dashboardsRef.current.find(
              (d) => d.id === dashboardId
            );
            const latestWidget = latestDashboard?.widgets.find(
              (w) => w.id === widget.id
            );
            const latestConfig = latestWidget?.config as
              DrawingConfig | undefined;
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

  const isActiveBoardReadOnly =
    activeDashboard?.linkedShareRole === 'viewer' &&
    !activeDashboard?.linkedShareEnded;
  const isActiveBoardReadOnlyRef = useRef(isActiveBoardReadOnly);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  isActiveBoardReadOnlyRef.current = isActiveBoardReadOnly;

  const getAdminBuildingConfig = useCallback(
    (type: WidgetType): Record<string, unknown> =>
      getAdminBuildingConfigPure(type, featurePermissions, selectedBuildings),
    [featurePermissions, selectedBuildings]
  );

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
      const mine = ndptRedesign && saved ? withoutNdptItems(saved) : saved;
      const starter = ndptRedesign
        ? {
            visibleSections: ['need', 'do'],
            ...readStarterItems(savedWidgetPresets),
          }
        : undefined;
      const room =
        withMyDefault && type === 'seating-chart'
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

  const noteAutoTextOn = !!canAccessFeature?.('note-auto-text');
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

  const widgetHistoryRef = useRef(new Map<string, WidgetHistoryStack>());
  const [widgetHistoryVersion, setWidgetHistoryVersion] = useState(0);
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
      markHistoryAfter(id, !created && writes ? writes : 'all');
      setWidgetHistoryVersion((v) => v + 1);
    },
    [markHistoryAfter]
  );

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

  const activeHistory = activeId
    ? // eslint-disable-next-line react-hooks/refs -- ref read during render is intentional here
      widgetHistoryRef.current.get(activeId)
    : undefined;
  const canUndo =
    widgetHistoryVersion >= 0 && (activeHistory?.undo.length ?? 0) > 0;
  const canRedo =
    widgetHistoryVersion >= 0 && (activeHistory?.redo.length ?? 0) > 0;

  const tourSpawnsTransient = useRef(false);
  const setTourTransientSpawns = useCallback((on: boolean) => {
    tourSpawnsTransient.current = on;
  }, []);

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

  const insertWidget = useCallback(
    (
      type: WidgetType,
      overrides: AddWidgetOverrides | undefined,
      opts: { transient?: boolean; exact?: boolean } = {}
    ): string => {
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
          const baseWidget: WidgetData = migrateWidget({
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
                : newNoteText(
                    noteAutoTextOn && type === 'text',
                    [adminConfig, savedWidgetConfigs?.[type]],
                    overrides?.config
                  )
            ),
          });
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
          const existing =
            newWidget.type === 'materials' &&
            !newWidget.transient &&
            needMaterialsSyncRef.current.on &&
            !boardMaterialsSource(d.widgets, d.connections)
              ? releaseNeedFromMaterials(d.widgets)
              : d.widgets;
          return { ...d, widgets: [...existing, newWidget] };
        })
      );
      return newWidgetId;
    },
    [
      activeId,
      noteAutoTextOn,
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
    (widgetsToAdd: AddWidgetsEntry[]) => {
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

          const { boardW: BOARD_W, boardH: BOARD_H } = (() => {
            const BASE_BOARD_W = 1600;
            const BASE_BOARD_H = 900;
            if (typeof window === 'undefined') {
              return { boardW: BASE_BOARD_W, boardH: BASE_BOARD_H };
            }
            const viewportWidth = window.innerWidth || BASE_BOARD_W;
            const viewportHeight = window.innerHeight || BASE_BOARD_H;

            return {
              boardW: Math.min(BASE_BOARD_W, viewportWidth),
              boardH: Math.min(BASE_BOARD_H, viewportHeight),
            };
          })();

          const OFFSET_X = 60;
          const OFFSET_Y = 80;
          const GRID_GAP = 16;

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
              newNoteText(
                noteAutoTextOn && item.type === 'text',
                [adminConfig, savedWidgetConfigs?.[item.type]],
                withoutNoteSize(
                  noteAutoTextOn && item.type === 'text',
                  sanitizedInputConfig
                )
              )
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
              return migrateWidget({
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
              });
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

            const validatedPlacement = validatePlacement(item.placement);
            if (validatedPlacement) {
              const { aspectRatio, ...prop } = validatedPlacement;
              const { vpW, vpH } = getCurrentViewport();
              const { safeW, safeH } = getSafeViewport(vpW, vpH);
              const flat = buildFromProp(
                prop,
                aspectRatio ?? (prop.wProp * safeW) / (prop.hProp * safeH)
              );
              const atRest =
                camera.zoom === 1 && camera.pan.x === 0 && camera.pan.y === 0;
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

          const existing =
            !transient &&
            newWidgets.some((w) => w.type === 'materials') &&
            needMaterialsSyncRef.current.on &&
            !boardMaterialsSource(d.widgets, d.connections)
              ? releaseNeedFromMaterials(d.widgets)
              : d.widgets;

          return {
            ...d,
            widgets: [
              ...existing,
              ...(transient
                ? newWidgets.map((w) => ({ ...w, transient: true }))
                : newWidgets),
            ],
          };
        })
      );
    },
    [
      activeId,
      getNewWidgetBaseConfig,
      savedWidgetConfigs,
      recordHistory,
      noteAutoTextOn,
    ]
  );

  const removeWidget = useCallback(
    (id: string, opts?: { forget?: boolean }) => {
      if (!activeId) return;
      if (isActiveBoardReadOnlyRef.current) return;
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastLocalUpdateAt.current = Date.now();
      // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
      lastUpdateWasSettingsOnly.current = false;
      if (opts?.forget) {
        const stack = widgetHistoryRef.current.get(activeId);
        if (stack) forgetWidgetInHistory(stack, id);
        setWidgetHistoryVersion((v) => v + 1);
      } else recordHistory();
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
          const before =
            target?.type === 'materials' && needMaterialsSyncRef.current.on
              ? closeMaterials(
                  d.widgets,
                  d.connections,
                  needMaterialsSyncRef.current.mapFor,
                  new Set([id])
                )
              : d.widgets;
          let widgets = before.filter(
            (w) =>
              w.id !== id &&
              !(
                w.type === 'blooms-detail' &&
                (w.config as { parentWidgetId?: unknown }).parentWidgetId === id
              )
          );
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
            false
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
      announceWidgetsRemoved(activeId, ids);
      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== activeId) return d;
          const affectedGroupIds = new Set<string>();
          d.widgets.forEach((w) => {
            if (idSet.has(w.id) && w.groupId) affectedGroupIds.add(w.groupId);
          });
          const before =
            needMaterialsSyncRef.current.on &&
            d.widgets.some((w) => idSet.has(w.id) && w.type === 'materials')
              ? closeMaterials(
                  d.widgets,
                  d.connections,
                  needMaterialsSyncRef.current.mapFor,
                  idSet
                )
              : d.widgets;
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

          const groupCounts = new Map<string, number>();
          widgets.forEach((w) => {
            if (w.groupId && affectedGroupIds.has(w.groupId)) {
              groupCounts.set(w.groupId, (groupCounts.get(w.groupId) ?? 0) + 1);
            }
          });

          const groupsToDissolve = new Set<string>();
          for (const gid of affectedGroupIds) {
            if ((groupCounts.get(gid) ?? 0) <= 1) {
              groupsToDissolve.add(gid);
            }
          }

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
    announceWidgetsRemoved(
      activeId,
      dashboardsRef.current
        .find((d) => d.id === activeId)
        ?.widgets.map((w) => w.id) ?? []
    );
    setDashboards((prev) =>
      prev.map((d) => (d.id === activeId ? { ...d, widgets: [] } : d))
    );
    addToast('All windows cleared', 'info', {
      label: 'Undo',
      onClick: () => undoWidgets(activeId),
    });
  }, [activeId, addToast, recordHistory, undoWidgets]);

  const updateWidget = useCallback(
    (id: string, updates: Partial<WidgetData>, opts?: UpdateWidgetOptions) => {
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
        for (const w of board?.widgets ?? []) {
          if (w.type === 'need-do-put-then') {
            writes.push({
              id: w.id,
              configKeys: ['needItems', 'materialsSynced'],
            });
          }
        }
      }
      if (opts?.joinHistory) joinHistory(writes);
      else if (!opts?.skipHistory) recordHistory(id, writes);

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

          if (!widgetType) return d;

          return {
            ...d,
            widgets: syncNeed
              ? syncNeedFromMaterials(
                  newWidgets,
                  d.connections,
                  needMaterialsSyncRef.current.mapFor,
                  d.widgets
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
              if (
                'config' in changes &&
                stableStringify(w.config) !== stableStringify(changes.config)
              ) {
                merged.version = (w.version ?? 1) + 1;
              }
              const isResize = 'w' in changes || 'h' in changes;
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
    if (isActiveBoardReadOnlyRef.current) return;

    setDashboards((prev) => {
      const active = prev.find((d) => d.id === activeIdRef.current);
      if (!active) return prev;

      let maxZ = 0;
      let target: WidgetData | undefined;
      for (const w of active.widgets) {
        if (w.z > maxZ) maxZ = w.z;
        if (w.id === id) target = w;
      }
      if (!target) return prev;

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
        if (groupMinZ > nonGroupMaxZ) return prev;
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

        const widgets = active.widgets.map((w) => ({ ...w }));

        widgets.sort((a, b) => a.z - b.z);

        widgets.forEach((w, i) => {
          w.z = i;
        });

        const idx = widgets.findIndex((w) => w.id === id);
        if (idx === -1) return prev;

        if (direction === 'up') {
          if (idx < widgets.length - 1) {
            widgets[idx].z = idx + 1;
            widgets[idx + 1].z = idx;
            lastLocalUpdateAt.current = Date.now();
            lastUpdateWasSettingsOnly.current = false;
          } else {
            return prev;
          }
        } else if (idx > 0) {
          widgets[idx].z = idx - 1;
          widgets[idx - 1].z = idx;
          lastLocalUpdateAt.current = Date.now();
          lastUpdateWasSettingsOnly.current = false;
        } else {
          return prev;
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
    if (!current.widgets.some((w) => !w.minimized || w.flipped)) return;
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastLocalUpdateAt.current = Date.now();
    // eslint-disable-next-line react-hooks/immutability -- ref mutation outside render
    lastUpdateWasSettingsOnly.current = false;
    recordHistory();
    setDashboards((prev) =>
      prev.map((d) => {
        if (d.id !== activeIdRef.current) return d;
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
    announceWidgetsRemoved(
      activeId,
      dashboardsRef.current
        .find((d) => d.id === activeId)
        ?.widgets.map((w) => w.id) ?? []
    );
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
      const { vpW, vpH } = getCurrentViewport();
      setDashboards((prev) =>
        prev.map((d) => {
          if (d.id !== activeId) return d;
          return {
            ...d,
            widgets: d.widgets.map((w) => {
              if (w.id !== id) return w;
              const defaults = WIDGET_DEFAULTS[w.type] ?? {};
              return syncWidgetProportionsFromPixels(
                { ...w, w: defaults.w ?? w.w, h: defaults.h ?? w.h },
                vpW,
                vpH
              );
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
                  ...d.settings,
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

  const annotationRedoSetterRef = useRef<React.Dispatch<
    React.SetStateAction<DrawableObject[]>
  > | null>(null);

  const openAnnotation = useCallback(() => {
    const adminConfig = getAdminBuildingConfig('drawing') as {
      width?: number;
    };
    setAnnotationLocalState((prev) => ({
      color: prev.color,
      width: adminConfig.width ?? DRAWING_DEFAULTS.WIDTH,
      activeTool: prev.activeTool,
      shapeFill: prev.shapeFill,
    }));
    const existing =
      dashboardsRef.current.find((d) => d.id === activeIdRef.current)
        ?.annotationOverlay?.objects ?? [];
    annotationSessionIdsRef.current = new Set(existing.map((o) => o.id));
    annotationRedoSetterRef.current?.([]);
    setAnnotationActive(true);
  }, [getAdminBuildingConfig]);

  const closeAnnotation = useCallback(() => {
    setAnnotationActive(false);
  }, []);

  const updateAnnotationState = useCallback(
    (updates: Partial<AnnotationState>): boolean => {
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
      if (!isRedoingAnnotationRef.current) {
        annotationRedoSetterRef.current?.((prev) =>
          prev.length === 0 ? prev : []
        );
      }
      return true;
    },
    [setActiveAnnotationObjects, user?.uid]
  );

  const isRedoingAnnotationRef = useRef(false);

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
    setAnnotationRedoStack((prev) => [...prev, removed]);
  }, [setActiveAnnotationObjects, user?.uid]);

  const redoAnnotation = useCallback(() => {
    setAnnotationRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const top = prev[prev.length - 1];
      isRedoingAnnotationRef.current = true;
      let added: boolean;
      try {
        added = addAnnotationObject(top);
      } finally {
        isRedoingAnnotationRef.current = false;
      }
      return added ? prev.slice(0, -1) : prev;
    });
  }, [addAnnotationObject]);

  const clearAnnotation = useCallback(() => {
    setActiveAnnotationObjects([]);
    setAnnotationRedoStack([]);
  }, [setActiveAnnotationObjects]);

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
  const stableActions = useMemo<DashboardActions>(
    () => ({
      addWidget: (type, overrides) =>
        liveActionsRef.current.addWidget(type, overrides),
      updateWidget: (id, updates, opts) =>
        liveActionsRef.current.updateWidget(id, updates, opts),
      updateWidgets: (updates, opts) =>
        liveActionsRef.current.updateWidgets(updates, opts),
      removeWidget: (id, opts) => liveActionsRef.current.removeWidget(id, opts),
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

  const toolVisibilityValue = useMemo(
    () => ({
      visibleTools,
      dockItems,
      libraryOrder,
      hiddenTools,
      toggleToolHidden,
      toggleToolVisibility,
      reorderLibrary,
      reorderDockItems,
      applySavedDock,
      resetDockToDefaults,
      addFolder,
      renameFolder,
      deleteFolder,
      addItemToFolder,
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
      reorderLibrary,
      reorderDockItems,
      applySavedDock,
      resetDockToDefaults,
      addFolder,
      renameFolder,
      deleteFolder,
      addItemToFolder,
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

import { createContext } from 'react';
import {
  WidgetData,
  WidgetType,
  Toast,
  Dashboard,
  GradeFilter,
  ClassRoster,
  RosterGroup,
  WidgetConfig,
  WidgetConnection,
  GlobalStyle,
  Student,
  AddWidgetOverrides,
  GridPosition,
  WidgetPlacement,
  DrawableObject,
  ShapeTool,
  Collection,
  LinkedCollectionMode,
  CollectionSubstituteShareInput,
  SubstituteShareRoster,
  SharedCollection,
  TourWidgetLayout,
} from '@/types';
import type { BoardDestination } from '@/hooks/useLinkedCollectionSync';
import type { RosterCreateExtras, RosterCreateMeta } from '@/hooks/useRosters';
import type { GoogleDriveService } from '@/utils/googleDriveService';
import type { UseCollectionsResult } from '@/hooks/useCollections';
import type {
  LoadSharedCollectionResult,
  SubShareTree,
  CopyShareTree,
} from '@/hooks/useSharedCollection';
import type { SubShareBundle } from '@/utils/bundleSubShareContent';
import type { LibraryShareLink } from '@/utils/shareRoutes';

export type SharedBoardImportMode = 'copy' | 'synced' | 'view-only';

export interface PendingQuizReveal {
  syncGroupId: string;
  target: 'monitor' | 'library';
  widgetId: string | null;
}

export interface SubstituteShareResult {
  shareId: string;
  driveGrants: {
    attempted: number;
    succeeded: number;
    failed: Array<{ email: string; fileId: string }>;
  } | null;
}

export interface SubstituteShareInput {
  dashboard: Dashboard;
  expiresAt: number;
  buildingId: string;
  subEmails?: string[];
  sharedRosters?: SubstituteShareRoster[];
}

export interface PendingShareImport {
  shareId: string;
  preview: Dashboard | null;
  driveBacked: boolean;
  intendedMode?: SharedBoardImportMode;
  hostStaff?: boolean;
  hostName?: string;
  hostChecking?: boolean;
}

export interface AnnotationState {
  objects: DrawableObject[];
  color: string;
  width: number;
  activeTool: ShapeTool;
  shapeFill: boolean;
  canvasWidth?: number;
  canvasHeight?: number;
}

export interface DashboardContextValue {
  driveService: GoogleDriveService | null;
  collectionsApi: UseCollectionsResult;
  dashboards: Dashboard[];
  activeDashboard: Dashboard | null;
  toasts: Toast[];
  loading: boolean;
  isSaving: boolean;
  saveRetrying: boolean;
  gradeFilter: GradeFilter;
  setGradeFilter: (filter: GradeFilter) => void;
  addToast: (
    message: string,
    type?: Toast['type'],
    action?: Toast['action'],
    options?: { replaceKey?: string; persist?: boolean }
  ) => void;
  removeToast: (id: string) => void;
  createNewDashboard: (
    name: string,
    data?: Dashboard,
    options?: {
      collectionId?: string | null;
      silent?: boolean;
      keepId?: boolean;
    }
  ) => Promise<string | undefined>;
  saveCurrentDashboard: () => Promise<void>;
  deleteDashboard: (id: string) => Promise<void>;
  duplicateDashboard: (id: string) => Promise<void>;
  duplicateCollection: (id: string) => Promise<void>;
  renameDashboard: (id: string, name: string) => Promise<void>;
  loadDashboard: (id: string) => void;
  reorderDashboards: (ids: string[]) => Promise<void>;
  setDefaultDashboard: (
    boardId: string,
    options?: { silent?: boolean }
  ) => Promise<void>;
  moveBoardToCollection: (
    boardId: string,
    collectionId: string | null,
    options?: { silent?: boolean }
  ) => Promise<void>;
  pinBoard: (boardId: string, options?: { silent?: boolean }) => Promise<void>;
  unpinBoard: (
    boardId: string,
    options?: { silent?: boolean }
  ) => Promise<void>;
  markClaudeBoardSeen: (boardId: string) => Promise<void>;
  setActiveCollectionId: (collectionId: string | null) => void;
  addWidget: (type: WidgetType, overrides?: AddWidgetOverrides) => void;
  addWidgets: (
    widgetsToAdd: {
      type: WidgetType;
      config?: WidgetConfig;
      gridConfig?: GridPosition;
      placement?: WidgetPlacement;
    }[]
  ) => void;
  removeWidget: (id: string, opts?: { forget?: boolean }) => void;
  duplicateWidget: (id: string) => void;
  removeWidgets: (ids: string[]) => void;
  addTourWidget?: (
    type: WidgetType,
    layout?: Omit<TourWidgetLayout, 'slot' | 'type'>
  ) => string | null;
  commitTourWidgets?: (ids: readonly string[]) => void;
  discardTourWidgets?: (ids: readonly string[]) => void;
  setTourTransientSpawns?: (on: boolean) => void;
  readWidgetPii?: (
    widgetId: string,
    boardId: string
  ) => Promise<Record<string, unknown> | null>;
  clearAllStickers: () => void;
  clearAllWidgets: () => void;
  updateWidget: (
    id: string,
    updates: Partial<WidgetData>,
    opts?: {
      immediate?: boolean;
      skipHistory?: boolean;
      joinHistory?: boolean;
      pickItem?: boolean;
    }
  ) => void;
  undoWidgets: (boardId?: string) => void;
  redoWidgets: (boardId?: string) => void;
  recordWidgetSnapshot: () => void;
  canUndo: boolean;
  canRedo: boolean;
  bringToFront: (id: string) => void;
  moveWidgetLayer: (id: string, direction: 'up' | 'down') => void;
  minimizeAllWidgets: () => void;
  restoreAllWidgets: () => void;
  deleteAllWidgets: () => void;
  resetWidgetSize: (id: string) => void;
  setBackground: (bg: string) => void;
  setGlobalStyle: (style: Partial<GlobalStyle>) => void;
  updateDashboardSettings: (
    settings: Partial<Dashboard['settings']>,
    opts?: { immediate?: boolean }
  ) => void;
  updateDashboard: (updates: Partial<Dashboard>) => void;

  annotationActive: boolean;
  annotationState: AnnotationState;
  openAnnotation: () => void;
  closeAnnotation: () => void;
  updateAnnotationState: (updates: Partial<AnnotationState>) => boolean;
  addAnnotationObject: (obj: DrawableObject) => boolean;
  updateAnnotationObject: (next: DrawableObject) => void;
  removeAnnotationObject: (id: string) => void;
  undoAnnotation: () => void;
  redoAnnotation: () => void;
  canUndoAnnotation: boolean;
  canRedoAnnotation: boolean;
  clearAnnotation: () => void;
  reportAnnotationCanvasSize: (
    size: { width: number; height: number } | null
  ) => void;

  zoom: number;
  setZoom: (zoom: number) => void;

  selectedWidgetId: string | null;
  setSelectedWidgetId: (id: string | null) => void;

  groupWidgets: (widgetIds: string[]) => void;
  ungroupWidgets: (groupId: string) => void;
  updateWidgets: (
    updates: Array<{ id: string; changes: Partial<WidgetData> }>,
    opts?: { skipHistory?: boolean; joinHistory?: boolean }
  ) => void;
  updateWidgetConfigsAcrossBoards: (
    type: WidgetType,
    transform: (config: WidgetConfig) => WidgetConfig | null
  ) => Promise<void>;
  applyConnectionChanges?: (
    boardId: string,
    widgetPatches: Record<string, Record<string, unknown>>,
    connections?: WidgetConnection[]
  ) => void;
  selectedWidgetIds: string[];
  setSelectedWidgetIds: (
    ids: string[] | ((prev: string[]) => string[])
  ) => void;
  groupBuildMode: boolean;
  setGroupBuildMode: (active: boolean) => void;

  shareDashboard: (
    dashboard: Dashboard,
    intendedMode?: SharedBoardImportMode,
    plcId?: string
  ) => Promise<string>;
  shareSubstituteDashboard: (
    input: SubstituteShareInput
  ) => Promise<SubstituteShareResult>;
  loadSharedDashboard: (shareId: string) => Promise<Dashboard | null>;
  pendingShareId: string | null;
  clearPendingShare: () => void;
  pendingShareImport: PendingShareImport | null;
  cancelPendingShareImport: () => void;
  importSharedBoard: (mode: SharedBoardImportMode) => Promise<void>;
  stopSharingDashboard: (dashboardId: string) => Promise<void>;
  isActiveBoardReadOnly: boolean;
  drawingWidgetsMigrating: ReadonlySet<string>;
  pendingLibraryShare: LibraryShareLink | null;
  setPendingLibraryShare: (link: LibraryShareLink | null) => void;
  clearPendingLibraryShare: () => void;
  pendingAssignmentSetupId: string | null;
  setPendingAssignmentSetup: (assignmentId: string | null) => void;
  clearPendingAssignmentSetup: () => void;
  pendingAssignmentEditId: string | null;
  setPendingAssignmentEdit: (assignmentId: string | null) => void;
  clearPendingAssignmentEdit: () => void;
  pendingQuizReveal: PendingQuizReveal | null;
  setPendingQuizReveal: (reveal: PendingQuizReveal | null) => void;
  clearPendingQuizReveal: () => void;

  shareCollection: (input: {
    collection: Collection;
    boards: Dashboard[];
    tree?: CopyShareTree;
  }) => Promise<string>;
  shareLinkedCollection: (input: {
    collection: Collection;
    boards: Dashboard[];
    tree: CopyShareTree;
    mode: LinkedCollectionMode;
  }) => Promise<string>;
  stopSharingCollection: (collectionId: string) => Promise<void>;
  leaveSharedCollection: (collectionId: string) => Promise<void>;
  countLinkedBoardRemovals: (
    boardIds: string[],
    destination: BoardDestination
  ) => number;
  countLinkedCollectionMoveRemovals: (
    collectionId: string,
    destination: string | null
  ) => number;
  shareSubstituteCollection: (
    input: CollectionSubstituteShareInput &
      SubShareTree & {
        collection: Collection;
        boards: Dashboard[];
        sourceId: string;
        onBundle?: (bundle: SubShareBundle) => void;
        onWarnings?: (messages: string[]) => void;
      }
  ) => Promise<string>;
  updateSubstituteCollectionShare: (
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
  ) => Promise<void>;
  extendSubstituteCollectionShare: (
    shareId: string,
    expiresAt: number
  ) => Promise<void>;
  endSubstituteCollectionShare: (shareId: string) => Promise<void>;
  listSubstituteCollectionShares: () => Promise<SharedCollection[]>;
  loadSharedCollection: (
    shareId: string
  ) => Promise<LoadSharedCollectionResult>;
  loadSharedCollectionBoards: (
    shareId: string,
    boardIds: string[]
  ) => Promise<Dashboard[]>;
  importSharedCollection: (
    shareId: string
  ) => Promise<{ collectionId: string; firstBoardId: string | null } | null>;
  pendingSharedCollectionId: string | null;
  setPendingSharedCollectionId: (id: string | null) => void;
  clearPendingSharedCollection: () => void;

  rosters: ClassRoster[];
  viewerRosterId: string | null;
  addRoster: (
    name: string,
    students: Student[],
    meta?: RosterCreateMeta,
    extras?: RosterCreateExtras
  ) => Promise<string>;
  updateRoster: (id: string, updates: Partial<ClassRoster>) => Promise<void>;
  deleteRoster: (id: string) => Promise<void>;
  setViewerRoster: (id: string | null) => void;
  setAbsentStudents: (rosterId: string, studentIds: string[]) => Promise<void>;
  appendRosterGroups: (
    rosterId: string,
    groups: RosterGroup[]
  ) => Promise<void>;
}

export const DashboardContext = createContext<
  DashboardContextValue | undefined
>(undefined);

import type React from 'react';
import type { OverflowMenuItem } from '@/components/common/OverflowMenu';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import type { LucideIcon } from 'lucide-react';
import type { WidgetType } from '@/types';
import type { UploadedDocument } from '@/utils/quizDocumentImport/uploadIntake';
import type { ConversionInput } from '@/utils/import/aiConversion';
import type { ImportCardSet, ImportForm } from '@/utils/import/contract';
import type { LibraryFolderViewModel } from './LibraryFolderViewContext';
import type { PendingSource } from '@/components/import/importHandoff';

export type LibraryTab = 'library' | 'banks' | 'active' | 'archive';

export type LibraryViewMode = 'grid' | 'list';

export type LibrarySortDir = 'asc' | 'desc';

export type LibraryBadgeTone =
  'neutral' | 'info' | 'warn' | 'success' | 'danger';

export type LibraryAssignmentStatus = 'active' | 'paused' | 'inactive';

export type ImportSourceKind =
  | 'sheet'
  | 'csv'
  | 'json'
  | 'html'
  | 'file'
  /** A printed test: PDF, Word file, or a Google Doc exported as one. */
  | 'document'
  /** A card set a Platform reader sent (IMPORT.md D38); only ever handed over, never picked. */
  | 'cards'
  /** A Google Form the extension sent; only ever handed over, never picked. */
  | 'form'
  /** A discussion prompt the extension sent (IMPORT.md D10); only ever handed over, never picked. */
  | 'discussion'
  /** A share link or code pasted into the adapter's `linkSource` field. */
  | 'link';

export interface LibraryMenuAction extends OverflowMenuItem {
  id: string;
  submenu?: LibraryMenuAction[];
  chip?: 'status' | 'publish';
  selected?: boolean;
}

export interface LibraryActionMenuItem {
  label: string;
  id?: string;
  icon?: LucideIcon;
  onClick: () => void;
}

export interface LibraryPrimaryAction {
  label: string;
  menuItems?: LibraryActionMenuItem[];
  icon?: React.ComponentType<{
    size?: number;
    className?: string;
    style?: React.CSSProperties;
  }>;
  onClick: () => void;
  disabled?: boolean;
  disabledReason?: string;
  anchor?: TourAnchorAttrs;
  badgeCount?: number;
  badgeAriaLabel?: string;
}

export interface LibraryIconAction {
  id: string;
  label: string;
  icon: React.ComponentType<{
    size?: number;
    className?: string;
    style?: React.CSSProperties;
  }>;
  onClick: () => void;
  tone?: 'primary' | 'secondary';
  disabled?: boolean;
  disabledReason?: string;
  anchor?: TourAnchorAttrs;
}

export interface LibraryBadge {
  label: string;
  tone: LibraryBadgeTone;
  dot?: boolean;
  onClick?: () => void;
  actionLabel?: string;
  icon?: React.ComponentType<{
    size?: number;
    className?: string;
    style?: React.CSSProperties;
  }>;
  disabled?: boolean;
}

export interface LibrarySortOption {
  key: string;
  label: string;
  defaultDir?: LibrarySortDir;
}

export interface LibraryFilter {
  id: string;
  label: string;
  options: Array<{ value: string; label: string }>;
  visible?: boolean;
}

export interface LibraryShellTabCounts {
  library?: number;
  banks?: number;
  active?: number;
  archive?: number;
}

export type LibraryFolderPanelSetting = 'auto' | 'full' | 'rail' | 'hidden';

export interface LibraryShellProps {
  widgetLabel: string;
  tab: LibraryTab;
  onTabChange: (tab: LibraryTab) => void;
  counts?: LibraryShellTabCounts;
  tabLabels?: Partial<Record<LibraryTab, string>>;
  visibleTabs?: LibraryTab[];
  primaryAction?: LibraryPrimaryAction;
  secondaryActions?: LibraryPrimaryAction[];
  toolbarSlot?: React.ReactNode;
  filterSidebarSlot?: React.ReactNode;
  folderPanelMode?: LibraryFolderPanelSetting;
  onFolderPanelModeChange?: (mode: LibraryFolderPanelSetting) => void;
  children: React.ReactNode;
  widgetType?: WidgetType;
  folderView?: LibraryFolderViewModel | null;
  folderViewMode?: LibraryViewMode;
  clearsConnectionTab?: boolean;
  assignedLayout?: boolean;
  pageTitle?: string;
}

export interface LibraryToolbarProps {
  search: string;
  onSearchChange: (next: string) => void;
  searchPlaceholder?: string;

  sort: { key: string; dir: LibrarySortDir };
  sortOptions: LibrarySortOption[];
  onSortChange: (next: { key: string; dir: LibrarySortDir }) => void;

  filters?: LibraryFilter[];
  filterValues?: Record<string, string>;
  onFilterChange?: (id: string, value: string) => void;

  viewMode?: LibraryViewMode;
  onViewModeChange?: (next: LibraryViewMode) => void;

  rightSlot?: React.ReactNode;
  widgetType?: string;
}

export interface LibraryItemCardProps<TMeta = unknown> {
  id: string;
  title: string;
  subtitle?: React.ReactNode;
  thumbnail?: React.ReactNode;
  badges?: LibraryBadge[];
  primaryAction?: LibraryPrimaryAction;
  secondaryPrimaryAction?: LibraryPrimaryAction;
  iconActions?: LibraryIconAction[];
  secondaryActions?: LibraryMenuAction[];
  onClick?: () => void;
  sortable?: boolean;
  meta?: TMeta;
  viewMode?: LibraryViewMode;
  isDragOverlay?: boolean;
  selectionMode?: boolean;
  selected?: boolean;
  onSelectionToggle?: () => void;
  tourIndex?: number;
  tourWidgetType?: string;
}

export interface LibraryGridProps<TItem> {
  items: TItem[];
  getId: (item: TItem) => string;
  renderCard: (item: TItem, index: number) => React.ReactElement;
  onReorder?: (nextOrderedIds: string[]) => Promise<void> | void;
  dragDisabled?: boolean;
  reorderLocked?: boolean;
  reorderLockedReason?: string;
  layout?: LibraryViewMode;
  emptyState?: React.ReactNode;
}

export interface UseLibraryViewOptions<TItem> {
  items: TItem[];
  initialSearch?: string;
  initialSort?: { key: string; dir: LibrarySortDir };
  initialViewMode?: LibraryViewMode;
  initialFilterValues?: Record<string, string>;
  searchFields: (item: TItem) => string | string[];
  sortComparators: Record<
    string,
    (a: TItem, b: TItem, dir: LibrarySortDir) => number
  >;
  filterPredicates?: Record<string, (item: TItem, value: string) => boolean>;
  onViewModeChange?: (viewMode: LibraryViewMode) => void;
}

export interface UseLibraryViewResult<TItem> {
  visibleItems: TItem[];
  toolbarProps: Omit<LibraryToolbarProps, 'sortOptions' | 'filters'>;
  reorderLocked: boolean;
  reorderLockedReason: string | undefined;
  prepareReorder: () => boolean;
  state: {
    search: string;
    sort: { key: string; dir: LibrarySortDir };
    viewMode: LibraryViewMode;
    filterValues: Record<string, string>;
  };
}

export interface UseSortableReorderOptions<TItem> {
  items: TItem[];
  getId: (item: TItem) => string;
  onCommit: (nextOrderedIds: string[]) => Promise<void> | void;
}

export interface UseSortableReorderResult<TItem> {
  orderedItems: TItem[];
  handleReorder: (nextOrderedIds: string[]) => Promise<void>;
  isCommitting: boolean;
  error: Error | null;
}

export interface AssignmentStatusBadge {
  label: string;
  tone: LibraryBadgeTone;
  dot?: boolean;
}

export interface AssignmentArchiveCardProps<TAssignment> {
  assignment: TAssignment;
  mode: 'active' | 'archive';
  status: AssignmentStatusBadge;
  primaryAction?: LibraryPrimaryAction;
  secondaryActions?: LibraryMenuAction[];
  meta?: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  tourIndex?: number;
  tourWidgetType?: string;
  onOpen?: () => void;
}

export interface AssignModeOption {
  id: string;
  label: string;
  description?: string;
  icon?: React.ComponentType<{
    size?: number;
    className?: string;
    style?: React.CSSProperties;
  }>;
  disabled?: boolean;
  tourAttrs?: Record<string, string>;
}

export interface AssignModalProps<TOptions> {
  isOpen: boolean;
  onClose: () => void;
  itemTitle: string;
  modes?: AssignModeOption[];
  selectedMode?: string;
  onModeChange?: (id: string) => void;
  options: TOptions;
  onOptionsChange: (next: TOptions) => void;
  extraSlot?: React.ReactNode;
  plcSlot?: React.ReactNode;
  assignmentName?: string;
  onAssignmentNameChange?: (next: string) => void;
  onAssign: (payload: {
    mode: string | undefined;
    options: TOptions;
    assignmentName: string | undefined;
  }) => Promise<void> | void;
  confirmLabel?: string;
  eyebrow?: string;
  confirmDisabled?: boolean;
  confirmDisabledReason?: string;
  confirmTourAttrs?: Record<string, string>;
  cancelTourAttrs?: Record<string, string>;
  zIndex?: string;
}

export type ImportSourcePayload =
  | { kind: 'sheet'; url: string }
  | { kind: 'csv'; text: string; fileName?: string }
  | { kind: 'json'; text: string; fileName?: string }
  | { kind: 'html'; text: string; fileName?: string }
  | { kind: 'file'; file: File }
  | {
      kind: 'document';
      file: Blob;
      fileName: string;
      pages?: Blob[];
      keyFile?: UploadedDocument;
      useAi?: boolean;
    }
  /** Import's AI Conversion of already-read text (docs/plans/IMPORT.md D8, D10). */
  | { kind: 'conversion'; input: ConversionInput }
  | { kind: 'cards'; set: ImportCardSet }
  | { kind: 'form'; form: ImportForm; title: string }
  | { kind: 'discussion'; prompt: string; title: string }
  | { kind: 'link'; text: string };

export interface ImportParseResult<TData> {
  data: TData;
  warnings: string[];
  note?: string;
  aiRetry?: boolean;
}

export interface ImportValidationResult {
  ok: boolean;
  errors: string[];
}

export interface ImportAdapter<TData> {
  widgetLabel: string;
  supportedSources: ImportSourceKind[];
  supportsJsonPaste?: boolean;
  pickSheet?: () => Promise<{ url: string } | null>;
  pickDocument?: () => Promise<{ file: Blob; fileName: string } | null>;
  supportsKeyFile?: boolean;
  extraUpload?: {
    accept: string;
    hint: string;
    noun?: string;
    withBulk?: { hint: string; noun: string };
  };
  sourceNote?: string;
  linkSource?: { label: string; placeholder: string };
  handOff?: (data: TData, warnings: string[]) => void;
  supportsAiReader?: boolean;
  bulkSource?: {
    title: string;
    description: string;
    accept: string;
    onFile: (file: File) => void;
    guide?: React.ReactNode;
  };
  templateHelper?: {
    createTemplate: () => Promise<{ url: string }>;
    instructions: React.ReactNode;
  };
  parse: (source: ImportSourcePayload) => Promise<ImportParseResult<TData>>;
  validate: (data: TData) => ImportValidationResult;
  renderPreview: (data: TData) => React.ReactNode;
  renderReview?: (
    data: TData,
    onChange: (next: TData) => void
  ) => React.ReactNode;
  suggestTitle?: (data: TData) => string | undefined;
  save: (
    data: TData,
    title: string,
    context?: { fromInitialSource: boolean }
  ) => Promise<void>;
  aiAssist?: {
    promptPlaceholder: string;
    generate: (ctx: { prompt: string }) => Promise<TData>;
  };
}

export interface ImportWizardProps<TData> {
  isOpen: boolean;
  onClose: () => void;
  adapter: ImportAdapter<TData>;
  defaultTitle?: string;
  onSaved?: (title: string) => void;
  initialParse?: ImportParseResult<TData>;
  initialSource?: PendingSource;
}

export type { LibraryAssignmentStatus as AssignmentStatus };

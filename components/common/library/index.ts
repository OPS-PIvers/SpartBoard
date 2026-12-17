/**
 * Barrel export for the shared Library / Assign / Import / Archive primitives.
 *
 * Consumers (Quiz, Video Activity, Guided Learning, MiniApp) import everything
 * they need from `@/components/common/library`. The importer subdirectory
 * has its own barrel at `@/components/common/library/importer` for the
 * ImportWizard + adapter types.
 */

export { LibraryShell } from './LibraryShell';
export { LibraryToolbar } from './LibraryToolbar';
export { LibraryGrid } from './LibraryGrid';
export { LibraryItemCard } from './LibraryItemCard';
export { LibraryGridLockContext } from './LibraryGridLockContext';
export { useLibraryView } from './useLibraryView';
export { useSortableReorder } from './useSortableReorder';
export { AssignModal } from './AssignModal';
export { QuizBehaviorSettingsPanel } from './QuizBehaviorSettingsPanel';
export type { QuizBehaviorSettingsPanelProps } from './QuizBehaviorSettingsPanel';
export { ViewOnlyShareModal } from './ViewOnlyShareModal';
export type { ViewOnlyShareModalProps } from './ViewOnlyShareModal';
export { CollapsibleSection } from './CollapsibleSection';
export {
  AssignmentSettingsToggleGroup,
  AttemptLimitRow,
  SectionHeader,
} from './AssignmentSettingsToggleGroup';
export { ToggleRow } from '@/components/common/ToggleRow';
export type {
  AssignmentSettingsToggleGroupProps,
  AssignmentSettingsSection,
  AttemptLimitRowProps,
} from './AssignmentSettingsToggleGroup';
export type { ToggleRowProps } from '@/components/common/ToggleRow';
export { OverrideEditorRow } from './OverrideEditorRow';
export type {
  OverrideEditorRowProps,
  OverrideEditorQuestion,
  OverrideEditorQuestionOption,
  OverrideEditorPeer,
} from './OverrideEditorRow';
export { AssignStudentPicker } from './AssignStudentPicker';
export type { AssignStudentPickerProps } from './AssignStudentPicker';
export {
  AssignTargetingSection,
  EMPTY_ASSIGN_TARGETING_VALUE,
} from './AssignTargetingSection';
export type {
  AssignTargetingSectionProps,
  AssignTargetingValue,
  AssignTargetingKind,
  AssignTargetingQuizContext,
} from './AssignTargetingSection';
export type { AssignPeriodAccessContext } from './AssignPeriodAccessSection';
export { toOverrideEditorQuestions } from './toOverrideEditorQuestions';
export { AssignmentArchiveCard } from './AssignmentArchiveCard';
export { ViewCountBadge } from './ViewCountBadge';
export { LibraryDndContext } from './LibraryDndContext';
export {
  folderDroppableId,
  FOLDER_DROPPABLE_PREFIX,
} from './folderDropTargets';
export type { FolderDropData } from './folderDropTargets';
export { FolderSidebar } from './FolderSidebar';
export type { FolderSidebarProps, FolderDeleteMode } from './FolderSidebar';
export { FolderTree } from './FolderTree';
export {
  LibraryFolderPanelContext,
  useFolderPanelMode,
} from './LibraryFolderPanelContext';
export { FolderPickerPopover } from './FolderPickerPopover';
export type { FolderPickerPopoverProps } from './FolderPickerPopover';
export { buildMoveToFolderAction } from './folderMenuAction';
export type { MoveToFolderActionOptions } from './folderMenuAction';
export { FolderSelectField } from './FolderSelectField';
export type { FolderSelectFieldProps } from './FolderSelectField';
export { useLibrarySelection } from './useLibrarySelection';
export type { LibrarySelectionApi } from './useLibrarySelection';
export { BulkActionBar } from './BulkActionBar';
export type { BulkActionBarProps, BulkAction } from './BulkActionBar';
export {
  buildDuplicateAction,
  suggestDuplicateTitle,
} from './libraryDuplicate';
export { useLibraryDuplicate } from './useLibraryDuplicate';
export { useLibraryDelete } from './useLibraryDelete';
export type {
  FolderPanelMode,
  LibraryFolderPanelContextValue,
} from './LibraryFolderPanelContext';
export { ROOT_FOLDER_COUNT_KEY, countItemsByFolder } from './folderFilters';
export type { HasFolderId } from './folderFilters';

export type {
  LibraryTab,
  LibraryViewMode,
  LibrarySortDir,
  LibraryBadgeTone,
  LibraryAssignmentStatus,
  AssignmentStatus,
  LibraryMenuAction,
  LibraryPrimaryAction,
  LibraryIconAction,
  LibraryBadge,
  LibrarySortOption,
  LibraryFilter,
  LibraryShellTabCounts,
  LibraryFolderPanelSetting,
  LibraryShellProps,
  LibraryToolbarProps,
  LibraryItemCardProps,
  LibraryGridProps,
  UseLibraryViewOptions,
  UseLibraryViewResult,
  UseSortableReorderOptions,
  UseSortableReorderResult,
  AssignmentStatusBadge,
  AssignmentArchiveCardProps,
  AssignModeOption,
  AssignModalProps,
  ImportSourceKind,
  ImportSourcePayload,
  ImportParseResult,
  ImportValidationResult,
  ImportAdapter,
  ImportWizardProps,
} from './types';
export {
  useLibraryDeleteConfirm,
  libraryDeleteConfirmCopy,
  LIBRARY_ITEM_NOUNS,
} from './useLibraryDeleteConfirm';
export type {
  LibraryDeleteConfirmRequest,
  LibraryItemNoun,
} from './useLibraryDeleteConfirm';

export { useFolderLibraryView } from './useFolderLibraryView';
export type {
  FolderViewOptions,
  UseFolderLibraryViewResult,
} from './useFolderLibraryView';
export { latestAssignedAt } from './folderView';
export type { LibraryLocation, ItemNoun } from './folderView';
export type { LibraryFolderViewModel } from './LibraryFolderViewContext';
export { LibrarySelectToggle } from './LibrarySelectToggle';
export { LibraryRowSubtitle } from './LibraryRowSubtitle';
export { CLOSE_ALL_LABEL, confirmCloseAll } from './assigned/closeAll';

import React from 'react';
import { Eye, Users2 } from 'lucide-react';
import {
  tourFieldAttr,
  tourTypeAttr,
  type TourAnchorAttrs,
} from '@/config/tourAnchors';
import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import type { LibraryMenuAction } from '../types';
import { libraryMenuProps } from '../libraryMenuProps';
import { EDIT_CLASSES_LABEL } from '../AssignmentClassesModal';
import {
  AssignedClassRow,
  type RowAction,
  type RowPill,
} from './AssignedClassRow';
import {
  AssignmentSettingsCard,
  AssignmentSettingsToggle,
  type SettingItem,
} from './AssignmentSettingsCard';
import { useCountsWhenShown } from './assignedCounts';
import { useAssignmentSettingsOpen } from './useAssignmentSettingsOpen';
import type { ClassActionKind } from './assignedWording';
import {
  classProgress,
  classSlots,
  type ClassSlot,
} from './assignedSplitModel';

type Main = { label: string; onClick: () => void };

const pillOf = (c: AssignedClass): RowPill =>
  c.status === 'open' || c.status === 'paused' || c.status === 'closed'
    ? c.status
    : null;

export interface AssignedSplitRowsProps {
  title: string;
  status: AssignedStatus;
  now: number;
  /** Null shows the whole item under a header; a key shows that one class. */
  classKey: string | null;
  index: number;
  tourWidgetType: string;
  viewOnly: boolean;
  busy: boolean;
  /** Replaces every class's action buttons, e.g. a share's Copy link. */
  override?: Main | null;
  /** The one button where a class has no actions, e.g. Copy link without a monitor. */
  fallback?: Main | null;
  /** True where a class can't open, pause or close, e.g. a paper quiz. */
  noClassControls?: boolean;
  canPause: boolean;
  /** False where a closed class can't open again, e.g. a teacher-paced video run. */
  canReopen?: boolean;
  onMonitor?: () => void;
  onResults?: () => void;
  /** Answers waiting for a grade, shown on the Grade button. */
  gradeCount?: number | null;
  onClassAction: (kind: ClassActionKind, key: string | null) => void;
  /** Replaces the class's progress column, e.g. a paper quiz's scan count. */
  detail?: string;
  /** What the teacher chose when assigning, shown in the header's settings card. */
  settings?: readonly SettingItem[];
  /** False where responses carry no class, so class rows show no counts. */
  classCounts?: boolean;
  /** A whole-item line under the header, e.g. a total the classes can't show. */
  summary?: string;
  /** The whole item's ⋯ items. */
  menuActions: LibraryMenuAction[];
  /** Where the kind edits classes in another dialog, its header names that job too. */
  onEditClasses?: () => void;
  meta?: React.ReactNode;
  /** The scheduled-for-later count that opens its quick view, given its tour anchor. */
  held?: {
    count: number;
    list: (anchor: TourAnchorAttrs) => React.ReactNode;
  } | null;
}

/** One assignment in the Quiz | Class tab: a header with a row per class, or one class's row. */
export const AssignedSplitRows: React.FC<AssignedSplitRowsProps> = ({
  title,
  status,
  now,
  classKey,
  index,
  tourWidgetType,
  viewOnly,
  busy,
  override,
  fallback,
  noClassControls,
  canPause,
  canReopen = true,
  onMonitor,
  onResults,
  gradeCount,
  onClassAction,
  detail,
  classCounts = true,
  summary,
  menuActions,
  onEditClasses,
  meta,
  held,
  settings,
}) => {
  useCountsWhenShown(status.id, classCounts, status.countsKnown);
  const [settingsOpen, toggleSettings] = useAssignmentSettingsOpen();
  const counts = classCounts && status.countsKnown;
  const one = classKey != null;
  const shown = one
    ? status.classes.filter((c) => c.key === classKey)
    : status.classes;
  const keyOf = (c: AssignedClass) => (status.singleLine ? null : c.key);
  const monitor = onMonitor ?? onResults;

  const actionFor = (
    c: AssignedClass,
    m: ClassSlot | null
  ): RowAction | null => {
    // View-only shares have no monitor, results or class controls.
    if (!m || viewOnly) return null;
    const act = (onClick: (() => void) | undefined): RowAction | null =>
      onClick ? { kind: m.kind, label: m.label, onClick } : null;
    switch (m.kind) {
      case 'monitor':
        return act(monitor);
      case 'results':
        return act(onResults);
      case 'grade': {
        const n = c.toGrade ?? gradeCount ?? 0;
        return onResults
          ? {
              kind: 'grade',
              label: n ? `Grade (${n})` : 'Grade',
              onClick: onResults,
            }
          : null;
      }
      case 'pause':
        return canPause && !noClassControls
          ? act(() => onClassAction('pause', keyOf(c)))
          : null;
      case 'reopen':
        return canReopen && !noClassControls
          ? act(() => onClassAction('reopen', keyOf(c)))
          : null;
      default:
        return noClassControls
          ? null
          : act(() => onClassAction(m.kind as ClassActionKind, keyOf(c)));
    }
  };
  const actionsFor = (c: AssignedClass) =>
    classSlots(c, status).map((m) => actionFor(c, m));
  const named = !status.singleLine;

  const heldCount = held?.count ?? 0;
  const heldToggle =
    heldCount > 0 &&
    held?.list(
      tourFieldAttr(
        'library-shell.assigned-held-toggle',
        tourWidgetType,
        `row-${index + 1}`
      )
    );

  const singleFor = (c: AssignedClass): Main | null =>
    override ?? (actionsFor(c).some(Boolean) ? null : (fallback ?? null));

  const rowsFor = (offset: number) =>
    shown.map((c, n) => (
      <AssignedClassRow
        key={c.key}
        title={one ? title : c.label || 'All students'}
        pill={pillOf(c)}
        progress={
          detail != null
            ? { kind: 'text', text: detail }
            : classProgress(c, now, counts)
        }
        actions={actionsFor(c)}
        single={singleFor(c)}
        busy={busy}
        meta={
          one && (meta != null || (c.status === 'closed' && heldToggle)) ? (
            <>
              {meta}
              {c.status === 'closed' && heldToggle}
            </>
          ) : undefined
        }
        tourIndex={offset + n}
        tourWidgetType={tourWidgetType}
      />
    ));

  if (one) return <>{rowsFor(index)}</>;

  const hasSettings = !!settings && settings.length > 0;

  const headerMenu: LibraryMenuAction[] = [
    ...(viewOnly || !onResults || menuActions.some((m) => m.id === 'results')
      ? []
      : [{ id: 'results', label: 'Results', icon: Eye, onClick: onResults }]),
    ...(onEditClasses && !menuActions.some((m) => m.id === 'edit-classes')
      ? [
          {
            id: 'edit-classes',
            label: EDIT_CLASSES_LABEL,
            icon: Users2,
            disabled: busy,
            onClick: onEditClasses,
            anchor: tourTypeAttr(
              'library-shell.archive-edit-classes',
              tourWidgetType
            ),
          },
        ]
      : []),
    ...menuActions,
  ];
  return (
    <>
      <div
        className="flex items-start justify-between"
        style={{
          gap: 'min(10px, 2.2cqmin)',
          marginBottom: 'min(4px, 1cqmin)',
        }}
      >
        <div className="min-w-0 flex-1">
          <h3
            className="font-bold text-slate-800 [overflow-wrap:anywhere]"
            style={{
              fontSize: 'calc(min(18px, 5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {title}
          </h3>
          {(meta != null || heldCount > 0 || !!summary) && (
            <div
              className="flex flex-wrap items-center text-slate-500"
              style={{
                fontSize:
                  'calc(min(12.5px, 3.6cqmin) * var(--widget-text-scale, 1))',
                gap: 'min(6px, 1.4cqmin)',
                marginTop: 'min(2px, 0.5cqmin)',
              }}
            >
              {summary && <span>{summary}</span>}
              {heldToggle}
              {meta}
            </div>
          )}
        </div>
        {(hasSettings || headerMenu.length > 0) && (
          <div
            className="flex shrink-0 items-center"
            style={{ gap: 'min(4px, 1cqmin)' }}
          >
            {hasSettings && (
              <AssignmentSettingsToggle
                open={settingsOpen}
                onToggle={toggleSettings}
                tourWidgetType={tourWidgetType}
              />
            )}
            {headerMenu.length > 0 && (
              <OverflowMenu
                items={headerMenu}
                {...libraryMenuProps({
                  widgetType: tourWidgetType,
                  archive: true,
                  anchor: tourTypeAttr(
                    'library-shell.assigned-quiz-menu',
                    tourWidgetType
                  ),
                })}
              />
            )}
          </div>
        )}
      </div>
      {settings && hasSettings && settingsOpen && (
        <AssignmentSettingsCard items={settings} />
      )}
      <div
        className="border-t border-slate-200"
        style={{ marginTop: 'min(10px, 2.2cqmin)' }}
      >
        {named && (
          <h4
            className="font-semibold text-slate-500"
            style={{
              fontSize:
                'calc(min(12px, 3.4cqmin) * var(--widget-text-scale, 1))',
              paddingTop: 'min(10px, 2.2cqmin)',
            }}
          >
            Classes
          </h4>
        )}
        {rowsFor(0)}
      </div>
    </>
  );
};

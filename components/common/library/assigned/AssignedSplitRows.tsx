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
import { ExcludedStudentCount } from '../ExcludedStudentCount';
import { useExcludedStudentCount } from '../excludedStudentCount';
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
  classKey: string | null;
  index: number;
  tourWidgetType: string;
  viewOnly: boolean;
  busy: boolean;
  override?: Main | null;
  fallback?: Main | null;
  noClassControls?: boolean;
  canPause: boolean;
  canReopen?: boolean;
  onMonitor?: (classKey: string | null) => void;
  onResults?: (classKey: string | null) => void;
  gradeCount?: number | null;
  onClassAction: (kind: ClassActionKind, key: string | null) => void;
  detail?: string;
  settings?: readonly SettingItem[];
  classCounts?: boolean;
  summary?: string;
  menuActions: LibraryMenuAction[];
  onEditClasses?: () => void;
  meta?: React.ReactNode;
  assignment?: unknown;
  held?: {
    count: number;
    list: (anchor: TourAnchorAttrs) => React.ReactNode;
  } | null;
}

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
  assignment,
  held,
  settings,
}) => {
  const skipped = useExcludedStudentCount(assignment);
  const skippedNote =
    skipped > 0 ? <ExcludedStudentCount assignment={assignment} /> : null;
  const wantsCounts = classCounts && !viewOnly;
  useCountsWhenShown(status.id, wantsCounts, status.countsKnown);
  const {
    cardId,
    open: settingsOpen,
    openedHere,
    toggle: toggleSettings,
  } = useAssignmentSettingsOpen();
  const counts = wantsCounts && status.countsKnown;
  const one = classKey != null;
  const shown = one
    ? status.classes.filter((c) => c.key === classKey)
    : status.classes;
  const keyOf = (c: AssignedClass) => (status.singleLine ? null : c.key);

  const resultsOf = (c: AssignedClass) =>
    onResults ? () => onResults(keyOf(c)) : undefined;

  const actionFor = (
    c: AssignedClass,
    m: ClassSlot | null
  ): RowAction | null => {
    if (!m || viewOnly) return null;
    const act = (onClick: (() => void) | undefined): RowAction | null =>
      onClick ? { kind: m.kind, label: m.label, onClick } : null;
    switch (m.kind) {
      case 'monitor':
        return act(onMonitor ? () => onMonitor(keyOf(c)) : resultsOf(c));
      case 'results':
        return act(resultsOf(c));
      case 'grade': {
        const n = c.toGrade ?? (status.singleLine ? gradeCount : null);
        const onClick = resultsOf(c);
        return onClick
          ? {
              kind: 'grade',
              label: n ? `Grade (${n})` : 'Grade',
              onClick,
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
        pill={status.onPaper ? null : pillOf(c)}
        progress={
          detail != null
            ? { kind: 'text', text: detail }
            : classProgress(c, now, counts)
        }
        actions={actionsFor(c)}
        single={singleFor(c)}
        busy={busy}
        meta={
          one &&
          (meta != null ||
            skipped > 0 ||
            (c.status === 'closed' && heldToggle)) ? (
            <>
              {meta}
              {skippedNote}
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
      : [
          {
            id: 'results',
            label: 'Results',
            icon: Eye,
            onClick: () => onResults(null),
          },
        ]),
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
          {(meta != null || skipped > 0 || heldCount > 0 || !!summary) && (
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
              {skippedNote}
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
                cardId={cardId}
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
      <div className="flex flex-col">
        {settings && hasSettings && settingsOpen && (
          <AssignmentSettingsCard
            id={cardId}
            items={settings}
            reveal={openedHere}
          />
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
      </div>
    </>
  );
};

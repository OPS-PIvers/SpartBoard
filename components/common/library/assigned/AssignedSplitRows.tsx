import React, { useState } from 'react';
import {
  ChevronDown,
  Eye,
  Pause,
  PowerOff,
  RotateCcw,
  Users2,
} from 'lucide-react';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import type { LibraryMenuAction } from '../types';
import { libraryMenuProps } from '../libraryMenuProps';
import { EDIT_CLASSES_LABEL } from '../AssignmentClassesModal';
import { AssignedClassRow } from './AssignedClassRow';
import { useCountsWhenShown } from './assignedCounts';
import { classBadge, type ClassActionKind } from './assignedWording';
import {
  classMain,
  classMenuKinds,
  classRowDetail,
} from './assignedSplitModel';

type Main = { label: string; onClick: () => void };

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
  /** Replaces every class's main button, e.g. a share's Copy link. */
  override?: Main | null;
  /** The main button where the kind has nothing better, e.g. Copy link without a monitor. */
  fallback?: Main | null;
  /** True where the class ⋯ menu stays empty, e.g. a paper quiz. */
  noClassControls?: boolean;
  canPause: boolean;
  /** False where a closed class can't open again, e.g. a teacher-paced video run. */
  canReopen?: boolean;
  onMonitor?: () => void;
  onResults?: () => void;
  /** Answers waiting for a grade, shown on the Grade button. */
  gradeCount?: number | null;
  onClassAction: (kind: ClassActionKind, key: string | null) => void;
  /** Replaces the class's own detail, e.g. a paper quiz's scan count. */
  detail?: string;
  /** False where responses carry no class, so class rows show no counts. */
  classCounts?: boolean;
  /** A whole-item line under the header, e.g. a total the classes can't show. */
  summary?: string;
  /** The whole item's ⋯ items. */
  menuActions: LibraryMenuAction[];
  /** Where the kind edits classes in another dialog, its header names that job too. */
  onEditClasses?: () => void;
  meta?: React.ReactNode;
  held?: { count: number; list: React.ReactNode } | null;
}

const CLASS_ICON = {
  close: PowerOff,
  pause: Pause,
  reopen: RotateCcw,
  monitor: Eye,
} as const;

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
}) => {
  const [heldOpen, setHeldOpen] = useState(false);
  useCountsWhenShown(status.id, classCounts, status.countsKnown);
  const counts = classCounts && status.countsKnown;
  const one = classKey != null;
  const shown = one
    ? status.classes.filter((c) => c.key === classKey)
    : status.classes;
  const keyOf = (c: AssignedClass) => (status.singleLine ? null : c.key);
  const monitor = onMonitor ?? onResults;

  const mainFor = (c: AssignedClass): Main | null =>
    override ?? ownMain(c) ?? fallback ?? null;
  const ownMain = (c: AssignedClass): Main | null => {
    // View-only shares have no monitor or results.
    if (viewOnly) return null;
    const m = classMain(c, status);
    switch (m.kind) {
      case 'monitor':
        return monitor ? { label: m.label, onClick: monitor } : null;
      case 'results':
        return onResults ? { label: m.label, onClick: onResults } : null;
      case 'grade':
        return onResults
          ? {
              label: gradeCount ? `Grade (${gradeCount})` : 'Grade',
              onClick: onResults,
            }
          : null;
      default:
        return {
          label: m.label,
          onClick: () => onClassAction(m.kind as ClassActionKind, keyOf(c)),
        };
    }
  };

  const named = !status.singleLine;
  const classMenu = (c: AssignedClass): LibraryMenuAction[] =>
    noClassControls
      ? []
      : classMenuKinds(c)
          .filter((k) =>
            k === 'pause'
              ? canPause && !viewOnly
              : k === 'monitor'
                ? !viewOnly && !!monitor
                : k === 'reopen'
                  ? canReopen
                  : true
          )
          .map((k) => ({
            id: `class-${k}`,
            label:
              (k === 'close' || k === 'reopen') && c.label && named
                ? `${k === 'close' ? 'Close' : 'Reopen'} ${c.label}`
                : k === 'close'
                  ? 'Close'
                  : k === 'pause'
                    ? 'Pause'
                    : k === 'reopen'
                      ? 'Reopen'
                      : 'Monitor',
            icon: CLASS_ICON[k as keyof typeof CLASS_ICON],
            disabled: busy,
            onClick: () =>
              k === 'monitor' ? monitor?.() : onClassAction(k, keyOf(c)),
          }));

  const heldCount = held?.count ?? 0;
  const heldToggle = heldCount > 0 && (
    <button
      type="button"
      aria-expanded={heldOpen}
      onClick={() => setHeldOpen(!heldOpen)}
      {...tourFieldAttr(
        'library-shell.assigned-held-toggle',
        tourWidgetType,
        `row-${index + 1}`
      )}
      className="relative touch-target-expand inline-flex items-center font-semibold text-brand-blue-primary hover:underline"
      style={{ gap: 'min(3px, 0.8cqmin)' }}
    >
      {heldCount === 1
        ? '1 student scheduled'
        : `${heldCount} students scheduled`}
      <ChevronDown
        aria-hidden="true"
        className={`shrink-0 transition-transform ${heldOpen ? 'rotate-180' : ''}`}
        style={{ width: 'min(13px, 3.6cqmin)', height: 'min(13px, 3.6cqmin)' }}
      />
    </button>
  );

  const rowsFor = (offset: number) =>
    shown.map((c, n) => (
      <AssignedClassRow
        key={c.key}
        title={one ? title : c.label || 'All students'}
        badge={classBadge(c)}
        detail={detail ?? classRowDetail(c, now, counts)}
        main={mainFor(c)}
        menuActions={classMenu(c)}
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

  if (one)
    return (
      <>
        {rowsFor(index)}
        {heldOpen && held?.list}
      </>
    );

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
        <div className="min-w-0">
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
      {heldOpen && held?.list}
      <div>{rowsFor(0)}</div>
    </>
  );
};

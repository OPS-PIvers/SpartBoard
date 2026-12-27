import React from 'react';
import { BarChart3, CalendarClock, Pause, PowerOff } from 'lucide-react';
import {
  tourFieldAttr,
  tourTypeAttr,
  type TourAnchorAttrs,
} from '@/config/tourAnchors';
import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import { Button } from '@/components/common/Button';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import type { LibraryMenuAction } from '../types';
import { libraryMenuProps } from '../libraryMenuProps';
import { ExcludedStudentCount } from '../ExcludedStudentCount';
import { useExcludedStudentCount } from '../excludedStudentCount';
import { useCountsWhenShown } from './assignedCounts';
import type { ClassActionKind } from './assignedWording';
import {
  classLine,
  finishLine,
  homeLine,
  isLive,
  isViewOnly,
  nextStep,
  notSubmitted,
} from './assignedHomeModel';
import { HOME_TEXT, TONE } from './assignedHomeText';

const LOOK = {
  start: 'success',
  work: 'primary',
  plain: 'outline',
} as const;

interface RowButton {
  look: keyof typeof LOOK;
  label: string;
  say: string;
  onClick: () => void;
  anchor: TourAnchorAttrs;
}

export interface AssignedHomeRowProps {
  title: string;
  status: AssignedStatus;
  now: number;
  tourWidgetType: string;
  busy: boolean;
  assignment?: unknown;
  gradeCount?: number | null;
  classCounts?: boolean;
  noClassControls?: boolean;
  canPause: boolean;
  closesInMonitor: boolean;
  override?: { label: string; onClick: () => void } | null;
  fallback?: { label: string; onClick: () => void } | null;
  detail?: string;
  total?: string;
  meta?: React.ReactNode;
  menuActions: LibraryMenuAction[];
  onClassAction: (kind: ClassActionKind, key: string | null) => void;
  onMonitor?: (classKey: string | null) => void;
  onResults?: (classKey: string | null) => void;
  onPublish?: () => void;
  onSchedule?: (classKey: string | null) => void;
  held?: {
    count: number;
    list: (anchor: TourAnchorAttrs) => React.ReactNode;
  } | null;
}

const PageButton: React.FC<{ button: RowButton; busy: boolean }> = ({
  button: b,
  busy,
}) => (
  <Button
    type="button"
    variant={LOOK[b.look]}
    size="sm"
    textCase="sentence"
    disabled={busy}
    onClick={b.onClick}
    aria-label={b.say}
    {...b.anchor}
    className="whitespace-nowrap"
    style={HOME_TEXT.rowButton}
  >
    {b.label}
  </Button>
);

const Box: React.FC<{ line: string; children?: React.ReactNode }> = ({
  line,
  children,
}) => (
  <div
    className="flex flex-wrap items-center justify-between rounded-xl bg-slate-100"
    style={HOME_TEXT.box}
  >
    <span
      className="min-w-0 flex-1 basis-[min(140px,40cqw)] font-semibold text-slate-800"
      style={HOME_TEXT.body}
    >
      {line}
    </span>
    {children}
  </div>
);

export const AssignedHomeRow: React.FC<AssignedHomeRowProps> = ({
  title,
  status,
  now,
  tourWidgetType,
  busy,
  assignment,
  gradeCount = null,
  classCounts = true,
  noClassControls = false,
  canPause,
  closesInMonitor,
  override,
  fallback,
  detail,
  total,
  meta,
  menuActions,
  onClassAction,
  onMonitor,
  onResults,
  onPublish,
  onSchedule,
  held,
}) => {
  const viewOnly = isViewOnly(status);
  useCountsWhenShown(status.id, !viewOnly, status.countsKnown);
  const counts = classCounts && !viewOnly && status.countsKnown;
  const skipped = useExcludedStudentCount(assignment);
  const rowKey = (n: number) => `row-${n + 1}`;
  const keyOf = (c: AssignedClass) => (status.singleLine ? null : c.key);
  const see = viewOnly ? undefined : (onMonitor ?? onResults);

  const buttonFor = (c: AssignedClass, n: number): RowButton | null => {
    const named = c.label || title;
    if (isLive(c))
      return see
        ? {
            look: 'plain',
            label: 'Monitor',
            say: `Monitor, ${named}`,
            onClick: () => see(keyOf(c)),
            anchor: tourFieldAttr(
              'library-shell.assigned-class-main',
              tourWidgetType,
              rowKey(n)
            ),
          }
        : null;
    return c.status === 'closed' || noClassControls
      ? null
      : {
          look: 'start',
          label: 'Open',
          say: `Open, ${named}`,
          onClick: () => onClassAction('open', keyOf(c)),
          anchor: tourFieldAttr(
            'library-shell.assigned-class-start',
            tourWidgetType,
            rowKey(n)
          ),
        };
  };

  const next = nextStep(status);
  const onStep =
    next === 'grade'
      ? onResults && (() => onResults(null))
      : (onPublish ?? (onResults && (() => onResults(null))));
  const own = status.classes.map(buttonFor);
  const allClosed = status.classes.every((c) => c.status === 'closed');
  const link =
    override ?? (own.some(Boolean) || allClosed ? null : (fallback ?? null));
  const showClasses = !viewOnly && !(override && noClassControls);

  const submitted = status.classes.some((c) => c.submitted > 0);
  const controls: LibraryMenuAction[] = [];
  if (onResults && !viewOnly && submitted)
    controls.push({
      id: 'page-results',
      label: 'Results',
      icon: BarChart3,
      anchor: tourTypeAttr(
        'library-shell.assigned-see-results',
        tourWidgetType
      ),
      onClick: () => onResults(null),
    });
  if (!noClassControls && !(closesInMonitor && see))
    for (const c of status.classes.filter(isLive)) {
      const name = status.singleLine || !c.label ? '' : ` ${c.label}`;
      if (canPause)
        controls.push({
          id: `pause-class-${c.key}`,
          label: `${c.status === 'paused' ? 'Resume' : 'Pause'}${name}`,
          icon: Pause,
          disabled: busy,
          anchor: tourTypeAttr(
            'library-shell.assigned-pause-class',
            tourWidgetType
          ),
          onClick: () =>
            onClassAction(c.status === 'paused' ? 'resume' : 'pause', keyOf(c)),
        });
      controls.push({
        id: `close-class-${c.key}`,
        label: `Close${name}`,
        icon: PowerOff,
        disabled: busy,
        anchor: tourTypeAttr(
          'library-shell.assigned-class-close',
          tourWidgetType
        ),
        onClick: () => onClassAction('close', keyOf(c)),
      });
    }
  if (onSchedule && !noClassControls && counts)
    for (const c of status.classes.filter(
      (x) => x.status === 'closed' && notSubmitted(x)
    ))
      controls.push({
        id: `schedule-class-${c.key}`,
        label:
          status.singleLine || !c.label ? 'Schedule' : `Schedule ${c.label}`,
        icon: CalendarClock,
        disabled: busy,
        anchor: tourTypeAttr(
          'library-shell.assigned-schedule-students',
          tourWidgetType
        ),
        onClick: () => onSchedule(keyOf(c)),
      });
  const menu = [
    ...controls,
    ...menuActions.filter((m) => !m.destructive),
    ...menuActions.filter((m) => m.destructive),
  ];

  return (
    <div className="flex flex-col" style={HOME_TEXT.stack}>
      <div
        className="flex items-center justify-between"
        style={HOME_TEXT.stack}
      >
        <div className="min-w-0 flex-1">
          <h3
            className="font-bold text-slate-800 [overflow-wrap:anywhere]"
            style={HOME_TEXT.title}
          >
            {title}
          </h3>
          {(total != null || meta != null || skipped > 0) && (
            <div
              className="flex flex-wrap items-center text-slate-600"
              style={{ ...HOME_TEXT.body, gap: 'min(6px, 1.4cqmin)' }}
            >
              {total && <span>{total}</span>}
              {meta}
              {skipped > 0 && <ExcludedStudentCount assignment={assignment} />}
            </div>
          )}
        </div>
        {menu.length > 0 && (
          <OverflowMenu
            items={menu}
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
      {link && (
        <Box line={detail ?? homeLine(status, now).text}>
          <PageButton
            busy={busy}
            button={{
              look: 'plain',
              ...link,
              say: `${link.label}, ${title}`,
              anchor: tourFieldAttr(
                'library-shell.assigned-class-main',
                tourWidgetType,
                'link'
              ),
            }}
          />
        </Box>
      )}
      {!link && viewOnly && <Box line={homeLine(status, now).text} />}
      {next && (
        <Box line={finishLine(next, gradeCount)}>
          {onStep && (
            <PageButton
              busy={busy}
              button={{
                look: 'work',
                label: next === 'grade' ? 'Grade' : 'Publish',
                say: `${next === 'grade' ? 'Grade' : 'Publish scores'}, ${title}`,
                onClick: onStep,
                anchor: tourFieldAttr(
                  'library-shell.assigned-class-main',
                  tourWidgetType,
                  'step'
                ),
              }}
            />
          )}
        </Box>
      )}
      {!next &&
        !viewOnly &&
        allClosed &&
        status.grading === 'scores-published' && (
          <Box line="Scores published" />
        )}
      {showClasses && (
        <div className="flex flex-col">
          {status.classes.map((c, n) => {
            const line = classLine(c, now, counts);
            const button = own[n];
            return (
              <div
                key={c.key}
                className="flex flex-wrap items-center justify-between border-b border-slate-200"
                style={HOME_TEXT.classRow}
              >
                <div className="min-w-0 flex-1 basis-[min(140px,40cqw)]">
                  {c.label && (
                    <div
                      className="font-semibold text-slate-800 [overflow-wrap:anywhere]"
                      style={HOME_TEXT.name}
                    >
                      {c.label}
                    </div>
                  )}
                  <div className={TONE[line.tone]} style={HOME_TEXT.body}>
                    {line.text}
                  </div>
                </div>
                {button && <PageButton button={button} busy={busy} />}
              </div>
            );
          })}
        </div>
      )}
      {held && held.count > 0 && (
        <div className="text-slate-600" style={HOME_TEXT.body}>
          {held.list(
            tourFieldAttr(
              'library-shell.assigned-held-toggle',
              tourWidgetType,
              'row-1'
            )
          )}
        </div>
      )}
    </div>
  );
};

import React from 'react';
import { Check, Pause } from 'lucide-react';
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
import type { HomeSlot } from './AssignedHome';
import { useCountsWhenShown } from './assignedCounts';
import type { ClassActionKind } from './assignedWording';
import {
  canDismiss,
  classLine,
  finishLine,
  homeSteps,
  homeWords,
  isViewOnly,
  nextStep,
  notSubmitted,
  type HomeStep,
  type LineTone,
} from './assignedHomeModel';
import { HOME_TEXT } from './assignedHomeText';

type Look = 'start' | 'work' | 'plain';

const LOOK = {
  start: 'success',
  work: 'primary',
  plain: 'outline',
} as const;

interface RowButton {
  look: Look;
  label: string;
  say?: string;
  onClick: () => void;
  anchor: TourAnchorAttrs;
}

export interface AssignedHomeRowProps {
  slot: HomeSlot;
  title: string;
  status: AssignedStatus;
  now: number;
  index: number;
  tourWidgetType: string;
  busy: boolean;
  assignment?: unknown;
  publishes: boolean;
  gradeCount?: number | null;
  classCounts?: boolean;
  noClassControls?: boolean;
  canPause: boolean;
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
  onDismiss?: () => void;
  held?: {
    count: number;
    list: (anchor: TourAnchorAttrs) => React.ReactNode;
  } | null;
}

const TONE: Record<LineTone, string> = {
  open: 'text-emerald-700',
  attention: 'text-amber-700',
  plain: 'text-slate-600',
};

const Buttons: React.FC<{
  main: RowButton | null;
  second?: RowButton | null;
  busy: boolean;
}> = ({ main, second = null, busy }) =>
  main || second ? (
    <div className="flex flex-wrap" style={{ gap: 'min(8px, 1.8cqmin)' }}>
      {[second, main].map((b) =>
        b ? (
          <Button
            key={b.label}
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
        ) : null
      )}
    </div>
  ) : null;

const Card: React.FC<{
  title: string;
  line: string | null;
  tone: LineTone;
  extra?: React.ReactNode;
  busy: boolean;
  onOpen: () => void;
  openAnchor: TourAnchorAttrs;
  classes?: React.ReactNode;
  children: React.ReactNode;
}> = ({
  title,
  line,
  tone,
  extra,
  busy,
  onOpen,
  openAnchor,
  classes = null,
  children,
}) => (
  <div
    aria-busy={busy || undefined}
    className="flex flex-col rounded-xl border border-slate-200 bg-white"
    style={HOME_TEXT.card}
  >
    <div
      className="flex flex-wrap items-center justify-between"
      style={HOME_TEXT.stack}
    >
      <div className="min-w-0 flex-1 basis-[min(200px,50cqw)]">
        <button
          type="button"
          onClick={onOpen}
          {...openAnchor}
          className="relative touch-target-expand text-left font-bold text-slate-800 [overflow-wrap:anywhere] hover:underline"
          style={HOME_TEXT.name}
        >
          {title}
        </button>
        {line && (
          <p className={TONE[tone]} style={HOME_TEXT.body}>
            {line}
          </p>
        )}
        {extra}
      </div>
      {children}
    </div>
    {classes}
  </div>
);

const StepDot: React.FC<{ step: HomeStep; n: number }> = ({ step, n }) => (
  <span
    className={`flex shrink-0 items-center justify-center rounded-full border-2 font-bold ${
      step.state === 'done'
        ? 'border-emerald-700 bg-emerald-700 text-white'
        : step.state === 'current'
          ? 'border-emerald-700 bg-emerald-50 text-emerald-700'
          : 'border-slate-400 bg-white text-slate-600'
    }`}
    style={{
      ...HOME_TEXT.small,
      width: 'min(28px, 7cqmin)',
      height: 'min(28px, 7cqmin)',
    }}
  >
    {step.state === 'done' ? (
      <Check
        role="img"
        aria-label="Done"
        strokeWidth={3}
        style={{ width: '60%', height: '60%' }}
      />
    ) : (
      n
    )}
  </span>
);

export const AssignedHomeRow: React.FC<AssignedHomeRowProps> = ({
  slot,
  title,
  status,
  now,
  index,
  tourWidgetType,
  busy,
  assignment,
  publishes,
  gradeCount = null,
  classCounts = true,
  noClassControls = false,
  canPause,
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
  onDismiss,
  held,
}) => {
  const viewOnly = isViewOnly(status);
  const words = homeWords(tourWidgetType);
  const wantsCounts = classCounts && !viewOnly;
  useCountsWhenShown(status.id, !viewOnly, status.countsKnown);
  const counts = wantsCounts && status.countsKnown;
  const skipped = useExcludedStudentCount(assignment);
  const rowKey = (n: number) => `row-${n + 1}`;
  const keyOf = (c: AssignedClass) => (status.singleLine ? null : c.key);

  const buttonsFor = (
    c: AssignedClass,
    n: number
  ): { main: RowButton | null; second: RowButton | null } => {
    const named = c.label || title;
    const see = onMonitor ?? onResults;
    const students: RowButton | null = see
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
    const start = (label: string, kind: ClassActionKind): RowButton | null =>
      noClassControls
        ? null
        : {
            look: 'start',
            label,
            say: `${label}, ${named}`,
            onClick: () => onClassAction(kind, keyOf(c)),
            anchor: tourFieldAttr(
              'library-shell.assigned-class-start',
              tourWidgetType,
              rowKey(n)
            ),
          };
    const close: RowButton | null = noClassControls
      ? null
      : {
          look: 'plain',
          label: 'Close',
          say: `Close ${named}`,
          onClick: () => onClassAction('close', keyOf(c)),
          anchor: tourFieldAttr(
            'library-shell.assigned-class-close',
            tourWidgetType,
            rowKey(n)
          ),
        };
    switch (c.status) {
      case 'open':
        return { main: close, second: students };
      case 'paused':
        return { main: start('Resume', 'resume'), second: students };
      case 'ready':
        return {
          main: start('Open', 'open'),
          second: null,
        };
      case 'scheduled':
        return { main: start('Open', 'open'), second: null };
      case 'closed': {
        const n2 = counts ? notSubmitted(c) : null;
        return {
          second: null,
          main:
            onSchedule && !noClassControls && status.bucket !== 'done' && n2
              ? {
                  look: 'plain',
                  label: 'Schedule',
                  say: `Schedule students, ${named}`,
                  onClick: () => onSchedule(keyOf(c)),
                  anchor: tourFieldAttr(
                    'library-shell.assigned-schedule-students',
                    tourWidgetType,
                    rowKey(n)
                  ),
                }
              : null,
        };
      }
    }
  };

  const linkButton = (
    link: { label: string; onClick: () => void },
    n: number
  ): RowButton => ({
    look: 'plain',
    ...link,
    say: `${link.label}, ${title}`,
    anchor: tourFieldAttr(
      'library-shell.assigned-class-main',
      tourWidgetType,
      rowKey(n)
    ),
  });

  const stepButton = (step: 'grade' | 'publish', n: number) => {
    const onClick =
      step === 'grade'
        ? onResults && (() => onResults(null))
        : (onPublish ?? (onResults && (() => onResults(null))));
    return onClick
      ? {
          look: 'work' as const,
          label: step === 'grade' ? 'Grade' : 'Publish',
          say: `${step === 'grade' ? 'Grade' : 'Publish scores'}, ${title}`,
          onClick,
          anchor: tourFieldAttr(
            'library-shell.assigned-class-main',
            tourWidgetType,
            rowKey(n)
          ),
        }
      : null;
  };

  const next = nextStep(status);
  const dismiss = onDismiss && canDismiss(status) ? onDismiss : null;
  const own = status.classes.map((c, n) => buttonsFor(c, n));
  const link =
    override ??
    (own.some((b) => b.main ?? b.second) ||
    status.classes.every((c) => c.status === 'closed')
      ? null
      : (fallback ?? null));
  const classRows = status.classes.map((c, n) => {
    const line = classLine(c, now, counts);
    return (
      <div
        key={c.key}
        className="flex flex-wrap items-center justify-between"
        style={HOME_TEXT.stack}
      >
        <div
          className="flex min-w-0 flex-1 basis-[min(180px,45cqw)] flex-wrap items-baseline"
          style={{ columnGap: 'min(12px, 2.6cqmin)' }}
        >
          {c.label && (
            <span
              className="font-semibold text-slate-800 [overflow-wrap:anywhere]"
              style={HOME_TEXT.body}
            >
              {c.label}
            </span>
          )}
          <span className={TONE[line.tone]} style={HOME_TEXT.body}>
            {line.text}
          </span>
        </div>
        {!link && (
          <Buttons main={own[n].main} second={own[n].second} busy={busy} />
        )}
      </div>
    );
  });

  if (slot.kind === 'now') {
    const only = status.classes.length === 1 ? status.classes[0] : null;
    const line = only && classLine(only, now, counts);
    const toGrade = next === 'grade';
    return (
      <Card
        title={title}
        line={
          detail ??
          (line
            ? [only.label, line.text].filter(Boolean).join(' · ')
            : toGrade
              ? finishLine('grade', gradeCount)
              : null)
        }
        tone={detail ? 'plain' : (line?.tone ?? 'attention')}
        extra={meta}
        busy={busy}
        onOpen={slot.onOpen}
        openAnchor={tourFieldAttr(
          'library-shell.assigned-open-page',
          tourWidgetType,
          rowKey(index)
        )}
        classes={line || (link && detail) ? null : classRows}
      >
        {link ? (
          <Buttons main={linkButton(link, index)} busy={busy} />
        ) : line ? (
          <Buttons main={own[0].main} second={own[0].second} busy={busy} />
        ) : toGrade ? (
          <Buttons main={stepButton('grade', index)} busy={busy} />
        ) : null}
      </Card>
    );
  }

  if (slot.kind === 'finish') {
    if (!next) return null;
    return (
      <Card
        title={title}
        line={finishLine(next, gradeCount)}
        tone="attention"
        busy={busy}
        onOpen={slot.onOpen}
        openAnchor={tourFieldAttr(
          'library-shell.assigned-open-page',
          tourWidgetType,
          rowKey(index)
        )}
      >
        <Buttons
          main={stepButton(next, index)}
          second={
            dismiss && {
              look: 'plain',
              label: 'Dismiss',
              say: `Dismiss, ${title}`,
              onClick: dismiss,
              anchor: tourFieldAttr(
                'library-shell.assigned-dismiss',
                tourWidgetType,
                rowKey(index)
              ),
            }
          }
          busy={busy}
        />
      </Card>
    );
  }

  const steps = homeSteps(status, {
    take: words.take,
    grades: words.grades,
    publishes,
    count: gradeCount,
  });
  const submitted = status.classes.some((c) => c.submitted > 0);
  const showResults = !!onResults && !viewOnly && submitted;
  const pausable =
    canPause && !noClassControls && !viewOnly
      ? status.classes.filter((c) => c.status === 'open')
      : [];
  const menu: LibraryMenuAction[] = [
    ...pausable.map((c): LibraryMenuAction => ({
      id: `pause-class-${c.key}`,
      label: c.label ? `Pause ${c.label}` : 'Pause',
      icon: Pause,
      disabled: busy,
      anchor: tourTypeAttr(
        'library-shell.assigned-pause-class',
        tourWidgetType
      ),
      onClick: () => onClassAction('pause', keyOf(c)),
    })),
    ...menuActions.filter((m) => !m.destructive),
    ...menuActions.filter((m) => m.destructive),
  ];

  return (
    <>
      <div
        className="flex flex-wrap items-center justify-between"
        style={HOME_TEXT.stack}
      >
        <div className="min-w-0 flex-1 basis-[min(200px,50cqw)]">
          <h3
            className="font-bold text-slate-800 [overflow-wrap:anywhere]"
            style={HOME_TEXT.title}
          >
            {title}
          </h3>
          {((detail ?? total) != null || meta != null || skipped > 0) && (
            <div
              className="flex flex-wrap items-center text-slate-600"
              style={{ ...HOME_TEXT.body, gap: 'min(6px, 1.4cqmin)' }}
            >
              {(detail ?? total) && <span>{detail ?? total}</span>}
              {meta}
              {skipped > 0 && <ExcludedStudentCount assignment={assignment} />}
            </div>
          )}
        </div>
        <div className="flex items-center" style={HOME_TEXT.stack}>
          {showResults && onResults && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              textCase="sentence"
              onClick={() => onResults(null)}
              {...tourTypeAttr(
                'library-shell.assigned-see-results',
                tourWidgetType
              )}
              className="whitespace-nowrap"
              style={HOME_TEXT.rowButton}
            >
              Results
            </Button>
          )}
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
      </div>
      {steps.map((step, i) => (
        <section
          key={step.id}
          aria-current={
            step.state === 'current' && steps.length > 1 ? 'step' : undefined
          }
          className={`flex rounded-xl bg-white ${
            step.state === 'current' && steps.length > 1
              ? 'border-2 border-emerald-700'
              : 'border border-slate-200'
          }`}
          style={HOME_TEXT.card}
        >
          {steps.length > 1 && <StepDot step={step} n={i + 1} />}
          <div className="flex min-w-0 flex-1 flex-col" style={HOME_TEXT.stack}>
            <h4
              className={`font-bold ${step.state === 'later' ? 'text-slate-600' : 'text-slate-800'}`}
              style={HOME_TEXT.heading}
            >
              {step.label}
            </h4>
            {step.id === 'take' ? (
              <>
                {classRows}
                {link && <Buttons main={linkButton(link, 0)} busy={busy} />}
                {held && held.count > 0 && (
                  <div className="text-slate-600" style={HOME_TEXT.body}>
                    {held.list(
                      tourFieldAttr(
                        'library-shell.assigned-held-toggle',
                        tourWidgetType,
                        rowKey(index)
                      )
                    )}
                  </div>
                )}
              </>
            ) : (
              <div
                className="flex flex-wrap items-center justify-between"
                style={HOME_TEXT.stack}
              >
                <span className="text-slate-600" style={HOME_TEXT.body}>
                  {step.line}
                </span>
                {(step.id === 'grade'
                  ? status.grading === 'needs-grading'
                  : next === 'publish') && (
                  <Buttons main={stepButton(step.id, i)} busy={busy} />
                )}
              </div>
            )}
          </div>
        </section>
      ))}
    </>
  );
};

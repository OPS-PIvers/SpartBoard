import React, { useContext } from 'react';
import {
  ClipboardCheck,
  Lock,
  MessageSquareText,
  RotateCcw,
} from 'lucide-react';
import {
  KIND_CONFIG,
  type AssignmentSummary,
  type SessionKind,
} from '@/hooks/useStudentAssignments';
import { areResultsShared, type TurnInCheck } from '@/hooks/useStudentTurnIns';
import { useDialog } from '@/context/useDialog';
import {
  formatAvailableUntilLabel,
  formatOpensLabel,
  getWindowState,
} from '@/utils/assignmentWindow';
import { formatDueLabel } from '@/utils/studentTurnIn';
import { attemptsLeftLabel } from '@/utils/studentAttempts';
import { tourFieldAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import {
  effectivePeriodState,
  nextScheduledOpen,
  studentSetTime,
} from '@/utils/periodAccess';
import {
  landingAccess,
  resultsHref,
  workAvailability,
  type DoneItem,
  type LandingRow,
} from '@/utils/studentLanding';
import {
  formatPoints,
  type StudentGradeRow,
} from '@/utils/gradebook/studentGrades';
import type { LandingClass } from './types';
import { LandingRowExtrasContext } from './rowExtras';
import { LandingResultsContext } from './resultsContext';
import {
  SchoolProfileBlockedContext,
  needsSchoolProfile,
} from './schoolProfileContext';
import { SectionLabel } from '@/components/common/SectionLabel';

// D22: flat kind icons, coloured glyph on a pale slate tile; hues follow each library's identity.
const KIND_INK: Record<SessionKind, string> = {
  quiz: 'text-emerald-700',
  'video-activity': 'text-red-700',
  'guided-learning': 'text-amber-700',
  'mini-app': 'text-slate-700',
  'activity-wall': 'text-orange-700',
  flashcards: 'text-pink-700',
  projects: 'text-blue-700',
  writing: 'text-teal-700',
};

export const KindIcon: React.FC<{ kind: SessionKind }> = ({ kind }) => {
  const Icon = KIND_CONFIG[kind].icon;
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 ${KIND_INK[kind]}`}
    >
      <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
    </span>
  );
};

const fmtDay = (ms: number): string =>
  new Date(ms).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

const kindLabel = (a: AssignmentSummary): string => {
  const base = KIND_CONFIG[a.kind].label;
  if (a.kind !== 'flashcards' || !a.flashcardKind) return base;
  return `${base} · ${a.flashcardKind === 'check' ? 'Check' : 'Study'}`;
};

const ROW_CLASS =
  'group flex w-full min-w-0 items-center gap-3 px-1 py-3 text-left focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-blue-primary';

const Title: React.FC<{ children: string; muted?: boolean }> = ({
  children,
  muted,
}) => (
  <span
    className={`line-clamp-2 break-words text-sm font-semibold group-hover:text-brand-blue-primary ${
      muted ? 'text-slate-500' : 'text-slate-800'
    }`}
  >
    {children}
  </span>
);

const RowDot: React.FC = () => (
  <span aria-hidden="true" className="hidden text-slate-300 sm:inline">
    ·
  </span>
);

const Dot: React.FC = () => (
  <span aria-hidden="true" className="text-slate-300">
    ·
  </span>
);

const LockMark: React.FC = () => (
  <Lock
    className="h-4 w-4 shrink-0 text-slate-400"
    aria-hidden="true"
    strokeWidth={2}
  />
);

/** The row's call to action; the whole row is the link, so this is not its own control. */
const OpenLabel: React.FC<{ action?: 'open' | 'retake' }> = ({
  action = 'open',
}) =>
  action === 'retake' ? (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-brand-blue-primary bg-white px-3 py-1.5 text-xs font-semibold text-brand-blue-primary transition group-hover:bg-brand-blue-lighter"
    >
      <RotateCcw className="hidden h-3.5 w-3.5 sm:block" strokeWidth={2.5} />
      New attempt
    </span>
  ) : (
    <span
      aria-hidden="true"
      className="shrink-0 rounded-lg bg-brand-blue-primary px-3 py-1.5 text-xs font-semibold text-white transition group-hover:bg-brand-blue-dark"
    >
      Open
    </span>
  );

/** Submitted, with attempts left. */
const RetakeLine: React.FC<{ left: number | 'unlimited' | undefined }> = ({
  left,
}) => (
  <>
    <span className="font-semibold text-emerald-700">Submitted</span>
    {left !== undefined && (
      <>
        <RowDot />
        <span className="text-slate-700">{attemptsLeftLabel(left)}</span>
      </>
    )}
  </>
);

/** A row that can't open yet: its text says why, and it does nothing on click. */
const LockedRow: React.FC<{
  children: React.ReactNode;
  tour?: TourAnchorAttrs;
}> = ({ children, tour }) => (
  <div
    aria-disabled="true"
    {...tour}
    className={`${ROW_CLASS} cursor-default opacity-60`}
  >
    {children}
    <LockMark />
  </div>
);

const OpenRow: React.FC<{
  href: string;
  children: React.ReactNode;
  /** Shows the Open button; off for rows that are not available yet. */
  available?: boolean;
  /** Live mark beside the Open button. */
  live?: boolean;
  /** New attempt in place of Open; none when the row's buttons sit beside it. */
  action?: 'open' | 'retake' | 'none';
  tour?: TourAnchorAttrs;
}> = ({ href, children, available = true, live = false, action, tour }) => (
  <a
    href={href}
    {...tour}
    className={`${ROW_CLASS} ${available ? '' : 'opacity-60'}`}
  >
    {children}
    {live && <LiveMark />}
    {!available ? (
      <LockMark />
    ) : action === 'none' ? null : (
      <OpenLabel action={action} />
    )}
  </a>
);

const LiveMark: React.FC = () => (
  <SectionLabel
    as="span"
    size="xs"
    tracking="wide"
    tone="ink"
    block={false}
    className="inline-flex shrink-0 items-center gap-1.5"
  >
    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-red-500" />
    Live
  </SectionLabel>
);

const ClassMark: React.FC<{ cls: LandingClass }> = ({ cls }) => (
  <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-slate-600">
    <span
      aria-hidden="true"
      className="h-2 w-2 shrink-0 rounded-full"
      style={{ background: cls.color.bar }}
    />
    <span className="truncate">{cls.name}</span>
  </span>
);

function dueLine(
  row: LandingRow,
  nowMs: number,
  /** The lock line already names this student's class open. */
  lockShowsOpen: boolean
): React.ReactNode {
  const a = row.assignment;
  if (row.state === 'missing-open') {
    const was = a.dueAt !== undefined ? `was due ${fmtDay(a.dueAt)}` : '';
    const closes =
      a.closeAt !== undefined
        ? `${was ? ', ' : ''}closes ${fmtDay(a.closeAt)}`
        : '';
    return (
      <>
        <span className="font-semibold text-rose-700">
          Missing · still open
        </span>
        {(was || closes) && (
          <>
            <RowDot />
            <span className="text-slate-500">
              {was}
              {closes}
            </span>
          </>
        )}
      </>
    );
  }
  if (row.state === 'upcoming' && a.openAt !== undefined && !lockShowsOpen) {
    return <span className="text-slate-500">{formatOpensLabel(a.openAt)}</span>;
  }
  if (a.dueAt === undefined) {
    return <span className="text-slate-500">No due date</span>;
  }
  const label = formatDueLabel(a.dueAt, nowMs);
  if (label.startsWith('Due today'))
    return <span className="font-semibold text-slate-800">{label}</span>;
  if (a.dueAt < nowMs)
    return (
      <span className="font-semibold text-slate-800">
        Was due {fmtDay(a.dueAt)}
      </span>
    );
  return <span className="text-slate-500">{label}</span>;
}

/** D22, ASSIGNED_LIST_AND_PAGE V4: a locked class reads Paused, its scheduled open, or Upcoming. */
function periodLockLine(
  gate: NonNullable<AssignmentSummary['periodGate']>,
  nowMs: number,
  uid: string | null
): string {
  const own = studentSetTime(gate, uid);
  if (own && own.from > nowMs)
    return formatOpensLabel(
      nextScheduledOpen(gate, gate.periodKeys, nowMs, uid) ?? own.from
    );
  const paused = gate.periodKeys.some((k) => {
    const access = gate.periodAccess?.[k];
    return !!access && effectivePeriodState(access, nowMs) === 'paused';
  });
  if (paused) return 'Paused';
  const opensAt = nextScheduledOpen(gate, gate.periodKeys, nowMs);
  if (opensAt != null) return formatOpensLabel(opensAt);
  const ended =
    gate.periodKeys.length > 0 &&
    gate.periodKeys.every((k) => {
      const access = gate.periodAccess?.[k];
      return !!access && effectivePeriodState(access, nowMs) === 'ended';
    });
  return ended ? 'Closed' : 'Upcoming';
}

interface WorkRowProps {
  row: LandingRow;
  nowMs: number;
  pseudonymUid: string | null;
  /** Overview rows name their class. */
  cls?: LandingClass;
}

export const WorkRow: React.FC<WorkRowProps> = ({
  row,
  nowMs,
  pseudonymUid,
  cls,
}) => {
  const a = row.assignment;
  const gate = a.periodGate;
  const access = landingAccess(row, nowMs, pseudonymUid);
  const periodLocked = !!access && access.door !== 'open';
  const profileBlocked =
    useContext(SchoolProfileBlockedContext) && needsSchoolProfile(a);
  const locked =
    periodLocked ||
    a.held !== undefined ||
    !!a.outsideClasses ||
    profileBlocked;
  const lockLine = a.outsideClasses
    ? 'Ask your teacher'
    : a.held
      ? a.held === 'paused'
        ? 'Paused'
        : 'Upcoming'
      : periodLocked && gate
        ? access.reason === 'absent'
          ? 'Marked absent today'
          : periodLockLine(gate, nowMs, pseudonymUid)
        : profileBlocked
          ? 'Requires your school-managed Chrome profile'
          : null;
  const live = workAvailability(row, nowMs, pseudonymUid) === 'live';
  const extras = useContext(LandingRowExtrasContext)?.(a.compositeId);
  const results = useContext(LandingResultsContext);
  const showResults =
    row.state === 'retake' && !!results?.row && results.ready(row);
  const tour = tourFieldAttr(
    'student.assignments.work-row',
    'student-assignments',
    a.compositeId
  );
  const body = (
    <>
      <KindIcon kind={a.kind} />
      <span className="min-w-0 flex-1">
        <Title muted={row.state === 'upcoming' || locked}>{a.title}</Title>
        <span className="mt-0.5 flex flex-col items-start gap-y-0.5 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-1.5">
          {cls && (
            <>
              <ClassMark cls={cls} />
              <RowDot />
            </>
          )}
          <span className="text-slate-500">{kindLabel(a)}</span>
          <RowDot />
          {row.state === 'retake' ? (
            <RetakeLine left={row.attemptsLeft} />
          ) : (
            dueLine(row, nowMs, periodLocked && !a.outsideClasses && !a.held)
          )}
          {row.state === 'in-progress' && (
            <>
              <RowDot />
              <span className="text-sky-700">In progress</span>
            </>
          )}
          {lockLine && (
            <>
              <RowDot />
              <span className="text-slate-500">{lockLine}</span>
            </>
          )}
        </span>
      </span>
      {extras}
    </>
  );
  if (row.state === 'upcoming' || locked) {
    return <LockedRow tour={tour}>{body}</LockedRow>;
  }
  if (showResults) {
    const href = resultsHref(row) ?? a.openHref;
    return (
      <div className="flex items-center gap-2 pr-1">
        <div className="min-w-0 flex-1">
          <OpenRow href={href} live={live} action="none" tour={tour}>
            {body}
          </OpenRow>
        </div>
        <div className="flex shrink-0 flex-col items-stretch gap-1.5 sm:flex-row sm:items-center">
          <a
            href={href}
            {...tourFieldAttr(
              'student.assignments.view-results',
              'student-assignments',
              a.compositeId
            )}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-blue-primary px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-blue-dark focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary focus-visible:ring-offset-2"
          >
            <ClipboardCheck
              className="hidden h-3.5 w-3.5 sm:block"
              strokeWidth={2.5}
              aria-hidden="true"
            />
            View results
          </a>
          <a
            href={a.openHref}
            {...tourFieldAttr(
              'student.assignments.new-attempt',
              'student-assignments',
              a.compositeId
            )}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-brand-blue-primary bg-white px-3 py-1.5 text-xs font-semibold text-brand-blue-primary transition hover:bg-brand-blue-lighter focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
          >
            <RotateCcw
              className="hidden h-3.5 w-3.5 sm:block"
              strokeWidth={2.5}
              aria-hidden="true"
            />
            New attempt
          </a>
        </div>
      </div>
    );
  }
  return (
    <OpenRow
      href={a.openHref}
      live={live}
      action={row.state === 'retake' ? 'retake' : 'open'}
      tour={tour}
    >
      {body}
    </OpenRow>
  );
};

export const ResourceRow: React.FC<{
  row: LandingRow;
  nowMs: number;
  /** Overview rows name their class. */
  cls?: LandingClass;
}> = ({ row, nowMs, cls }) => {
  const a = row.assignment;
  const upcoming = getWindowState(a, nowMs) === 'upcoming';
  const tour = tourFieldAttr(
    'student.assignments.resource-row',
    'student-assignments',
    a.compositeId
  );
  const meta =
    upcoming && a.openAt !== undefined
      ? formatOpensLabel(a.openAt)
      : formatAvailableUntilLabel(a.closeAt);
  const body = (
    <>
      <KindIcon kind={a.kind} />
      <span className="min-w-0 flex-1">
        <Title>{a.title}</Title>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
          {cls && (
            <>
              <ClassMark cls={cls} />
              <Dot />
            </>
          )}
          <span>{kindLabel(a)}</span>
          <Dot />
          <span>{meta}</span>
        </span>
      </span>
    </>
  );
  const gallery =
    a.kind === 'activity-wall' && a.publiclyShared && a.latestShareCode
      ? `${window.location.origin}/r/${a.latestShareCode}`
      : null;
  return (
    <div className="flex items-center">
      <div className="min-w-0 flex-1">
        {upcoming ? (
          <LockedRow tour={tour}>{body}</LockedRow>
        ) : (
          <OpenRow href={a.openHref} tour={tour}>
            {body}
          </OpenRow>
        )}
      </div>
      {gallery && (
        <a
          href={gallery}
          {...tourFieldAttr(
            'student.assignments.gallery',
            'student-assignments',
            a.compositeId
          )}
          target="_blank"
          rel="noopener noreferrer"
          className="shrink-0 rounded-sm px-2 py-1 text-xs font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
        >
          Gallery
        </a>
      )}
    </div>
  );
};

interface DoneRowProps {
  item: DoneItem;
  check: TurnInCheck | undefined;
  nowMs: number;
  /** Gradebook tab: score, Late, NEW and the teacher's comment replace the Completed labels. */
  gradebook?: boolean;
  isNew?: boolean;
  /** Named in the Missing explanation. */
  teachers: string;
  onLockedClick: (a: AssignmentSummary) => void;
  /** Opens a graded session that is no longer in the student's list. */
  onOpenGradeOnly: (item: DoneItem) => void;
  /** Overview rows name their class. */
  cls?: LandingClass;
}

const GradeScore: React.FC<{ grade: StudentGradeRow | undefined }> = ({
  grade,
}) => {
  const cls = 'w-14 text-right text-sm font-semibold tabular-nums';
  if (grade?.status === 'scored' && grade.points !== null && grade.max !== null)
    return (
      <span className={`${cls} text-slate-800`}>
        {formatPoints(grade.points)}/{formatPoints(grade.max)}
      </span>
    );
  if (grade?.status === 'complete')
    return <span className={`${cls} text-slate-800`}>Done</span>;
  if (grade?.status === 'excluded')
    return <span className="text-xs text-slate-500">Excused</span>;
  return <span className="text-xs text-slate-500">Awaiting grade</span>;
};

const FLAG_INK: Record<string, string> = {
  rose: 'text-rose-700',
  amber: 'text-amber-700',
  orange: 'text-orange-700',
};

/** Flags other than Missing and Excused, which the row already says. */
const extraFlags = (grade: StudentGradeRow | undefined) =>
  (grade?.flags ?? []).filter((f) => f.id !== 'missing' && f.id !== 'excused');

/** Closed and never turned in: it can no longer be done, so it is not "Missing". */
const NotSubmitted: React.FC = () => (
  <span className="text-xs font-semibold text-slate-500">Not submitted</span>
);

function gradebookRight(item: DoneItem, isNew: boolean): React.ReactNode {
  if (item.missing) {
    return (
      <>
        <NotSubmitted />
        {item.grade?.status === 'scored' && (
          <span className="w-14 text-right text-sm font-semibold tabular-nums text-slate-400">
            {formatPoints(item.grade.points ?? 0)}
          </span>
        )}
      </>
    );
  }
  if (item.row?.state === 'closed' && !item.grade) {
    return <span className="text-xs text-slate-500">Not graded yet</span>;
  }
  return (
    <>
      {isNew && (
        <SectionLabel
          as="span"
          size="micro"
          tracking="wide"
          tone="brandRed"
          block={false}
        >
          New
        </SectionLabel>
      )}
      {extraFlags(item.grade).map((f) => (
        <span
          key={f.id}
          className={`text-xs font-semibold ${FLAG_INK[f.color] ?? 'text-slate-600'}`}
        >
          {f.name}
        </span>
      ))}
      <GradeScore grade={item.grade} />
    </>
  );
}

const NEVER_GRADED: ReadonlySet<SessionKind> = new Set([
  'video-activity',
  'mini-app',
  'activity-wall',
  'projects',
]);

function completedRight(
  item: DoneItem,
  check: TurnInCheck | undefined,
  nowMs: number
): React.ReactNode {
  if (item.missing) return <NotSubmitted />;
  if (item.row?.state === 'closed')
    return <span className="text-xs text-slate-500">Not graded yet</span>;
  if (check?.lockedOut)
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
        <Lock className="h-3 w-3" aria-hidden="true" />
        Locked
      </span>
    );
  if (item.kind === 'writing')
    return (
      <span className="text-xs text-slate-500">
        {check?.returned ? 'Returned' : 'Submitted'}
      </span>
    );
  return item.row && areResultsShared(item.row.assignment, check, nowMs) ? (
    <span className="text-xs font-semibold text-brand-blue-primary">
      View results
    </span>
  ) : (
    <span className="text-xs text-slate-500">
      {NEVER_GRADED.has(item.kind) ? 'Submitted' : 'Not graded yet'}
    </span>
  );
}

const missingMessage = (item: DoneItem, teachers: string): string => {
  const when =
    item.row?.assignment.closeAt ?? item.row?.assignment.endedAt ?? item.when;
  const closed =
    when !== undefined ? `This closed on ${fmtDay(when)}` : 'This closed';
  return `${closed} before you submitted it. Talk to ${teachers || 'your teacher'} if you need it reopened.`;
};

/** D17, D18: a Completed or Gradebook row; every one opens the student's own work, or says why it was not submitted. */
export const DoneRow: React.FC<DoneRowProps> = ({
  item,
  check,
  nowMs,
  gradebook = false,
  isNew = false,
  teachers,
  onLockedClick,
  onOpenGradeOnly,
  cls,
}) => {
  const { showAlert } = useDialog();
  const a = item.row?.assignment;
  const comment = gradebook ? item.grade?.comment : null;
  const extras = useContext(LandingRowExtrasContext)?.(item.key);
  const body = (
    <>
      <KindIcon kind={item.kind} />
      <span className="min-w-0 flex-1">
        <Title muted={item.missing}>{item.title}</Title>
        {cls ? (
          <span className="mt-0.5 flex flex-col items-start gap-y-0.5 text-xs text-slate-500 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-1.5">
            <ClassMark cls={cls} />
            <RowDot />
            <span>{a ? kindLabel(a) : KIND_CONFIG[item.kind].label}</span>
            {item.when !== undefined && (
              <>
                <RowDot />
                <span>
                  {item.missing ? 'Closed' : 'Due'} {fmtDay(item.when)}
                </span>
              </>
            )}
          </span>
        ) : (
          <span className="mt-0.5 block truncate text-xs text-slate-500">
            {a ? kindLabel(a) : KIND_CONFIG[item.kind].label}
            {item.when !== undefined &&
              ` · ${item.missing ? 'closed' : 'due'} ${fmtDay(item.when)}`}
          </span>
        )}
        {comment && (
          <span className="mt-1 flex items-start gap-1.5 text-xs text-slate-600">
            <MessageSquareText
              className="mt-px h-3.5 w-3.5 shrink-0 text-slate-400"
              aria-label="Teacher comment"
            />
            <span className="line-clamp-2">{comment}</span>
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-2.5">
        {gradebook
          ? gradebookRight(item, isNew)
          : completedRight(item, check, nowMs)}
        {extras}
      </span>
    </>
  );
  if (item.missing) {
    return (
      <button
        type="button"
        {...tourFieldAttr(
          'gradebook.student-view.done-row',
          'gradebook',
          item.key
        )}
        onClick={() =>
          void showAlert(missingMessage(item, teachers), {
            title: item.title,
            variant: 'info',
          })
        }
        className={ROW_CLASS}
      >
        {body}
      </button>
    );
  }
  if (a && check?.lockedOut) {
    return (
      <button
        type="button"
        {...tourFieldAttr(
          'gradebook.student-view.done-row',
          'gradebook',
          item.key
        )}
        onClick={() => onLockedClick(a)}
        className={ROW_CLASS}
      >
        {body}
      </button>
    );
  }
  if (!a) {
    return (
      <button
        type="button"
        {...tourFieldAttr(
          'gradebook.student-view.done-row',
          'gradebook',
          item.key
        )}
        onClick={() => onOpenGradeOnly(item)}
        className={ROW_CLASS}
      >
        {body}
      </button>
    );
  }
  return (
    <a
      href={(item.row && resultsHref(item.row)) ?? a.openHref}
      {...tourFieldAttr(
        'gradebook.student-view.done-row',
        'gradebook',
        item.key
      )}
      className={ROW_CLASS}
    >
      {body}
    </a>
  );
};

export const ListBox: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-3">
    {React.Children.map(children, (child) => (
      <li>{child}</li>
    ))}
  </ul>
);

export const EmptyBox: React.FC<{
  text: string;
  children?: React.ReactNode;
}> = ({ text, children }) => (
  <div className="rounded-2xl border border-dashed border-slate-300 px-4 py-8 text-center">
    <p className="text-sm text-slate-500">{text}</p>
    {children}
  </div>
);

export const LiveBanner: React.FC<{
  rows: LandingRow[];
  classNameOf: (a: AssignmentSummary) => string | undefined;
}> = ({ rows, classNameOf }) => (
  <>
    {rows.map(({ assignment: a }) => (
      <a
        key={a.compositeId}
        href={a.openHref}
        {...tourFieldAttr(
          'student.assignments.live-join',
          'student-assignments',
          a.compositeId
        )}
        className="flex w-full items-center gap-3 rounded-2xl bg-brand-blue-primary px-4 py-3 text-left text-white shadow-xs transition hover:bg-brand-blue-dark focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary focus-visible:ring-offset-2"
      >
        <SectionLabel
          as="span"
          size="mini"
          tracking="wide"
          tone="white"
          block={false}
          className="inline-flex shrink-0 items-center gap-1.5"
        >
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full bg-red-400"
          />
          Live
        </SectionLabel>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{a.title}</span>
          {classNameOf(a) && (
            <span className="block truncate text-xs text-white/80">
              {classNameOf(a)}
            </span>
          )}
        </span>
        <span className="shrink-0 rounded-xl bg-white px-3 py-1.5 text-sm font-bold text-brand-blue-primary">
          Join
        </span>
      </a>
    ))}
  </>
);

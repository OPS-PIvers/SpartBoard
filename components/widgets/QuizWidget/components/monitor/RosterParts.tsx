import React from 'react';
import {
  ChevronRight,
  Clock,
  HandHeart,
  MoreVertical,
  Pause,
  Play,
  Timer,
} from 'lucide-react';
import { useServerNow } from '@/hooks/useServerNow';
import { QUIZ_TIME_LIMIT_WARN_MS, formatTimeLeft } from '@/utils/quizTimeLimit';
import type { SupportRunMark } from '@/utils/supportStaff/contract';
import { formatScorePoints } from '@/utils/quizResultsVisibility';
import {
  OverflowMenu,
  type OverflowMenuItem,
} from '@/components/common/OverflowMenu';
import { tourTypeAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import {
  STUDENT_ROW_ACTION_LABEL,
  type StudentRowAction,
} from '@/utils/studentRowAction';
import type { BucketKey } from './StatusBuckets';
import type { MonitorFilterBy, MonitorSortBy } from './monitorUtils';
import {
  rosterFieldStyle,
  rosterIconSize,
  type MonitorRosterPrefs,
} from './rosterStyles';

export interface RosterToolbarAnchors {
  /** Required wherever the Scores and Proficiency colors switches show. */
  scores?: TourAnchorAttrs;
  /** Required wherever Tab warnings can show. */
  tabWarnings?: TourAnchorAttrs;
  proficiency?: TourAnchorAttrs;
  sort: TourAnchorAttrs;
  filter: TourAnchorAttrs;
}

const QUIZ_TOOLBAR_ANCHORS: RosterToolbarAnchors = {
  scores: tourTypeAttr('quiz-monitor.roster-scores', 'quiz'),
  tabWarnings: tourTypeAttr('quiz-monitor.roster-tab-warnings', 'quiz'),
  proficiency: tourTypeAttr('quiz-monitor.roster-proficiency', 'quiz'),
  sort: tourTypeAttr('quiz-monitor.roster-sort', 'quiz'),
  filter: tourTypeAttr('quiz-monitor.roster-filter', 'quiz'),
};

export const ToggleChip: React.FC<{
  label: string;
  on: boolean;
  onToggle: () => void;
  anchor?: TourAnchorAttrs;
}> = ({ label, on, onToggle, anchor }) => (
  <button
    {...anchor}
    onClick={onToggle}
    aria-pressed={on}
    className={`rounded-md border font-sans font-medium transition-colors ${
      on
        ? 'bg-brand-blue-primary border-brand-blue-primary text-white'
        : 'bg-white border-brand-gray-lighter text-brand-gray-dark hover:border-brand-blue-light'
    }`}
    style={rosterFieldStyle}
  >
    {label}
  </button>
);

/** Scores, Tab warnings and Proficiency colors switches plus Sort and Filter. */
export const RosterToolbar: React.FC<{
  bucket: BucketKey;
  prefs: MonitorRosterPrefs;
  onUpdate: (updates: Partial<MonitorRosterPrefs>) => void;
  tabWarningsAllowed: boolean;
  /** False hides Scores and Proficiency colors, e.g. where every row already shows a percent. */
  scoreSwitches?: boolean;
  /** False drops the Left quiz tab filter where tabs are never tracked; Quiz keeps it so a saved choice still shows. */
  tabsFilter?: boolean;
  /** The Left tab filter's wording, e.g. "Left activity tab". */
  tabsFilterLabel?: string;
  anchors?: RosterToolbarAnchors;
  /** Leading chips this list adds, e.g. Quiz's Board view. */
  leading?: React.ReactNode;
}> = ({
  bucket,
  prefs,
  onUpdate,
  tabWarningsAllowed,
  scoreSwitches = true,
  tabsFilter = true,
  tabsFilterLabel = 'Left quiz tab',
  anchors = QUIZ_TOOLBAR_ANCHORS,
  leading,
}) => {
  const sortBy: MonitorSortBy = prefs.monitorSortBy ?? 'first';
  const filterBy: MonitorFilterBy = prefs.monitorFilterBy ?? 'all';
  return (
    <div
      className="flex flex-wrap items-center"
      style={{ gap: 'min(6px, 1.5cqmin)' }}
    >
      {leading}
      {scoreSwitches && bucket === 'done' && (
        <ToggleChip
          label="Scores"
          anchor={anchors.scores}
          on={prefs.monitorShowScores ?? false}
          onToggle={() =>
            onUpdate({ monitorShowScores: !(prefs.monitorShowScores ?? false) })
          }
        />
      )}
      {tabWarningsAllowed && (
        <ToggleChip
          label="Tab warnings"
          anchor={anchors.tabWarnings}
          on={prefs.monitorShowTabWarnings ?? false}
          onToggle={() =>
            onUpdate({
              monitorShowTabWarnings: !(prefs.monitorShowTabWarnings ?? false),
            })
          }
        />
      )}
      {scoreSwitches && bucket === 'done' && (
        <ToggleChip
          label="Proficiency colors"
          anchor={anchors.proficiency}
          on={prefs.monitorShowProficiency ?? false}
          onToggle={() =>
            onUpdate({
              monitorShowProficiency: !(prefs.monitorShowProficiency ?? false),
            })
          }
        />
      )}
      <select
        value={sortBy}
        onChange={(e) =>
          onUpdate({ monitorSortBy: e.target.value as MonitorSortBy })
        }
        aria-label="Sort students"
        {...anchors.sort}
        className="rounded-md border border-brand-gray-lighter bg-white text-brand-gray-dark font-sans"
        style={rosterFieldStyle}
      >
        <option value="first">First name</option>
        <option value="last">Last name</option>
        <option value="status">Status</option>
        <option value="score">Score</option>
      </select>
      <select
        value={filterBy}
        onChange={(e) =>
          onUpdate({ monitorFilterBy: e.target.value as MonitorFilterBy })
        }
        aria-label="Filter students"
        {...anchors.filter}
        className="rounded-md border border-brand-gray-lighter bg-white text-brand-gray-dark font-sans"
        style={rosterFieldStyle}
      >
        <option value="all">Everyone</option>
        <option value="hi">Score 80%+</option>
        <option value="mid">Score 60–79%</option>
        <option value="low">Below 60%</option>
        {tabsFilter && <option value="tabs">{tabsFilterLabel}</option>}
      </select>
    </div>
  );
};

export interface RosterMenuItem {
  label: string;
  icon?: OverflowMenuItem['icon'];
  /** Short gray line under the label. */
  description?: string;
  danger?: boolean;
  /** Asks again in the menu with this label before running. */
  confirmLabel?: string;
  /** Closes the menu after running. */
  closes?: boolean;
  tour: TourAnchorAttrs;
  onClick: () => void;
  /** Opens these rows in a side menu instead of running `onClick`. */
  submenu?: RosterMenuItem[];
}

const toOverflowItem = (item: RosterMenuItem): OverflowMenuItem => ({
  label: item.label,
  icon: item.icon,
  description: item.description,
  destructive: item.danger,
  confirmLabel: item.confirmLabel,
  keepOpen: !item.closes,
  anchor: item.tour,
  onClick: item.onClick,
  submenu: item.submenu?.map(toOverflowItem),
});

/** A student row's vertical-dots menu; renders nothing without items. */
export const RosterRowMenu: React.FC<{
  ariaLabel: string;
  triggerAnchor: TourAnchorAttrs;
  items: RosterMenuItem[];
  /** The last teacher or Support staff step, under the actions; never alone, so the menu reveals nothing. */
  supportMark?: SupportRunMark | null;
}> = ({ ariaLabel, triggerAnchor, items, supportMark }) => (
  <OverflowMenu
    items={items.map(toOverflowItem)}
    footer={
      supportMark && SUPPORT_ACTION_WORDS[supportMark.action] ? (
        <RosterSupportNote mark={supportMark} />
      ) : undefined
    }
    ariaLabel={ariaLabel}
    triggerIcon={MoreVertical}
    triggerAnchor={triggerAnchor}
    triggerClassName="rounded-md text-brand-gray-primary hover:bg-brand-gray-lightest hover:text-brand-blue-dark"
    triggerStyle={{
      width: 'min(22px, 6.5cqmin)',
      height: 'min(22px, 6.5cqmin)',
    }}
    iconStyle={{ width: 'min(14px, 4.5cqmin)', height: 'min(14px, 4.5cqmin)' }}
    destructiveLast={false}
  />
);

const rowPadding = {
  padding: 'min(7px, 1.8cqmin) min(10px, 2.5cqmin)',
  gap: 'min(8px, 2cqmin)',
};

/** One student row: name on the left, badges and the menu on the right, optional lines below. */
export const RosterRow: React.FC<{
  name: string;
  tint?: string;
  /** Shown after the name in red, e.g. "duplicate?". */
  nameNote?: React.ReactNode;
  /** A small line under the name, e.g. "Slide 7 of 12". */
  detail?: React.ReactNode;
  children: React.ReactNode;
  below?: React.ReactNode;
  rowAttrs?: TourAnchorAttrs;
  /** Grays the name, e.g. a roster student who hasn't joined. */
  muted?: boolean;
  /** Wraps a long name instead of cutting it off. */
  wrapName?: boolean;
  /** Makes the name a chevron button that opens and closes `below`. */
  expand?: { open: boolean; onToggle: () => void; anchor?: TourAnchorAttrs };
}> = ({
  name,
  tint = 'bg-white',
  nameNote,
  detail,
  children,
  below,
  rowAttrs,
  muted = false,
  wrapName = false,
  expand,
}) => {
  const nameText = (
    <p
      className={`font-sans font-medium ${wrapName ? 'min-w-0 wrap-break-word' : 'truncate'} ${muted ? 'text-brand-gray-primary' : 'text-brand-gray-dark'}`}
      style={{
        fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {name}
    </p>
  );
  const nameLine = (
    <div
      className="flex items-center min-w-0"
      style={{ gap: 'min(6px, 1.5cqmin)' }}
    >
      {expand ? (
        <button
          type="button"
          onClick={expand.onToggle}
          aria-expanded={expand.open}
          {...expand.anchor}
          className="flex items-center min-w-0 text-left rounded-sm focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
          style={{ gap: 'min(4px, 1cqmin)' }}
        >
          <ChevronRight
            aria-hidden
            className={`shrink-0 text-brand-gray-primary transition-transform ${expand.open ? 'rotate-90' : ''}`}
            style={rosterIconSize}
          />
          {nameText}
        </button>
      ) : (
        nameText
      )}
      {nameNote}
    </div>
  );
  const line = (
    <>
      {detail == null ? (
        nameLine
      ) : (
        <div className="min-w-0 flex-1">
          {nameLine}
          {detail}
        </div>
      )}
      <div
        className="flex items-center shrink-0"
        style={{ gap: 'min(6px, 1.5cqmin)' }}
      >
        {children}
      </div>
    </>
  );
  if (below == null)
    return (
      <div
        {...rowAttrs}
        className={`flex items-center justify-between rounded-lg border ${expand?.open ? 'border-brand-blue-light' : 'border-brand-gray-lightest'} ${tint}`}
        style={rowPadding}
      >
        {line}
      </div>
    );
  return (
    <div
      className={`flex flex-col rounded-lg border ${expand?.open ? 'border-brand-blue-light' : 'border-brand-gray-lightest'} ${tint}`}
    >
      <div
        {...rowAttrs}
        className="flex items-center justify-between"
        style={rowPadding}
      >
        {line}
      </div>
      {below}
    </div>
  );
};

const pauseIconSize = {
  width: 'min(14px, 4.5cqmin)',
  height: 'min(14px, 4.5cqmin)',
};

/** A row's one Unlock, Unsubmit, Reopen or Let in now in the shared row menu; nothing when there is none. */
export const StudentActionMenu: React.FC<{
  name: string;
  action: StudentRowAction | null;
  onAction: (action: StudentRowAction) => void;
  triggerAnchor: TourAnchorAttrs;
  itemAnchor: TourAnchorAttrs;
  /** Why the student can't get in, beside Reopen or Let in now. */
  note?: string | null;
}> = ({ name, action, onAction, triggerAnchor, itemAnchor, note }) =>
  action ? (
    <>
      {note && (action === 'let-in' || action === 'reopen') && (
        <RosterDoorNote text={note} />
      )}
      <RosterRowMenu
        ariaLabel={`Actions for ${name}`}
        triggerAnchor={triggerAnchor}
        items={[
          {
            label: STUDENT_ROW_ACTION_LABEL[action],
            tour: itemAnchor,
            closes: true,
            onClick: () => onAction(action),
          },
        ]}
      />
    </>
  ) : null;

/** A short gray reason a student can't get in right now, e.g. "Class paused". */
export const RosterDoorNote: React.FC<{ text: string }> = ({ text }) => (
  <span
    className="shrink-0 font-sans text-brand-gray-primary"
    style={{
      fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
    }}
  >
    {text}
  </span>
);

/** One-tap Pause or Resume for one student, beside the row's other buttons. */
export const RosterPauseButton: React.FC<{
  name: string;
  paused: boolean;
  onToggle: () => void;
  anchor: TourAnchorAttrs;
}> = ({ name, paused, onToggle, anchor }) => (
  <button
    type="button"
    {...anchor}
    onClick={onToggle}
    title={paused ? 'Resume' : 'Pause'}
    aria-label={`${paused ? 'Resume' : 'Pause'} ${name}`}
    className="touch-target-expand relative inline-flex shrink-0 items-center rounded-md text-brand-blue-primary hover:bg-brand-blue-lighter"
    style={{ padding: 'min(3px, 1cqmin)' }}
  >
    {paused ? (
      <Play aria-hidden style={pauseIconSize} />
    ) : (
      <Pause aria-hidden style={pauseIconSize} />
    )}
  </button>
);

export interface RosterProgressSegment {
  key: string;
  label: string;
  value: number;
  className: string;
}

/** A row's progress as one full-width bar of colored segments, shared by every monitor. */
export const RosterProgressBar: React.FC<{
  segments: readonly RosterProgressSegment[];
}> = ({ segments }) => {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  if (total === 0) return null;
  return (
    <div
      className="flex w-full overflow-hidden rounded-full bg-slate-100"
      style={{ height: 'min(8px, 2cqmin)' }}
      role="img"
      aria-label={segments.map((s) => `${s.label} ${s.value}`).join(', ')}
    >
      {segments.map((s) =>
        s.value === 0 ? null : (
          <span
            key={s.key}
            className={s.className}
            style={{ width: `${(s.value / total) * 100}%` }}
          />
        )
      )}
    </div>
  );
};

/** Score pill shown when Scores is on; a dash when the student has no score. */
export const RosterScorePill: React.FC<{
  score: number | null;
  suffix: string;
  awaitingGrade?: boolean;
  /** Shown before the score as "earned/possible · ". */
  points?: { earned: number; possible: number } | null;
}> = ({ score, suffix, awaitingGrade = false, points }) =>
  score != null ? (
    <span
      className={`rounded-full font-sans font-semibold tabular-nums ${
        awaitingGrade
          ? 'bg-amber-100 text-amber-800'
          : 'bg-brand-blue-lighter text-brand-blue-dark'
      }`}
      title={
        awaitingGrade
          ? 'Ungraded written answers count as 0 until they are graded.'
          : undefined
      }
      style={{
        fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
        padding: 'min(2px, 0.5cqmin) min(8px, 2cqmin)',
      }}
    >
      {points &&
        `${formatScorePoints(points.earned)}/${formatScorePoints(points.possible)} · `}
      {score}
      {suffix}
      {awaitingGrade && (
        <span aria-label="provisional, not fully graded">*</span>
      )}
    </span>
  ) : (
    <span
      className="text-brand-gray-light"
      style={{
        fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      —
    </span>
  );

/** Minutes without an answer, shown when names are not hidden for the board. */
export const RosterIdleChip: React.FC<{ minutes: number }> = ({ minutes }) => (
  <span
    className="inline-flex items-center text-amber-700 font-sans tabular-nums"
    title={`No answer for ${minutes} min`}
    aria-label={`Idle ${minutes} min`}
    style={{
      gap: 'min(2px, 0.5cqmin)',
      fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
    }}
  >
    <Clock aria-hidden style={rosterIconSize} />
    {minutes} min
  </span>
);

/** "Q3" in the In progress list: the question the student is on. */
export const RosterOnQuestion: React.FC<{ index: number }> = ({ index }) => (
  <span
    className="text-brand-gray-primary tabular-nums"
    style={{
      fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
    }}
  >
    Q{index}
  </span>
);

/** Time left on a student's time limit; ticks on its own so the list doesn't. */
export const RosterTimeLeft: React.FC<{ deadline: number }> = ({
  deadline,
}) => {
  const now = useServerNow(1000);
  const left = Math.max(0, deadline - now);
  const text = formatTimeLeft(left);
  return (
    <span
      className={`inline-flex items-center font-sans tabular-nums ${
        left <= QUIZ_TIME_LIMIT_WARN_MS
          ? 'text-amber-700 font-semibold'
          : 'text-brand-gray-primary'
      }`}
      title="Time left"
      aria-label={`Time left ${text}`}
      style={{
        gap: 'min(2px, 0.5cqmin)',
        fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      <Timer aria-hidden style={rosterIconSize} />
      {text}
    </span>
  );
};

const SUPPORT_ACTION_WORDS: Record<SupportRunMark['action'], string> = {
  reopen: 'Reopened',
  unlock: 'Unlocked',
  pause: 'Paused',
  resume: 'Resumed',
  end: 'Submitted',
  'add-time': 'Time added',
  start: 'Started',
};

const SUPPORT_MARK_WHEN = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** "Reopened by Kim Lee" in a row menu: students may see a row, so never on the row itself. */
const RosterSupportNote: React.FC<{ mark: SupportRunMark }> = ({ mark }) => (
  <div className="mt-1 border-t border-slate-100 px-3 pb-1 pt-2 text-xs">
    <p className="font-medium text-slate-700">
      {SUPPORT_ACTION_WORDS[mark.action]} by {mark.byName || 'Support staff'}
    </p>
    <p className="text-slate-500">{SUPPORT_MARK_WHEN.format(mark.at)}</p>
  </div>
);

/** "Reopened by Kim Lee" for the caseload view only; never on a monitor row students may see. */
export const RosterSupportChip: React.FC<{
  mark: SupportRunMark | null | undefined;
}> = ({ mark }) => {
  const word = mark ? SUPPORT_ACTION_WORDS[mark.action] : undefined;
  if (!mark || !word) return null;
  return (
    <span
      className="inline-flex items-center font-sans text-brand-blue-dark"
      title={SUPPORT_MARK_WHEN.format(mark.at)}
      style={{
        gap: 'min(2px, 0.5cqmin)',
        fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      <HandHeart aria-hidden style={rosterIconSize} />
      {word} by {mark.byName || 'Support staff'}
    </span>
  );
};

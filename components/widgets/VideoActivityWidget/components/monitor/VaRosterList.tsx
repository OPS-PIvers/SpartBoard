import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Lock,
  Unlock,
  XCircle,
} from 'lucide-react';
import type { VideoActivitySession } from '@/types';
import { useServerNow } from '@/hooks/useServerNow';
import {
  AwayNowChip,
  TabExitsPopover,
} from '@/components/common/TabExitsPopover';
import { tourAttr, tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { studentCanEnter } from '@/utils/periodAccess';
import { needsLetInToResume } from '@/utils/perClassConversion';
import {
  STUDENT_ROW_ACTION_LABEL,
  doorClosedFor,
  doorNote,
  studentRowAction,
  type StudentRowAction,
} from '@/utils/studentRowAction';
import {
  getEffectiveTabWarningThreshold,
  hasReachedTabWarningThreshold,
} from '@/utils/tabWarningThreshold';
import type { BucketKey } from '@/components/widgets/QuizWidget/components/monitor/StatusBuckets';
import type { MonitorRosterPrefs } from '@/components/widgets/QuizWidget/components/monitor/rosterStyles';
import {
  RosterDoorNote,
  RosterPauseButton,
  RosterRow,
  RosterRowMenu,
  RosterScorePill,
  RosterToolbar,
  type RosterMenuItem,
  type RosterToolbarAnchors,
} from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import { isPausedAlone } from '@/hooks/useStudentPause';
import { VaMonitorStudent, vaRosterRows } from './vaMonitorData';

const TYPE = 'video-activity';

const TOOLBAR_ANCHORS: RosterToolbarAnchors = {
  tabWarnings: tourAttr('video-activity.monitor-tab-warnings'),
  sort: tourTypeAttr('video-activity.monitor-roster-sort', TYPE),
  filter: tourTypeAttr('video-activity.monitor-roster-filter', TYPE),
};
const iconSize = {
  width: 'min(12px, 4cqmin)',
  height: 'min(12px, 4cqmin)',
};
const markSize = {
  width: 'min(14px, 4.5cqmin)',
  height: 'min(14px, 4.5cqmin)',
};

interface VaRosterListProps {
  bucket: BucketKey;
  students: VaMonitorStudent[];
  session: VideoActivitySession;
  prefs: MonitorRosterPrefs;
  onUpdatePrefs: (updates: Partial<MonitorRosterPrefs>) => void;
  onUnlock?: (key: string, name: string) => void;
  /** Per-period sessions: let one student in past their class's state. */
  onLetIn?: (studentUid: string) => void;
  /** One Unlock, Unsubmit, Reopen or Let in now in place of the items above. */
  onRowAction?: (student: VaMonitorStudent, action: StudentRowAction) => void;
  /** Pause or Resume one working student. */
  onPause?: (
    studentUid: string,
    paused: boolean,
    classId: string | null
  ) => void;
}

const focusLocked = (s: VaMonitorStudent, session: VideoActivitySession) =>
  !s.response.unlocked &&
  s.bucket === 'done' &&
  hasReachedTabWarningThreshold(
    s.tabWarnings,
    getEffectiveTabWarningThreshold(session.sessionOptions?.tabWarningThreshold)
  );

/** The one row action for this student, or null when they can already work. */
const rowAction = (
  s: VaMonitorStudent,
  session: VideoActivitySession,
  now: number,
  canLetIn: boolean,
  canUnlock: boolean
): StudentRowAction | null => {
  const r = s.response;
  const doorShut =
    s.bucket !== 'done' &&
    !!r.studentUid &&
    needsLetInToResume(session, r.classId, r.studentUid, now);
  return studentRowAction({
    submitted: s.bucket === 'done',
    focusLocked: focusLocked(s, session),
    doorShut,
    doorClosed:
      doorShut && doorClosedFor({ ...session }, r.studentUid, r.classId, now),
    canUnlock,
    canUnsubmit: canUnlock,
    canLetIn,
  });
};

const isLocked = (s: VaMonitorStudent, session: VideoActivitySession) => {
  const r = s.response;
  if (r.unlocked) return false;
  const limit = session.sessionOptions?.attemptLimit;
  return (
    (s.bucket === 'done' &&
      hasReachedTabWarningThreshold(
        s.tabWarnings,
        getEffectiveTabWarningThreshold(
          session.sessionOptions?.tabWarningThreshold
        )
      )) ||
    (typeof limit === 'number' &&
      limit > 0 &&
      (r.completedAttempts ?? 0) >= limit)
  );
};

const rowMenuItems = (
  student: VaMonitorStudent,
  locked: boolean,
  canLetIn: boolean,
  onUnlock?: (key: string, name: string) => void,
  onLetIn?: (studentUid: string) => void
): RosterMenuItem[] => {
  const uid = student.response.studentUid;
  const items: RosterMenuItem[] = [];
  if (canLetIn && onLetIn)
    items.push({
      label: 'Let in now',
      tour: tourFieldAttr('video-activity.monitor-let-in', TYPE, uid),
      closes: true,
      onClick: () => onLetIn(uid),
    });
  if (locked && onUnlock)
    items.push({
      label: 'Unlock attempt',
      tour: tourFieldAttr('video-activity.monitor-unlock', TYPE, uid),
      closes: true,
      onClick: () => onUnlock(student.key, student.name),
    });
  return items;
};

const oneActionItems = (
  student: VaMonitorStudent,
  action: StudentRowAction | null,
  onRowAction: (student: VaMonitorStudent, action: StudentRowAction) => void
): RosterMenuItem[] =>
  action
    ? [
        {
          label: STUDENT_ROW_ACTION_LABEL[action],
          tour: tourFieldAttr(
            action === 'let-in' || action === 'reopen'
              ? 'video-activity.monitor-let-in'
              : 'video-activity.monitor-unlock',
            TYPE,
            student.response.studentUid
          ),
          closes: true,
          onClick: () => onRowAction(student, action),
        },
      ]
    : [];

/** One status group's students, in the Quiz monitor's row style with each question's mark. */
export const VaRosterList: React.FC<VaRosterListProps> = ({
  bucket,
  students,
  session,
  prefs,
  onUpdatePrefs,
  onUnlock,
  onLetIn,
  onRowAction,
  onPause,
}) => {
  const now = useServerNow(onLetIn || onRowAction ? 30_000 : null);
  const showToolbar = bucket !== 'notStarted';
  const tabsAllowed = session.sessionOptions?.tabWarningsEnabled !== false;
  const tabsOn = (prefs.monitorShowTabWarnings ?? false) && tabsAllowed;
  const sortBy = prefs.monitorSortBy ?? 'first';
  const filterBy = prefs.monitorFilterBy ?? 'all';
  const rows = showToolbar
    ? vaRosterRows(students, sortBy, filterBy)
    : vaRosterRows(students, 'first', 'all');
  const sessionActive = session.status === 'active';

  return (
    <div
      className="flex flex-col animate-in fade-in slide-in-from-top-1 duration-200"
      style={{ gap: 'min(8px, 2cqmin)' }}
    >
      {showToolbar && (
        <RosterToolbar
          bucket={bucket}
          prefs={prefs}
          onUpdate={onUpdatePrefs}
          tabWarningsAllowed={tabsAllowed}
          scoreSwitches={false}
          tabsFilter={tabsAllowed}
          tabsFilterLabel="Left activity tab"
          anchors={TOOLBAR_ANCHORS}
        />
      )}

      {rows.length === 0 && (
        <p
          className="text-brand-gray-primary text-center"
          style={{
            fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
            padding: 'min(8px, 2cqmin)',
          }}
        >
          {students.length === 0
            ? 'No students here yet.'
            : 'No students match this filter.'}
        </p>
      )}

      {rows.map((s) => {
        const r = s.response;
        const locked = isLocked(s, session);
        const canLetIn =
          !!onLetIn &&
          s.bucket !== 'done' &&
          !studentCanEnter(
            session,
            r.classId ? [r.classId] : [],
            r.studentUid,
            now
          );
        return (
          <RosterRow
            key={s.key}
            name={s.name}
            rowAttrs={tourFieldAttr(
              'video-activity.monitor-row',
              TYPE,
              r.studentUid
            )}
          >
            {tabsOn && (
              <AwayNowChip
                exits={r.tabExits}
                completed={s.bucket === 'done'}
                sessionActive={sessionActive}
                style={{
                  fontSize:
                    'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
                }}
              />
            )}
            {tabsOn && s.tabWarnings > 0 && (
              <TabExitsPopover
                exits={r.tabExits}
                warnings={s.tabWarnings}
                studentName={s.name}
                completed={s.bucket === 'done'}
                sessionEnded={!sessionActive}
              >
                <span
                  className="inline-flex items-center text-brand-red-primary font-sans font-semibold tabular-nums"
                  title={`${s.tabWarnings} tab-switch warning${s.tabWarnings === 1 ? '' : 's'}`}
                  style={{
                    gap: 'min(2px, 0.5cqmin)',
                    fontSize:
                      'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  <AlertTriangle aria-hidden style={iconSize} />
                  {s.tabWarnings}
                </span>
              </TabExitsPopover>
            )}
            {locked && (
              <Lock
                className="text-brand-gray-primary"
                aria-label="Locked"
                style={iconSize}
              />
            )}
            {r.unlocked && s.bucket !== 'done' && (
              <Unlock
                className="text-emerald-600"
                aria-label="Resumed after unlock"
                style={iconSize}
              />
            )}
            {s.bucket !== 'notStarted' && s.marks.length > 0 && (
              <span
                className="flex items-center"
                role="img"
                aria-label={`${s.marks.filter((m) => m === 'correct').length} of ${s.marks.length} correct`}
                style={{ gap: 'min(3px, 0.8cqmin)' }}
              >
                {s.marks.map((m, i) =>
                  m === 'correct' ? (
                    <CheckCircle2
                      key={i}
                      aria-hidden
                      className="text-emerald-600"
                      style={markSize}
                    />
                  ) : m === 'wrong' ? (
                    <XCircle
                      key={i}
                      aria-hidden
                      className="text-brand-red-primary"
                      style={markSize}
                    />
                  ) : (
                    <Circle
                      key={i}
                      aria-hidden
                      className="text-brand-gray-lighter"
                      style={markSize}
                    />
                  )
                )}
              </span>
            )}
            {s.bucket === 'done' && (
              <RosterScorePill
                score={s.score}
                suffix="%"
                points={s.points}
                awaitingGrade={s.awaitingGrade}
              />
            )}
            {onPause && s.bucket !== 'done' && (
              <RosterPauseButton
                name={s.name}
                paused={isPausedAlone(session, r.studentUid)}
                onToggle={() =>
                  onPause(
                    r.studentUid,
                    !isPausedAlone(session, r.studentUid),
                    r.classId ?? null
                  )
                }
                anchor={
                  isPausedAlone(session, r.studentUid)
                    ? tourFieldAttr(
                        'assignment-monitor.student-resume',
                        TYPE,
                        r.studentUid
                      )
                    : tourFieldAttr(
                        'assignment-monitor.student-pause',
                        TYPE,
                        r.studentUid
                      )
                }
              />
            )}
            {onRowAction &&
              (() => {
                const act = rowAction(s, session, now, !!onLetIn, !!onUnlock);
                const note =
                  act === 'let-in' || act === 'reopen'
                    ? doorNote({ ...session }, r.studentUid, r.classId, now)
                    : null;
                return note ? <RosterDoorNote text={note} /> : null;
              })()}
            <RosterRowMenu
              ariaLabel={`Actions for ${s.name}`}
              triggerAnchor={tourFieldAttr(
                'video-activity.monitor-row-actions',
                TYPE,
                r.studentUid
              )}
              items={
                onRowAction
                  ? oneActionItems(
                      s,
                      rowAction(s, session, now, !!onLetIn, !!onUnlock),
                      onRowAction
                    )
                  : rowMenuItems(s, locked, canLetIn, onUnlock, onLetIn)
              }
            />
          </RosterRow>
        );
      })}
    </div>
  );
};

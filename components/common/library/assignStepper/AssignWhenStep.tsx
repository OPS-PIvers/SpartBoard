import React, { useContext, useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pause } from 'lucide-react';
import type { ClassRoster } from '@/types';
import { Toggle } from '@/components/common/Toggle';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { AuthContext } from '@/context/AuthContextValue';
import {
  closesBeforeOpens,
  closesInPast,
  closesWhenEnded,
  manualDueAt,
  type ManualDue,
  opensFromNow,
  specForRoster,
  specForStudent,
  timesEachStudent,
  type AssignAvailability,
  type AvailabilityStudent,
  type AssignWhenMode,
  type AvailabilitySpec,
} from '@/utils/assignAvailability';
import {
  OpenEndedField,
  PointField,
  SpecRows,
} from '../AssignAvailabilitySection';
import { getLocalIsoDate } from '@/utils/localDate';
import { DEFAULT_DUE_TIME, nextDue } from '@/hooks/useLastAssignWhen';
import type { AssignWhenValue, AssignWhenVariant } from './assignWhenValue';
import {
  TagPrompt,
  type AssignPeriodAccessContext,
} from '../AssignPeriodAccessSection';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

const StateLine: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="flex items-center gap-2 text-sm font-medium text-slate-700">
    <Pause className="h-4 w-4 shrink-0 text-brand-blue-primary" />
    {children}
  </p>
);

/** One class's or one student's own Opens and Closes, under their name. */
const TimesFor: React.FC<{ name: string; children: React.ReactNode }> = ({
  name,
  children,
}) => (
  <div className="space-y-2">
    <p className="break-words text-sm font-bold text-brand-blue-primary">
      {name}
    </p>
    {children}
  </div>
);

/** Manual's due date: when the teacher ends it, or a set date and time that closes it. */
const DueRow: React.FC<{
  due: ManualDue;
  onChange: (due: ManualDue) => void;
  openedAt: number;
}> = ({ due, onChange, openedAt }) => {
  const { t } = useTranslation();
  const label = t('assignWhen.due', { defaultValue: 'Due' });
  const endedLabel = t('assignWhen.dueWhenEnded', {
    defaultValue: 'When ended',
  });
  if (due.kind === 'ended')
    return (
      <OpenEndedField
        label={label}
        side="closes"
        valueLabel={endedLabel}
        setDateLabel={t('assignWhen.dueDateTime', {
          defaultValue: 'Date & time',
        })}
        onSetDate={() =>
          onChange(nextDue(due.time ?? DEFAULT_DUE_TIME, new Date(openedAt)))
        }
        anchor={tourAttr('assign-when.due')}
      />
    );
  const dueAt = manualDueAt(due);
  return (
    <div className="space-y-2">
      <PointField
        label={label}
        side="closes"
        fieldKey="due"
        point={{ day: due.day, time: due.time }}
        minDay={getLocalIsoDate(new Date(openedAt))}
        bellAvailable={false}
        onChange={(point) =>
          onChange({ kind: 'date', day: point.day, time: point.time })
        }
        clear={{
          label: endedLabel,
          onClear: () => onChange({ kind: 'ended', time: due.time }),
        }}
      />
      {dueAt != null && dueAt <= openedAt && (
        <p role="alert" className="text-xs font-medium text-brand-red-primary">
          {t('assignAvailability.alreadyClosed', 'Already closed.')}
        </p>
      )}
    </div>
  );
};

/** The When (Manual / Scheduled) or Available step body of the assign stepper. */
export const AssignWhenStep: React.FC<{
  value: AssignWhenValue;
  onChange: (next: AssignWhenValue) => void;
  variant: AssignWhenVariant;
  /** The checked classes. */
  rosters: ClassRoster[];
  /** Bell periods; absent hides the class bell times. */
  periodAccess?: AssignPeriodAccessContext;
  /** Offers Manual; defaults to on only with bell periods. */
  manualAvailable?: boolean;
  /** Staff audience: no classes, so Manual starts and pauses the whole assignment. */
  staff?: boolean;
  /** Each class keeps one Opens for all classes, where only one open time can be saved. */
  sharedOpens?: boolean;
  /** Offers a window per class; defaults to on only with bell periods, since only a period gate saves one. */
  perClass?: boolean;
  /** Picked students who can each get their own time; absent hides "Different time for each student". */
  students?: readonly AvailabilityStudent[];
}> = ({
  value,
  onChange,
  variant,
  rosters,
  periodAccess,
  manualAvailable: manualOffered = !!periodAccess,
  staff = false,
  sharedOpens,
  perClass = !!periodAccess,
  students,
}) => {
  const { t } = useTranslation();
  const auth = useContext(AuthContext);
  const [openedAt] = useState(() => Date.now());
  const manualCloseOn =
    auth?.canAccessFeature?.('assign-manual-close') === true;
  // A default end of class that already rang today for every picked class moves to 11:59 PM.
  const rosterKey = rosters.map((r) => r.id).join(',');
  const moveRungBell = useEffectEvent(() => {
    const { closes } = value.availability.all;
    if (variant !== 'when' || value.availability.byRoster) return;
    if (closes.time !== 'bell' || closes.day !== getLocalIsoDate(new Date()))
      return;
    const now = Date.now();
    // Only when every picked class's bell rang, so no class loses its end-of-class close.
    const allRang = rosters.every((roster) =>
      closesInPast(
        value.availability.all,
        [roster],
        periodAccess?.bellWindow,
        now
      )
    );
    if (!allRang) return;
    onChange({
      ...value,
      availability: {
        ...value.availability,
        all: {
          ...value.availability.all,
          closes: { ...closes, time: '23:59' },
        },
      },
    });
  });
  useEffect(() => {
    if (rosterKey) moveRungBell();
  }, [rosterKey]);

  if (variant === 'live')
    return (
      <StateLine>
        {t('assignWhen.liveState', {
          defaultValue: 'Starts paused. You start it from the board.',
        })}
      </StateLine>
    );

  const available = variant === 'available';
  const manualAvailable = !available && manualOffered;
  const manual = manualAvailable && value.mode === 'manual';
  const { availability } = value;
  const bellAvailable = !!periodAccess && rosters.length > 0;
  const eachStudent = !available && timesEachStudent(availability, students);
  const studentList = !available && students ? students : [];
  const scoped = perClass && rosters.length > 1;
  const eachClass = scoped && !!availability.byRoster && !eachStudent;
  const bellWindow = periodAccess?.bellWindow;
  const setAvailability = (next: AssignAvailability) =>
    onChange({ ...value, availability: next });
  // A study resource can open now and stay until the teacher ends it; Each class keeps dates.
  // Submit work can open when assigned too, with the due date flag on.
  const opensOnAssignOffered =
    !available && availability.opensOnAssign !== undefined;
  const opensNow =
    !eachClass &&
    !eachStudent &&
    (available ? !!availability.opensNow : !!availability.opensOnAssign);
  const noEnd = available && !!availability.noEnd;
  // Scheduled work can stay open until the teacher ends it.
  const closesEndedOffered =
    !available && (manualCloseOn || !!availability.closesManually);
  const closesEnded =
    !available &&
    !eachClass &&
    !eachStudent &&
    closesWhenEnded(availability, rosters.length);
  const endless = noEnd || closesEnded;
  const sharedSpec = opensNow
    ? opensFromNow(availability.all, new Date(openedAt))
    : availability.all;
  const usesBell = (spec: AvailabilitySpec) =>
    (!opensNow && spec.opens.time === 'bell') ||
    (!endless && spec.closes.time === 'bell');
  const untagged =
    periodAccess && bellAvailable && !manual
      ? rosters.filter(
          (r) =>
            !r.bellPeriod &&
            (eachStudent
              ? studentList.some(
                  (s) =>
                    s.rosterId === r.id &&
                    usesBell(specForStudent(availability, s.key))
                )
              : usesBell(
                  eachClass
                    ? specForRoster(availability, r.id)
                    : availability.all
                ))
        )
      : [];
  // Leaving a per-class or per-student time keeps only the shared one.
  const sharedOnly: AssignAvailability = {
    all: availability.all,
    allowLate: availability.allowLate,
    opensOnAssign: availability.opensOnAssign,
    closesManually: availability.closesManually,
    manualDue: availability.manualDue,
    ...(available
      ? { opensNow: availability.opensNow, noEnd: availability.noEnd }
      : {}),
  };
  const scopeButton = (
    label: string,
    onClick: () => void,
    anchor: ReturnType<typeof tourAttr>
  ) => (
    <button
      type="button"
      onClick={onClick}
      className="text-xs font-bold text-brand-blue-primary hover:underline"
      {...anchor}
    >
      {label}
    </button>
  );
  const allowLateLabel = t('assignWhen.allowLate', {
    defaultValue: 'Allow submissions after close',
  });
  const allowLateRow = (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <span className="text-sm font-medium text-slate-700">
        {allowLateLabel}
      </span>
      <Toggle
        size="sm"
        checked={availability.allowLate}
        onChange={(allowLate) =>
          setAvailability({ ...availability, allowLate })
        }
        label={allowLateLabel}
        anchor={tourAttr('assign-when.allow-late')}
      />
    </div>
  );

  return (
    <div className="space-y-3">
      {manualAvailable && (
        <div
          className="[&>div]:flex [&>div]:w-full [&>div>button]:flex-1"
          {...tourAttr('assign-when.mode')}
        >
          <SegmentedControl<AssignWhenMode>
            role="radiogroup"
            ariaLabel={t('assignWhen.title', { defaultValue: 'When' })}
            value={manual ? 'manual' : 'scheduled'}
            onChange={(mode) => onChange({ ...value, mode })}
            options={[
              {
                value: 'manual',
                label: t('assignWhen.manual', { defaultValue: 'Manual' }),
                anchor: tourFieldAttr(
                  'assign-when.mode-option',
                  'assign',
                  'manual'
                ),
              },
              {
                value: 'scheduled',
                label: t('assignWhen.scheduled', {
                  defaultValue: 'Scheduled',
                }),
                anchor: tourFieldAttr(
                  'assign-when.mode-option',
                  'assign',
                  'scheduled'
                ),
              },
            ]}
          />
        </div>
      )}

      {manual ? (
        <>
          <StateLine>
            {staff
              ? t('assignWhen.manualStateStaff', {
                  defaultValue: 'Starts paused. You start and pause it.',
                })
              : t('assignWhen.manualState', {
                  defaultValue:
                    'Starts paused. You start and pause each class.',
                })}
          </StateLine>
          {availability.manualDue && !staff && (
            <DueRow
              due={availability.manualDue}
              onChange={(manualDue) =>
                setAvailability({ ...availability, manualDue })
              }
              openedAt={openedAt}
            />
          )}
          {availability.manualDue?.kind === 'date' && !staff && allowLateRow}
        </>
      ) : (
        <>
          {eachClass && sharedOpens && (
            <SpecRows
              spec={availability.all}
              bellAvailable={bellAvailable}
              backwards={false}
              onChange={({ opens }) =>
                setAvailability({
                  ...availability,
                  all: { ...availability.all, opens },
                  byRoster: Object.fromEntries(
                    rosters.map((r) => [
                      r.id,
                      { ...specForRoster(availability, r.id), opens },
                    ])
                  ),
                })
              }
              resource={available}
              noEnd
            />
          )}
          {eachStudent ? (
            studentList.map((student) => {
              const roster = rosters.find((r) => r.id === student.rosterId);
              const spec = specForStudent(availability, student.key);
              const inClass = roster ? [roster] : [];
              return (
                <TimesFor key={student.key} name={student.name}>
                  <SpecRows
                    spec={spec}
                    bellAvailable={bellAvailable}
                    backwards={closesBeforeOpens(spec, inClass, bellWindow)}
                    closed={closesInPast(spec, inClass, bellWindow, openedAt)}
                    onChange={(next) =>
                      setAvailability({
                        ...availability,
                        byStudent: {
                          ...availability.byStudent,
                          [student.key]: next,
                        },
                      })
                    }
                  />
                </TimesFor>
              );
            })
          ) : eachClass ? (
            rosters.map((roster) => (
              <TimesFor key={roster.id} name={roster.name}>
                <SpecRows
                  spec={specForRoster(availability, roster.id)}
                  bellAvailable={bellAvailable}
                  backwards={closesBeforeOpens(
                    specForRoster(availability, roster.id),
                    [roster],
                    bellWindow
                  )}
                  closed={closesInPast(
                    specForRoster(availability, roster.id),
                    [roster],
                    bellWindow,
                    openedAt
                  )}
                  onChange={(spec) =>
                    setAvailability({
                      ...availability,
                      byRoster: { ...availability.byRoster, [roster.id]: spec },
                    })
                  }
                  resource={available}
                  hideOpens={sharedOpens}
                  noEnd={noEnd}
                />
              </TimesFor>
            ))
          ) : (
            <SpecRows
              spec={availability.all}
              bellAvailable={bellAvailable}
              backwards={
                !endless &&
                !opensNow &&
                closesBeforeOpens(sharedSpec, rosters, bellWindow)
              }
              closed={
                !endless &&
                closesInPast(availability.all, rosters, bellWindow, openedAt)
              }
              onChange={(all) => setAvailability({ ...availability, all })}
              resource={available}
              opensNow={opensNow}
              noEnd={endless}
              onOpenEnded={
                available
                  ? (next) => setAvailability({ ...availability, ...next })
                  : opensOnAssignOffered || closesEndedOffered
                    ? (next) =>
                        setAvailability({
                          ...availability,
                          ...(opensOnAssignOffered
                            ? { opensOnAssign: next.opensNow }
                            : {}),
                          ...(closesEndedOffered
                            ? { closesManually: next.noEnd }
                            : {}),
                        })
                    : undefined
              }
              opensOnly={!available && !closesEndedOffered}
              closesOnly={!available && !opensOnAssignOffered}
              endedLabel={
                available
                  ? undefined
                  : t('assignWhen.dueWhenEnded', { defaultValue: 'When ended' })
              }
            />
          )}

          {periodAccess &&
            untagged.map((roster, rowIndex) => (
              <TagPrompt
                key={roster.id}
                roster={roster}
                context={periodAccess}
                rowIndex={rowIndex}
              />
            ))}

          {(eachStudent || eachClass || scoped || studentList.length > 0) && (
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3">
              {eachStudent
                ? scopeButton(
                    t('assignWhen.sameTimeStudents', {
                      defaultValue: 'Same time for all students',
                    }),
                    () => setAvailability(sharedOnly),
                    tourAttr('assign-when.student-scope')
                  )
                : eachClass
                  ? scopeButton(
                      t('assignWhen.sameTime', {
                        defaultValue: 'Same time for all classes',
                      }),
                      () => setAvailability(sharedOnly),
                      tourAttr('assign-when.scope')
                    )
                  : null}
              {!eachStudent &&
                !eachClass &&
                scoped &&
                scopeButton(
                  t('assignWhen.eachTime', {
                    defaultValue: 'Different time for each class',
                  }),
                  () =>
                    setAvailability({
                      ...sharedOnly,
                      opensNow: false,
                      noEnd: false,
                      byRoster: Object.fromEntries(
                        rosters.map((r) => [
                          r.id,
                          specForRoster(availability, r.id),
                        ])
                      ),
                    }),
                  tourAttr('assign-when.scope')
                )}
              {!eachStudent &&
                !eachClass &&
                scoped &&
                studentList.length > 0 && (
                  <span
                    aria-hidden="true"
                    className="hidden h-4 w-px bg-slate-300 sm:block"
                  />
                )}
              {!eachStudent &&
                !eachClass &&
                studentList.length > 0 &&
                scopeButton(
                  t('assignWhen.eachStudentTime', {
                    defaultValue: 'Different time for each student',
                  }),
                  () =>
                    setAvailability({
                      ...sharedOnly,
                      byStudent: Object.fromEntries(
                        studentList.map((st) => [st.key, sharedSpec])
                      ),
                    }),
                  tourAttr('assign-when.student-scope')
                )}
            </div>
          )}

          {!available && !eachStudent && !closesEnded && allowLateRow}
        </>
      )}
    </div>
  );
};

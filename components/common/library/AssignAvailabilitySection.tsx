import React, { useContext, useId, useState } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { useTranslation } from 'react-i18next';
import { CalendarClock, ChevronDown, Clock, X } from 'lucide-react';
import type { ClassRoster } from '@/types';
import { Toggle } from '@/components/common/Toggle';
import {
  closesBeforeOpens,
  closesInPast,
  specForRoster,
  type AssignAvailability,
  type AvailabilityPoint,
  type AvailabilitySpec,
} from '@/utils/assignAvailability';
import type { WorkKind } from '@/utils/gradebook/gradebookCore';
import {
  TagPrompt,
  type AssignPeriodAccessContext,
} from './AssignPeriodAccessSection';
import { scaledFont } from './assignWindowUtils';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

type Side = 'opens' | 'closes';

export const PointField: React.FC<{
  label: string;
  side: Side;
  point: AvailabilityPoint;
  minDay?: string;
  bellAvailable: boolean;
  onChange: (point: AvailabilityPoint) => void;
  cqScaled?: boolean;
  wideLabel?: boolean;
  /** Offers an X that drops the date, e.g. back to Now. */
  clear?: { label: string; onClear: () => void };
  /** Tour field key; defaults to the side. */
  fieldKey?: string;
}> = ({
  label,
  side,
  point,
  minDay,
  bellAvailable,
  onChange,
  cqScaled,
  wideLabel,
  clear,
  fieldKey = side,
}) => {
  const { t } = useTranslation();
  const dateId = useId();
  const [justPicked, setJustPicked] = useState(false);
  const bellLabel =
    side === 'opens'
      ? t('assignAvailability.startOfClass', 'Start of class')
      : t('assignAvailability.endOfClass', 'End of class');
  const usesBell = bellAvailable && point.time === 'bell';
  const pickedTime = side === 'opens' ? '08:00' : '15:00';
  const timeValue =
    point.time !== 'bell' ? point.time : side === 'opens' ? '00:00' : '23:59';
  const text = cqScaled ? '' : 'text-sm';
  const row = (
    <div className="flex items-center gap-2">
      <label
        htmlFor={dateId}
        className={`${wideLabel ? 'w-28' : 'w-14'} shrink-0 font-semibold text-slate-700 ${text}`}
        style={scaledFont(cqScaled, 14, 5.5)}
      >
        {label}
      </label>
      <div
        className={`flex h-8 items-stretch rounded-lg border border-slate-300 bg-white text-slate-800 focus-within:border-brand-blue-primary [@container(max-width:26rem)]:h-auto [@container(max-width:26rem)]:min-w-0 [@container(max-width:26rem)]:flex-1 [@container(max-width:26rem)]:flex-wrap ${text}`}
        style={scaledFont(cqScaled, 14, 5.5)}
      >
        <span className="flex items-center border-r border-slate-200 pl-2.5 pr-1.5 [@container(max-width:26rem)]:h-8 [@container(max-width:26rem)]:flex-1 [@container(max-width:26rem)]:border-r-0">
          <input
            id={dateId}
            type="date"
            required
            min={minDay}
            value={point.day}
            onChange={(e) => {
              if (e.target.value) onChange({ ...point, day: e.target.value });
            }}
            {...tourFieldAttr('assign-availability.date', 'assign', fieldKey)}
            className="w-33 bg-transparent focus:outline-hidden"
          />
        </span>
        <span className="relative flex w-40 items-center gap-1.5 pl-2.5 pr-2 [@container(max-width:26rem)]:h-8 [@container(max-width:26rem)]:w-full [@container(max-width:26rem)]:border-t [@container(max-width:26rem)]:border-slate-200">
          {usesBell ? (
            <>
              <Clock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <select
                aria-label={t('assignAvailability.timeFor', '{{label}} time', {
                  label,
                })}
                value="bell"
                onChange={(e) => {
                  if (e.target.value !== 'time') return;
                  setJustPicked(true);
                  onChange({ ...point, time: pickedTime });
                }}
                {...tourFieldAttr(
                  'assign-availability.time',
                  'assign',
                  fieldKey
                )}
                className="min-w-0 flex-1 appearance-none bg-transparent pr-4 focus:outline-hidden"
              >
                <option value="bell">{bellLabel}</option>
                <option value="time">
                  {t('assignAvailability.setTime', 'Set a time')}
                </option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400" />
            </>
          ) : (
            <>
              <input
                type="time"
                required
                aria-label={t('assignAvailability.timeFor', '{{label}} time', {
                  label,
                })}
                autoFocus={justPicked}
                {...tourFieldAttr(
                  'assign-availability.time',
                  'assign',
                  fieldKey
                )}
                value={timeValue}
                onChange={(e) => {
                  if (e.target.value)
                    onChange({ ...point, time: e.target.value });
                }}
                className="min-w-0 flex-1 bg-transparent focus:outline-hidden"
              />
              {bellAvailable && (
                <button
                  type="button"
                  aria-label={bellLabel}
                  title={bellLabel}
                  onClick={() => onChange({ ...point, time: 'bell' })}
                  {...tourFieldAttr(
                    'assign-availability.bell',
                    'assign',
                    fieldKey
                  )}
                  className="rounded-sm p-0.5 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </>
          )}
        </span>
      </div>
      {clear && (
        <button
          type="button"
          aria-label={clear.label}
          title={clear.label}
          onClick={clear.onClear}
          {...tourFieldAttr(
            'assign-availability.open-ended',
            'assign',
            fieldKey
          )}
          className="touch-target-expand rounded-sm p-0.5 text-slate-400 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
  // On a narrow card the time field wraps under the date instead of running past the edge.
  return cqScaled ? (
    row
  ) : (
    <div className="[container-type:inline-size]">{row}</div>
  );
};

/** A study resource point with no date: opens now, or stays until the teacher ends it. */
export const OpenEndedField: React.FC<{
  label: string;
  side: Side;
  valueLabel: string;
  onSetDate: () => void;
  wideLabel?: boolean;
  /** The menu's other choice; defaults to "Set a date". */
  setDateLabel?: string;
  /** Tour anchor; defaults to the open-ended field's. */
  anchor?: Record<string, string>;
}> = ({
  label,
  side,
  valueLabel,
  onSetDate,
  wideLabel,
  setDateLabel,
  anchor,
}) => {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <label
        htmlFor={id}
        className={`${wideLabel ? 'w-28' : 'w-14'} shrink-0 text-sm font-semibold text-slate-700`}
      >
        {label}
      </label>
      <span className="relative flex h-8 w-44 items-center gap-1.5 rounded-lg border border-slate-300 bg-white pl-2.5 pr-2 text-sm text-slate-800 focus-within:border-brand-blue-primary">
        <CalendarClock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        <select
          id={id}
          value="open"
          onChange={(e) => {
            if (e.target.value === 'date') onSetDate();
          }}
          {...(anchor ??
            tourFieldAttr('assign-availability.open-ended', 'assign', side))}
          className="min-w-0 flex-1 appearance-none bg-transparent pr-4 focus:outline-hidden"
        >
          <option value="open">{valueLabel}</option>
          <option value="date">
            {setDateLabel ?? t('assignAvailability.setDate', 'Set a date')}
          </option>
        </select>
        <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400" />
      </span>
    </div>
  );
};

export const SpecRows: React.FC<{
  spec: AvailabilitySpec;
  bellAvailable: boolean;
  backwards: boolean;
  /** The close is already in the past, so students would never see it. */
  closed?: boolean;
  onChange: (spec: AvailabilitySpec) => void;
  cqScaled?: boolean;
  resource?: boolean;
  noEnd?: boolean;
  hideOpens?: boolean;
  /** A study resource that opens as soon as it's assigned. */
  opensNow?: boolean;
  /** Offers Now / Manually ended in place of the dates; absent keeps the dates fixed. */
  onOpenEnded?: (next: { opensNow: boolean; noEnd: boolean }) => void;
  /** Only Opens offers Now; Closes keeps its date. */
  opensOnly?: boolean;
  /** Only Closes offers its open-ended choice; Opens keeps its date. */
  closesOnly?: boolean;
  /** Closes' open-ended choice; defaults to "Manually ended". */
  endedLabel?: string;
}> = ({
  spec,
  bellAvailable,
  backwards,
  closed,
  onChange,
  cqScaled,
  resource,
  noEnd,
  hideOpens,
  opensNow,
  onOpenEnded,
  opensOnly,
  closesOnly,
  endedLabel,
}) => {
  const { t } = useTranslation();
  const openEnded = !!onOpenEnded;
  const closesOpenEnded = openEnded && !opensOnly;
  const opensOpenEnded = openEnded && !closesOnly;
  const setOpenEnded = (next: { opensNow?: boolean; noEnd?: boolean }) =>
    onOpenEnded?.({
      opensNow: next.opensNow ?? !!opensNow,
      noEnd: next.noEnd ?? !!noEnd,
    });
  const untilLabel = resource
    ? t('assignAvailability.availableUntil', 'Available until')
    : t('assignAvailability.closes', 'Closes');
  const nowLabel = t('assignAvailability.now', 'Now');
  const endsLabel =
    endedLabel ?? t('assignAvailability.manuallyEnded', 'Manually ended');
  return (
    <div className="space-y-2">
      {!hideOpens && opensOpenEnded && opensNow && (
        <OpenEndedField
          label={t('assignAvailability.opens', 'Opens')}
          side="opens"
          valueLabel={nowLabel}
          onSetDate={() => setOpenEnded({ opensNow: false })}
          wideLabel={resource}
        />
      )}
      {!hideOpens && !(opensOpenEnded && opensNow) && (
        <PointField
          label={t('assignAvailability.opens', 'Opens')}
          side="opens"
          point={spec.opens}
          wideLabel={resource}
          bellAvailable={bellAvailable}
          onChange={(opens) => {
            const closes =
              spec.closes.day < opens.day
                ? { ...spec.closes, day: opens.day }
                : spec.closes;
            onChange({ opens, closes });
          }}
          cqScaled={cqScaled}
          clear={
            opensOpenEnded
              ? {
                  label: nowLabel,
                  onClear: () => setOpenEnded({ opensNow: true }),
                }
              : undefined
          }
        />
      )}
      {closesOpenEnded && noEnd && (
        <OpenEndedField
          label={untilLabel}
          side="closes"
          valueLabel={endsLabel}
          onSetDate={() => setOpenEnded({ noEnd: false })}
          wideLabel={resource}
        />
      )}
      {!noEnd && (
        <PointField
          label={untilLabel}
          side="closes"
          point={spec.closes}
          minDay={opensNow ? undefined : spec.opens.day}
          wideLabel={resource}
          bellAvailable={bellAvailable}
          onChange={(closes) => onChange({ ...spec, closes })}
          cqScaled={cqScaled}
          clear={
            closesOpenEnded
              ? {
                  label: endsLabel,
                  onClear: () => setOpenEnded({ noEnd: true }),
                }
              : undefined
          }
        />
      )}
      {backwards && !noEnd && (
        <p
          role="alert"
          className={`font-medium text-brand-red-primary ${cqScaled ? '' : 'text-xs'}`}
          style={scaledFont(cqScaled, 12, 4.5)}
        >
          {t('assignAvailability.closesBeforeOpens', 'Closes before it opens.')}
        </p>
      )}
      {closed && !backwards && !noEnd && (
        <p
          role="alert"
          className={`font-medium text-brand-red-primary ${cqScaled ? '' : 'text-xs'}`}
          style={scaledFont(cqScaled, 12, 4.5)}
        >
          {t('assignAvailability.alreadyClosed', 'Already closed.')}
        </p>
      )}
    </div>
  );
};

const WorkKindToggle: React.FC<{
  value: WorkKind;
  onChange: (next: WorkKind) => void;
  cqScaled?: boolean;
}> = ({ value, onChange, cqScaled }) => {
  const { t } = useTranslation();
  const options: { id: WorkKind; label: string; hint: string }[] = [
    {
      id: 'work',
      label: t('assignAvailability.submissionsEnabled', 'Submissions Enabled'),
      hint: t(
        'assignAvailability.submissionsHint',
        'Students will submit this activity for grading. Unsubmitted assignments will be marked as missing or expired automatically.'
      ),
    },
    {
      id: 'resource',
      label: t('assignAvailability.studyResource', 'Study Resource'),
      hint: t(
        'assignAvailability.studyResourceHint',
        'Students can access this resource until it closes. Some activities allow you to track their progress, but students do not submit their work.'
      ),
    },
  ];
  return (
    <div
      role="radiogroup"
      aria-label={t('assignAvailability.workKind', 'Student work')}
      className="grid grid-cols-2 rounded-lg bg-slate-100 p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          title={option.hint}
          onClick={() => onChange(option.id)}
          {...tourFieldAttr(
            'assign-availability.work-kind',
            'assign',
            option.id
          )}
          className={`rounded-md px-2 py-1 font-semibold ${cqScaled ? '' : 'text-xs'} ${
            value === option.id
              ? 'bg-white text-slate-800 shadow-xs'
              : 'text-slate-600 hover:text-slate-800'
          }`}
          style={scaledFont(cqScaled, 12, 4.5)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
};

/** Opens, closes and late work for an assignment, for all checked classes or each one. */
export const AssignAvailabilitySection: React.FC<{
  value: AssignAvailability;
  onChange: (next: AssignAvailability) => void;
  /** The checked classes. */
  rosters: ClassRoster[];
  periodAccess?: AssignPeriodAccessContext;
  /** False hides "All classes / Each class". */
  eachClass?: boolean;
  /** Each class keeps one Opens for all classes, where only one open time can be saved. */
  sharedOpens?: boolean;
  cqScaled?: boolean;
  /** The kind this assignment saves as. */
  workKind?: WorkKind;
  /** Set when the teacher may switch; also receives the availability that fits the new kind. */
  onWorkKindChange?: (next: WorkKind, availability: AssignAvailability) => void;
}> = ({
  value,
  onChange,
  rosters,
  periodAccess,
  eachClass: eachClassAllowed = true,
  sharedOpens = false,
  cqScaled,
  workKind,
  onWorkKindChange,
}) => {
  const { t } = useTranslation();
  const bellAvailable = !!periodAccess && rosters.length > 0;
  const resource = workKind === 'resource';
  const noEnd = resource && !!value.noEnd;
  const scoped = eachClassAllowed && rosters.length > 1;
  const eachClass = !!value.byRoster && scoped;
  const auth = useContext(AuthContext);
  // Submit work can stay open until the teacher ends it.
  const endedOffered =
    !resource &&
    !eachClass &&
    (auth?.canAccessFeature?.('assign-manual-close') === true ||
      !!value.closesManually);
  const closesEnded = endedOffered && !!value.closesManually;
  const usesBell = (spec: AvailabilitySpec) =>
    spec.opens.time === 'bell' || spec.closes.time === 'bell';
  const bellWindow = periodAccess?.bellWindow;
  const [openedAt] = useState(() => Date.now());
  const untagged =
    periodAccess && bellAvailable
      ? rosters.filter(
          (r) =>
            !r.bellPeriod &&
            usesBell(eachClass ? specForRoster(value, r.id) : value.all)
        )
      : [];

  return (
    <div className="space-y-2.5 border-t border-slate-200/70 pt-3">
      <div className="flex items-center justify-between gap-2">
        <span
          className={`flex items-center gap-2 font-bold text-brand-blue-dark ${cqScaled ? '' : 'text-sm'}`}
          style={scaledFont(cqScaled, 14, 5.5)}
        >
          <CalendarClock className="h-4 w-4 text-brand-blue-primary" />
          {t('assignAvailability.title', 'Availability & Due Date')}
        </span>
        {scoped && (
          <span className="relative flex items-center">
            <select
              aria-label={t('assignAvailability.scope', 'Dates for')}
              {...tourAttr('assign-availability.scope')}
              value={eachClass ? 'each' : 'all'}
              onChange={(e) =>
                onChange(
                  e.target.value === 'each'
                    ? {
                        ...value,
                        byRoster: Object.fromEntries(
                          rosters.map((r) => [r.id, specForRoster(value, r.id)])
                        ),
                      }
                    : { all: value.all, allowLate: value.allowLate }
                )
              }
              className={`appearance-none bg-transparent pr-4 font-semibold text-brand-blue-primary focus:outline-hidden ${cqScaled ? '' : 'text-xs'}`}
              style={scaledFont(cqScaled, 12, 4.5)}
            >
              <option value="all">
                {t('assignAvailability.allClasses', 'All classes')}
              </option>
              <option value="each">
                {t('assignAvailability.eachClass', 'Each class')}
              </option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-0 h-3.5 w-3.5 text-brand-blue-primary" />
          </span>
        )}
      </div>

      {workKind && onWorkKindChange && (
        <WorkKindToggle
          value={workKind}
          cqScaled={cqScaled}
          onChange={(next) => {
            if (next === workKind) return;
            const { noEnd: _noEnd, ...rest } = value;
            onWorkKindChange(
              next,
              next === 'resource' ? { ...rest, noEnd: true } : rest
            );
          }}
        />
      )}

      {eachClass && sharedOpens && (
        <SpecRows
          spec={value.all}
          bellAvailable={bellAvailable}
          backwards={false}
          onChange={({ opens }) =>
            onChange({
              ...value,
              all: { ...value.all, opens },
              byRoster: Object.fromEntries(
                rosters.map((r) => [
                  r.id,
                  { ...specForRoster(value, r.id), opens },
                ])
              ),
            })
          }
          cqScaled={cqScaled}
          resource={resource}
          noEnd
        />
      )}
      {eachClass ? (
        rosters.map((roster) => (
          <div key={roster.id} className="space-y-2">
            <p
              className={`truncate font-bold text-slate-600 ${cqScaled ? '' : 'text-xs'}`}
              style={scaledFont(cqScaled, 12, 4.5)}
            >
              {roster.name}
            </p>
            <SpecRows
              spec={specForRoster(value, roster.id)}
              bellAvailable={bellAvailable}
              backwards={closesBeforeOpens(
                specForRoster(value, roster.id),
                [roster],
                bellWindow
              )}
              closed={closesInPast(
                specForRoster(value, roster.id),
                [roster],
                bellWindow,
                openedAt
              )}
              onChange={(spec) =>
                onChange({
                  ...value,
                  byRoster: { ...value.byRoster, [roster.id]: spec },
                })
              }
              cqScaled={cqScaled}
              resource={resource}
              noEnd={noEnd}
              hideOpens={sharedOpens}
            />
          </div>
        ))
      ) : (
        <SpecRows
          spec={value.all}
          bellAvailable={bellAvailable}
          backwards={
            !closesEnded && closesBeforeOpens(value.all, rosters, bellWindow)
          }
          closed={
            !closesEnded &&
            closesInPast(value.all, rosters, bellWindow, openedAt)
          }
          onChange={(all) => onChange({ ...value, all })}
          cqScaled={cqScaled}
          resource={resource}
          noEnd={noEnd || closesEnded}
          onOpenEnded={
            endedOffered
              ? (next) => onChange({ ...value, closesManually: next.noEnd })
              : undefined
          }
          closesOnly={endedOffered}
          endedLabel={
            endedOffered
              ? t('assignWhen.dueWhenEnded', { defaultValue: 'When ended' })
              : undefined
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

      {!closesEnded && (
        <div className="flex items-center justify-between gap-2 pt-1">
          <span
            className={`font-semibold text-slate-700 ${cqScaled ? '' : 'text-sm'}`}
            style={scaledFont(cqScaled, 14, 5.5)}
          >
            {resource
              ? t('assignAvailability.noEndDate', 'No end date')
              : t(
                  'assignAvailability.allowLate',
                  'Allow submissions after close'
                )}
          </span>
          {resource ? (
            <Toggle
              size="xs"
              showLabels={false}
              checked={noEnd}
              onChange={(next) => {
                const { noEnd: _noEnd, ...rest } = value;
                onChange(next ? { ...rest, noEnd: true } : rest);
              }}
              label={t('assignAvailability.noEndDate', 'No end date')}
              anchor={tourAttr('assign-availability.no-end')}
            />
          ) : (
            <Toggle
              size="xs"
              showLabels={false}
              checked={value.allowLate}
              onChange={(allowLate) => onChange({ ...value, allowLate })}
              label={t(
                'assignAvailability.allowLate',
                'Allow submissions after close'
              )}
              anchor={tourAttr('assign-availability.allow-late')}
            />
          )}
        </div>
      )}
    </div>
  );
};

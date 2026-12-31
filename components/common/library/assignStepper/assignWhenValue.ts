import type { TFunction } from 'i18next';
import {
  availabilityBackwards,
  closesWhenEnded,
  defaultAvailability,
  manualDueAt,
  type AssignAvailability,
  type AssignWhenMode,
  timesEachStudent,
  type AvailabilityStudent,
  type BellWindowFn,
} from '@/utils/assignAvailability';
import type { PeriodRoster } from '@/utils/periodPlan';
import type { WorkKind } from '@/functions/src/shared/gradebookCore';
import type { AssignActivity } from './assignSteps';

export type AssignWhenVariant = 'when' | 'available' | 'live';

export interface AssignWhenValue {
  mode: AssignWhenMode;
  availability: AssignAvailability;
}

export function defaultWhenValue({
  activity,
  now = new Date(),
  bellAvailable,
  manualAvailable,
}: {
  activity: AssignActivity;
  now?: Date;
  bellAvailable: boolean;
  manualAvailable: boolean;
}): AssignWhenValue {
  return {
    mode:
      activity === 'quiz' && manualAvailable && bellAvailable
        ? 'manual'
        : 'scheduled',
    availability: {
      ...defaultAvailability(now, bellAvailable),
      opensNow: true,
      noEnd: true,
    },
  };
}

const formatDay = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
};

const formatClock = (time: string): string => {
  const [h, m] = time.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
};

type FormatWhenOptions = {
  variant: AssignWhenVariant;
  rosterCount: number;
  manualAvailable: boolean;
  staff?: boolean;
  students?: readonly AvailabilityStudent[];
  t: TFunction;
};

export function formatWhenValue(
  value: AssignWhenValue,
  options: FormatWhenOptions
): string {
  const base = formatWhenBase(value, options);
  const { variant, manualAvailable, staff = false, t } = options;
  if (variant !== 'when' || !value.availability.allowLate) return base;
  const manual = value.mode === 'manual' && manualAvailable;
  const lateShows = manual
    ? !staff && value.availability.manualDue?.kind === 'date'
    : !timesEachStudent(value.availability, options.students) &&
      !closesWhenEnded(value.availability, options.rosterCount);
  return lateShows
    ? t('assignWhen.lateAllowedValue', {
        when: base,
        defaultValue: '{{when}}, late allowed',
      })
    : base;
}

function formatWhenBase(
  value: AssignWhenValue,
  {
    variant,
    rosterCount,
    manualAvailable,
    staff = false,
    students,
    t,
  }: FormatWhenOptions
): string {
  if (variant === 'live')
    return t('assignWhen.liveValue', {
      defaultValue: 'You start it from the board',
    });
  const due = value.availability.manualDue;
  if (
    variant === 'when' &&
    value.mode === 'manual' &&
    manualAvailable &&
    due &&
    !staff
  )
    return due.kind === 'date'
      ? t('assignWhen.manualDueValue', {
          dueDay: formatDay(due.day),
          dueTime: formatClock(due.time),
          defaultValue: 'Manual, due {{dueDay}}, {{dueTime}}',
        })
      : t('assignWhen.manualDueEndedValue', {
          defaultValue: 'Manual, due when ended',
        });
  if (variant === 'when' && value.mode === 'manual' && manualAvailable)
    return staff
      ? t('assignWhen.manualValueStaff', {
          defaultValue: 'Manual. You start and pause it.',
        })
      : t('assignWhen.manualValue', {
          defaultValue: 'Manual. You start and pause each class.',
        });
  const available = variant === 'available';
  if (!available && timesEachStudent(value.availability, students))
    return t('assignWhen.openEachStudent', {
      defaultValue: 'Open on different dates for each student',
    });
  if (value.availability.byRoster && rosterCount > 1)
    return available
      ? t('assignWhen.availableEach', {
          defaultValue: 'Available on different dates for each class',
        })
      : t('assignWhen.openEach', {
          defaultValue: 'Open on different dates for each class',
        });
  const { opens, closes } = value.availability.all;
  const openPoint = {
    openDay: formatDay(opens.day),
    openTime:
      opens.time === 'bell'
        ? t('assignWhen.startOfClass', { defaultValue: 'start of class' })
        : formatClock(opens.time),
  };
  const closePoint = {
    closeDay: formatDay(closes.day),
    closeTime:
      closes.time === 'bell'
        ? t('assignWhen.endOfClass', { defaultValue: 'end of class' })
        : formatClock(closes.time),
  };
  const vars = { ...openPoint, ...closePoint };
  if (available) {
    const { opensNow, noEnd } = value.availability;
    if (opensNow && noEnd)
      return t('assignWhen.availableNowOpenEnded', {
        defaultValue: 'Available now until manually ended',
      });
    if (opensNow)
      return t('assignWhen.availableNowUntil', {
        ...closePoint,
        defaultValue: 'Available now until {{closeDay}}, {{closeTime}}',
      });
    if (noEnd)
      return t('assignWhen.availableFromOpenEnded', {
        ...openPoint,
        defaultValue:
          'Available {{openDay}}, {{openTime}} until manually ended',
      });
    return t('assignWhen.availableRange', {
      ...vars,
      defaultValue:
        'Available {{openDay}}, {{openTime}} to {{closeDay}}, {{closeTime}}',
    });
  }
  if (closesWhenEnded(value.availability, rosterCount))
    return value.availability.opensOnAssign
      ? t('assignWhen.openNowUntilEnded', {
          defaultValue: 'Open now until ended',
        })
      : t('assignWhen.openFromUntilEnded', {
          ...openPoint,
          defaultValue: 'Open {{openDay}}, {{openTime}} until ended',
        });
  if (value.availability.opensOnAssign)
    return t('assignWhen.openNowUntil', {
      ...closePoint,
      defaultValue: 'Open now to {{closeDay}}, {{closeTime}}',
    });
  return t('assignWhen.openRange', {
    ...vars,
    defaultValue:
      'Open {{openDay}}, {{openTime}} to {{closeDay}}, {{closeTime}}',
  });
}

export function whenBackwards(
  when: AssignWhenValue,
  rosters: readonly PeriodRoster[],
  bellWindow: BellWindowFn | undefined,
  workKind?: WorkKind,
  now: number = Date.now(),
  students?: readonly AvailabilityStudent[]
): boolean {
  if (when.mode === 'manual' && workKind !== 'resource') {
    const due = manualDueAt(when.availability.manualDue);
    return due != null && due <= now;
  }
  return availabilityBackwards(
    { availability: when.availability, workKind },
    rosters,
    bellWindow,
    students,
    new Date(now)
  );
}

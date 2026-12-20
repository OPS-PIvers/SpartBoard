import { useContext, useState } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import {
  useLastAssignSettings,
  resetLastAssignSettingsCache,
  type LastAssignSettingsSpec,
} from '@/hooks/useLastAssignSettings';
import type { AssignWhenValue } from '@/components/common/library/assignStepper/assignWhenValue';
import type { AssignActivity } from '@/components/common/library/assignStepper/assignSteps';
import { getLocalIsoDate } from '@/utils/localDate';
import {
  manualDueAt,
  rollDefaultClose,
  type ManualDue,
} from '@/utils/assignAvailability';

export const lastAssignWhenField = (activity: AssignActivity): string =>
  `lastAssignWhen_${activity}`;

export const DEFAULT_DUE_TIME = '23:59';

export interface LastAssignWhen {
  mode: 'manual' | 'scheduled';
  allowLate: boolean;
  manualLate: boolean;
  opens: 'now' | 'date';
  closes: 'date' | 'ended';
  due: 'ended' | 'date';
  dueTime: string;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function parseLastAssignWhen(raw: unknown): LastAssignWhen | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.mode !== 'manual' && r.mode !== 'scheduled') return null;
  return {
    mode: r.mode,
    allowLate: r.allowLate === true,
    manualLate: r.manualLate === true,
    opens: r.opens === 'date' ? 'date' : 'now',
    closes: r.closes === 'ended' ? 'ended' : 'date',
    due: r.due === 'date' ? 'date' : 'ended',
    dueTime:
      typeof r.dueTime === 'string' && TIME_RE.test(r.dueTime)
        ? r.dueTime
        : DEFAULT_DUE_TIME,
  };
}

const ACTIVITIES: readonly AssignActivity[] = [
  'quiz',
  'video',
  'gl',
  'flashcards',
  'miniapp',
  'writing',
];

const WHEN_SPECS = Object.fromEntries(
  ACTIVITIES.map((activity) => [
    activity,
    {
      field: lastAssignWhenField(activity),
      parse: parseLastAssignWhen,
      logTag: 'useLastAssignWhen',
    },
  ])
) as Record<AssignActivity, LastAssignSettingsSpec<LastAssignWhen>>;

export function resetLastAssignWhenCache(): void {
  ACTIVITIES.forEach((a) =>
    resetLastAssignSettingsCache(lastAssignWhenField(a))
  );
}

export function nextDue(time: string, now: Date): ManualDue {
  const today = getLocalIsoDate(now);
  const at = manualDueAt({ kind: 'date', day: today, time });
  if (at == null || at > now.getTime())
    return { kind: 'date', day: today, time };
  const tomorrow = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1
  );
  return { kind: 'date', day: getLocalIsoDate(tomorrow), time };
}

export function withRememberedWhen(
  seed: AssignWhenValue,
  last: LastAssignWhen | null,
  now: Date = new Date(),
  manualDue = true
): AssignWhenValue {
  const due = last?.due ?? 'ended';
  return {
    mode: last?.mode ?? seed.mode,
    availability: {
      ...seed.availability,
      allowLate: !last
        ? seed.availability.allowLate
        : last.mode === 'manual'
          ? last.manualLate
          : last.allowLate,
      opensOnAssign: (last?.opens ?? 'now') === 'now',
      closesManually: last?.closes === 'ended',
      manualDue: !manualDue
        ? undefined
        : due === 'date'
          ? nextDue(last?.dueTime ?? DEFAULT_DUE_TIME, now)
          : { kind: 'ended', time: last?.dueTime ?? DEFAULT_DUE_TIME },
    },
  };
}

export function lastWhenFrom(
  value: AssignWhenValue,
  previous: LastAssignWhen | null
): LastAssignWhen {
  const due = value.availability.manualDue;
  const manual = value.mode === 'manual';
  const late = value.availability.allowLate;
  return {
    mode: value.mode,
    allowLate: manual ? (previous?.allowLate ?? false) : late,
    manualLate: manual ? late : (previous?.manualLate ?? false),
    opens: value.availability.opensOnAssign === false ? 'date' : 'now',
    closes: manual
      ? (previous?.closes ?? 'date')
      : value.availability.closesManually && !value.availability.byRoster
        ? 'ended'
        : 'date',
    due: due?.kind ?? previous?.due ?? 'ended',
    dueTime: due?.time ?? previous?.dueTime ?? DEFAULT_DUE_TIME,
  };
}

export interface AssignWhenState {
  when: AssignWhenValue;
  setWhen: (next: AssignWhenValue) => void;
  reseed: (seed: AssignWhenValue) => void;
  remember: (value: AssignWhenValue) => void;
}

export function useAssignWhen(
  activity: AssignActivity,
  seed: () => AssignWhenValue,
  { manualDue = false }: { manualDue?: boolean } = {}
): AssignWhenState {
  const auth = useContext(AuthContext);
  const last = useLastAssignSettings(
    WHEN_SPECS[activity],
    auth?.user?.uid,
    true
  );
  const [state, setState] = useState<{
    seed: AssignWhenValue;
    edited: AssignWhenValue | null;
  }>(() => ({ seed: seed(), edited: null }));
  const now = new Date();
  const base =
    state.edited ??
    withRememberedWhen(state.seed, last.lastUsed, now, manualDue);
  const rolled = rollDefaultClose(base.availability, now);
  const when =
    rolled === base.availability ? base : { ...base, availability: rolled };
  return {
    when,
    setWhen: (next) => setState((s) => ({ ...s, edited: next })),
    reseed: (next) => setState({ seed: next, edited: null }),
    remember: (value) => {
      if (last.loaded) last.save(lastWhenFrom(value, last.lastUsed));
    },
  };
}

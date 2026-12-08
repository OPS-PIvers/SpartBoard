import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { combineDateAndTime } from '@/utils/localDate';
import { StudentTimeRow } from '@/components/widgets/QuizWidget/components/monitor/StudentTimeRow';
import { timeFields } from '@/components/widgets/QuizWidget/components/monitor/studentTimeFormat';
import type { MakeUpStudent } from './useMakeUpStudents';

type Fields = { day: string; time: string };
export interface MakeUpTime {
  from: number;
  until: number;
}

export interface MakeUpDialogProps {
  title: string;
  classLabel: string;
  /** The dialog title; defaults to Close and the class. */
  heading?: string;
  /** Null while the students load. */
  students: MakeUpStudent[] | null;
  /** M3: the class's next meeting, the default for every ticked student. */
  defaultTime: MakeUpTime;
  /** M5: "1 of 2" when one close covers several assignments. */
  step?: string;
  accent?: string;
  nowMs: number;
  /** Closes the class without scheduling anyone. */
  onSkip: () => Promise<void> | void;
  /** Schedules the ticked students, then closes the class. */
  onSchedule: (times: Record<string, MakeUpTime>) => Promise<void>;
  /** Leaves the class open. */
  onCancel: () => void;
}

const BUTTON =
  'px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed';

const toTime = (opens: Fields, closes: Fields): MakeUpTime | null => {
  const from = combineDateAndTime(opens.day, opens.time);
  const until = combineDateAndTime(closes.day, closes.time);
  return from != null && until != null ? { from, until } : null;
};

const timeError = (t: MakeUpTime | null, nowMs: number): string | null =>
  !t
    ? 'Enter a date and time.'
    : t.until <= t.from
      ? 'Closes must be after Opens.'
      : t.until <= nowMs
        ? 'Closes must be in the future.'
        : null;

/** M1 to M3: after Close, schedule the students who didn't submit for a later time. */
export const MakeUpDialog: React.FC<MakeUpDialogProps> = ({
  title,
  classLabel,
  heading,
  students,
  defaultTime,
  step,
  accent,
  nowMs,
  onSkip,
  onSchedule,
  onCancel,
}) => {
  // M2: students who didn't start are ticked; students who started are not.
  const [ticked, setTicked] = useState<ReadonlySet<string> | null>(null);
  const picked =
    ticked ??
    new Set((students ?? []).filter((s) => !s.started).map((s) => s.uid));
  const [each, setEach] = useState(false);
  const [shared, setShared] = useState(() => ({
    opens: timeFields(defaultTime.from),
    closes: timeFields(defaultTime.until),
  }));
  const [own, setOwn] = useState<
    Record<string, { opens: Fields; closes: Fields }>
  >({});
  const [busy, setBusy] = useState(false);

  const fieldsFor = (uid: string) => own[uid] ?? shared;
  const chosen = (students ?? []).filter((s) => picked.has(s.uid));
  const times: Record<string, MakeUpTime | null> = Object.fromEntries(
    chosen.map((s) => {
      const f = each ? fieldsFor(s.uid) : shared;
      return [s.uid, toTime(f.opens, f.closes)];
    })
  );
  const errors = chosen
    .map((s) => timeError(times[s.uid], nowMs))
    .filter((e): e is string => e != null);

  const toggle = (uid: string) => {
    const next = new Set(picked);
    if (next.has(uid)) next.delete(uid);
    else next.add(uid);
    setTicked(next);
  };
  const run = async (fn: () => Promise<void> | void) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const timeRows = (
    value: { opens: Fields; closes: Fields },
    set: (next: { opens: Fields; closes: Fields }) => void,
    field: string
  ) => (
    <div className="space-y-2">
      <StudentTimeRow
        label="Opens"
        value={value.opens}
        onChange={(opens) =>
          set({
            opens,
            closes:
              value.closes.day < opens.day
                ? { ...value.closes, day: opens.day }
                : value.closes,
          })
        }
        dateAnchor={tourFieldAttr('make-up.opens-date', 'quiz', field)}
        timeAnchor={tourFieldAttr('make-up.opens-time', 'quiz', field)}
      />
      <StudentTimeRow
        label="Closes"
        value={value.closes}
        onChange={(closes) => set({ ...value, closes })}
        dateAnchor={tourFieldAttr('make-up.closes-date', 'quiz', field)}
        timeAnchor={tourFieldAttr('make-up.closes-time', 'quiz', field)}
      />
    </div>
  );

  return (
    <Modal
      accent={accent}
      isOpen
      onClose={busy ? () => undefined : onCancel}
      title={heading ?? `Close ${classLabel}`}
      ariaLabel={`Close ${classLabel} for ${title}`}
      zIndex="z-modal-deep"
      maxWidth="max-w-lg"
      contentClassName="px-6 pb-4"
      footer={
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => void run(onSkip)}
            disabled={busy}
            {...tourAttr('make-up.skip')}
            className={`${BUTTON} border border-slate-200 text-slate-700 hover:bg-slate-50`}
          >
            Skip
          </button>
          <button
            type="button"
            onClick={() =>
              void run(() =>
                onSchedule(
                  Object.fromEntries(
                    Object.entries(times).filter(
                      (e): e is [string, MakeUpTime] => e[1] != null
                    )
                  )
                )
              )
            }
            disabled={busy || chosen.length === 0 || errors.length > 0}
            {...tourAttr('make-up.schedule')}
            className={`${BUTTON} bg-brand-blue-primary text-white hover:bg-brand-blue-dark`}
          >
            Schedule
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <p className="min-w-0 font-semibold text-slate-800 [overflow-wrap:anywhere]">
            {title}
          </p>
          {step && (
            <span className="shrink-0 text-sm text-slate-500 tabular-nums">
              {step}
            </span>
          )}
        </div>
        <p className="text-sm text-slate-600">
          Select any students to schedule this assignment for a later time.
        </p>
        {students == null ? (
          <div className="flex justify-center py-4 text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />
          </div>
        ) : (
          <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto scroll-inset pb-1">
            {students.map((s) => {
              const on = picked.has(s.uid);
              return (
                <li key={s.uid} className="py-1.5">
                  <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggle(s.uid)}
                      // no-tour-anchor: rows exist only for real students, so no tour can count on one
                      className="h-4 w-4 accent-brand-blue-primary"
                    />
                    <span className="font-medium text-slate-800">{s.name}</span>
                    {s.started && (
                      <span className="text-slate-500">Started</span>
                    )}
                  </label>
                  {each && on && (
                    <div className="mt-2 pl-6">
                      {timeRows(
                        fieldsFor(s.uid),
                        (next) => setOwn({ ...own, [s.uid]: next }),
                        s.uid
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {!each && timeRows(shared, setShared, 'all')}
        {chosen.length > 1 && (
          <TextLinkButton
            onClick={() => {
              if (!each)
                setOwn(Object.fromEntries(chosen.map((s) => [s.uid, shared])));
              setEach(!each);
            }}
            anchor={tourAttr('make-up.each-time')}
            tone="brand"
            size="sm"
            underline
          >
            {each
              ? 'Same time for every student'
              : 'Different time for each student'}
          </TextLinkButton>
        )}
        {chosen.length > 0 && errors.length > 0 && (
          <p
            role="alert"
            className="text-sm font-semibold text-brand-red-primary"
          >
            {errors[0]}
          </p>
        )}
      </div>
    </Modal>
  );
};

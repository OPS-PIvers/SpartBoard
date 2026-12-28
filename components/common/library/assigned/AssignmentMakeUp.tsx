import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ClassRoster, HeldPass, PassHold } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { logError } from '@/utils/logError';
import { nextMeeting } from '@/hooks/usePeriodAccess';
import {
  scheduleStudents,
  readPasses,
  restorePasses,
  type PassDocs,
} from '@/utils/heldStudentTime';
import { MakeUpDialog } from './MakeUpDialog';
import {
  useMakeUpStudents,
  type MakeUpClass,
  type MakeUpTarget,
  type NobodyReason,
} from './useMakeUpStudents';

const HOUR = 3_600_000;

function fallbackTime(nowMs: number): { from: number; until: number } {
  const d = new Date(nowMs);
  d.setMinutes(0, 0, 0);
  do d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6);
  return { from: d.getTime(), until: d.getTime() + HOUR };
}

const nobodyMessage = (reason: NobodyReason, classLabel: string): string => {
  switch (reason) {
    case 'submitted':
      return 'Every student submitted.';
    case 'no-sign-in':
      return 'Only students who sign in can be scheduled.';
    case 'unavailable':
      return `Could not load the students in ${classLabel}. Try again.`;
  }
};

export interface AssignmentMakeUpProps {
  title: string;
  classLabel: string;
  accent?: string;
  target: MakeUpTarget & { rosterId: string };
  classes?: readonly MakeUpClass[];
  docs: PassDocs;
  hold?: PassHold | null;
  rosters: ClassRoster[];
  step?: string;
  scheduleOnly?: boolean;
  beforeSchedule?: () => Promise<void>;
  afterSchedule?: () => Promise<(() => Promise<void>) | void>;
  close: () => Promise<void>;
  onDone: (closed: boolean) => void;
}

export const AssignmentMakeUp: React.FC<AssignmentMakeUpProps> = ({
  title,
  classLabel,
  accent,
  target,
  classes,
  docs,
  hold,
  rosters,
  step,
  scheduleOnly = false,
  beforeSchedule,
  afterSchedule,
  close,
  onDone,
}) => {
  const [prior, setPrior] = useState<Record<string, HeldPass | null> | null>(
    null
  );
  const undoAfter = useRef<(() => Promise<void>) | null>(null);
  const { featurePermissions } = useAuth();
  const { addToast } = useDashboard();
  const [nowMs] = useState(() => Date.now());
  const { students, nobody, groups } = useMakeUpStudents(
    target,
    rosters,
    classes
  );
  const meetings = (classes?.map((c) => c.rosterId) ?? [target.rosterId])
    .map((id) => nextMeeting(id, rosters, featurePermissions, nowMs))
    .filter((m) => m != null);
  const defaultTime =
    meetings.length > 0
      ? {
          from: Math.min(...meetings.map((m) => m.openAt)),
          until: Math.max(...meetings.map((m) => m.closeAt)),
        }
      : fallbackTime(nowMs);

  const finish = async (fn: () => Promise<void>) => {
    try {
      await fn();
      onDone(true);
    } catch {
      // The close reports its own error; the dialog stays for another try.
    }
  };

  const started = useRef(false);
  const passBy = useEffectEvent(async (reason: NobodyReason) => {
    if (scheduleOnly) {
      addToast(
        nobodyMessage(reason, classLabel),
        reason === 'unavailable' ? 'error' : 'info'
      );
      onDone(reason !== 'unavailable');
      return;
    }
    try {
      await close();
    } catch {
      onDone(false);
      return;
    }
    if (reason === 'unavailable')
      addToast(
        classes
          ? `${title} is closed for all classes. Could not load the students.`
          : `${classLabel} is closed. Could not load its students.`,
        'error'
      );
    onDone(true);
  });
  useEffect(() => {
    if (!nobody || started.current) return;
    started.current = true;
    void passBy(nobody);
  }, [nobody]);
  if (nobody) return null;

  return (
    <MakeUpDialog
      title={title}
      classLabel={classLabel}
      students={students}
      groups={groups?.map((g) => ({
        label: g.label,
        students: g.students,
        note: g.nobody ? nobodyMessage(g.nobody, g.label) : null,
      }))}
      defaultTime={defaultTime}
      step={step}
      accent={accent}
      nowMs={nowMs}
      onSkip={() => finish(close)}
      heading={
        scheduleOnly
          ? `Schedule for ${classLabel}`
          : classes
            ? 'Close all classes'
            : undefined
      }
      onSchedule={async (times) => {
        const uids = Object.keys(times);
        const dropped = Object.fromEntries(
          Object.entries(prior ?? {}).filter(([uid]) => !(uid in times))
        );
        let before: Record<string, HeldPass | null> | undefined;
        try {
          before = await readPasses(docs, [...uids, ...Object.keys(dropped)]);
          if (prior === null) await beforeSchedule?.();
          await scheduleStudents(
            docs,
            times,
            scheduleOnly ? { current: hold } : undefined
          );
          if (Object.keys(dropped).length > 0)
            await restorePasses(docs, dropped);
          if (prior === null)
            undoAfter.current = (await afterSchedule?.()) ?? null;
        } catch (err) {
          logError('AssignmentMakeUp.schedule', err);
          addToast('Could not schedule the students. Try again.', 'error');
          if (before) {
            await restorePasses(docs, before).catch((e: unknown) =>
              logError('AssignmentMakeUp.unschedule', e)
            );
          }
          return;
        }
        setPrior({ ...before, ...prior });
        await finish(close);
      }}
      onCancel={() => {
        if (prior === null) return onDone(false);
        const undo = undoAfter.current;
        undoAfter.current = null;
        void Promise.resolve(undo?.())
          .catch((err: unknown) => logError('AssignmentMakeUp.undoAfter', err))
          .then(() => restorePasses(docs, prior))
          .catch((err: unknown) => logError('AssignmentMakeUp.unschedule', err))
          .finally(() => onDone(false));
      }}
    />
  );
};

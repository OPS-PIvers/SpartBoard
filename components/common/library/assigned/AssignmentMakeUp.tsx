import React, { useEffect, useRef, useState } from 'react';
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
import { useMakeUpStudents, type MakeUpTarget } from './useMakeUpStudents';

const HOUR = 3_600_000;

function fallbackTime(nowMs: number): { from: number; until: number } {
  const d = new Date(nowMs);
  d.setMinutes(0, 0, 0);
  do d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6);
  return { from: d.getTime(), until: d.getTime() + HOUR };
}

export interface AssignmentMakeUpProps {
  title: string;
  classLabel: string;
  accent?: string;
  target: MakeUpTarget & { rosterId: string };
  docs: PassDocs;
  hold?: PassHold | null;
  rosters: ClassRoster[];
  step?: string;
  scheduleOnly?: boolean;
  beforeSchedule?: () => Promise<void>;
  afterSchedule?: () => Promise<(() => Promise<void>) | void>;
  onNobody?: () => void;
  close: () => Promise<void>;
  onDone: (closed: boolean) => void;
}

export const AssignmentMakeUp: React.FC<AssignmentMakeUpProps> = ({
  title,
  classLabel,
  accent,
  target,
  docs,
  hold,
  rosters,
  step,
  scheduleOnly = false,
  beforeSchedule,
  afterSchedule,
  onNobody,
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
  const students = useMakeUpStudents(target, rosters);
  const meeting = nextMeeting(
    target.rosterId,
    rosters,
    featurePermissions,
    nowMs
  );
  const defaultTime = meeting
    ? { from: meeting.openAt, until: meeting.closeAt }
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
  const empty = students != null && students.length === 0;
  useEffect(() => {
    if (!empty || started.current) return;
    started.current = true;
    if (onNobody) {
      onNobody();
      return;
    }
    void close().then(
      () => onDone(true),
      () => onDone(false)
    );
  }, [empty, close, onDone, onNobody]);
  if (empty) return null;

  return (
    <MakeUpDialog
      title={title}
      classLabel={classLabel}
      students={students}
      defaultTime={defaultTime}
      step={step}
      accent={accent}
      nowMs={nowMs}
      onSkip={() => finish(close)}
      heading={scheduleOnly ? `Schedule for ${classLabel}` : undefined}
      onSchedule={async (times) => {
        const uids = Object.keys(times);
        if (prior === null) {
          let before: Record<string, HeldPass | null> | undefined;
          try {
            before = await readPasses(docs, uids);
            await beforeSchedule?.();
            await scheduleStudents(
              docs,
              times,
              scheduleOnly ? { current: hold } : undefined
            );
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
          setPrior(before);
        }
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

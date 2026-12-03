import React, {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ClassRoster, PeriodAccess, QuizAssignment } from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { todaysBell } from '@/hooks/usePeriodAccess';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import {
  useQuizClassActions,
  type QuizLifecycle,
} from '@/hooks/useQuizClassActions';
import { useAssignmentClassActions } from '@/hooks/useAssignmentClassActions';
import {
  deriveAssignedStatus,
  quizAssignedInput,
} from '@/utils/assignedStatus';
import type { EpochWindow } from '@/utils/periodPlan';
import { logError } from '@/utils/logError';
import { BellReminderCard } from '@/components/common/library/assigned/BellReminderCard';
import {
  bellCard,
  readBellDismissals,
  writeBellDismissals,
  type BellEntry,
  type BellSource,
} from '@/components/common/library/assigned/bellReminder';
import { QuizMakeUp } from '@/components/widgets/QuizWidget/components/QuizMakeUp';
import {
  useKindActions,
  useOtherRuns,
  useQuizLifecycle,
  type KindActions,
  type OtherRun,
} from './assignedRuns';
import { useUnifiedAssignments } from './useUnifiedAssignments';

interface Job {
  /** Close the ticked classes, or only schedule students on classes already closed. */
  schedule: boolean;
  entries: BellEntry[];
  index: number;
}

/** B1 to B4 and M5: watches the teacher's open work and shows one corner card on the board. */
export const BellReminderHost: React.FC = () => {
  const { user, featurePermissions, canAccessWidget } = useAuth();
  const { rosters } = useDashboard();
  const uid = user?.uid;
  const { sources } = useUnifiedAssignments(
    uid,
    rosters,
    canAccessWidget('writing')
  );
  const now = useMinuteClock();
  const others = useOtherRuns(sources);
  const quizLifecycle = useQuizLifecycle(sources);
  const kindActions = useKindActions(sources, uid);
  const quizzes = sources.quiz.assignments;

  const bellSources = useMemo<BellSource[]>(() => {
    const bellFor = (
      access: Pick<PeriodAccess, 'rosterId'>
    ): EpochWindow | null =>
      todaysBell(access, rosters, featurePermissions, now);
    const extras = { responses: null, needsGrading: null, bellFor };
    return [
      ...quizzes.map((a) => ({
        key: `quiz:${a.id}`,
        kind: 'quiz' as const,
        id: a.id,
        title: a.quizTitle,
        status: deriveAssignedStatus(quizAssignedInput(a, extras), now),
        canMakeUp: true,
      })),
      ...others.map(({ kind, title, run, adapt }) => ({
        key: `${kind}:${run.id}`,
        kind,
        id: run.id,
        title,
        status: deriveAssignedStatus(adapt(extras), now),
        canMakeUp: false,
      })),
    ];
  }, [quizzes, others, rosters, featurePermissions, now]);

  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(
    () => new Set(readBellDismissals())
  );
  const dismiss = (keys: readonly string[]) => {
    if (keys.length === 0) return;
    const next = new Set([...dismissed, ...keys]);
    setDismissed(next);
    writeBellDismissals([...next]);
  };
  const [job, setJob] = useState<Job | null>(null);
  // Entries being closed this session; a cancelled or failed close puts its entry back.
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const hidden = useMemo(
    () => new Set([...dismissed, ...answered]),
    [dismissed, answered]
  );
  const card = job ? null : bellCard(bellSources, now, hidden);

  const advance = useCallback((index: number, key: string, closed: boolean) => {
    if (!closed)
      setAnswered((prev) => new Set([...prev].filter((k) => k !== key)));
    setJob((j) =>
      !j || j.index !== index
        ? j
        : j.index + 1 < j.entries.length
          ? { ...j, index: j.index + 1 }
          : null
    );
  }, []);

  const step = job?.entries[job.index] ?? null;
  const quizSteps = job?.entries.filter((e) => e.kind === 'quiz') ?? [];
  const stepLabel =
    step && step.kind === 'quiz' && quizSteps.length > 1
      ? `${quizSteps.indexOf(step) + 1} of ${quizSteps.length}`
      : undefined;
  const quiz =
    step?.kind === 'quiz' ? quizzes.find((a) => a.id === step.id) : undefined;
  const other =
    step && step.kind !== 'quiz'
      ? others.find((o) => o.kind === step.kind && o.run.id === step.id)
      : undefined;
  const otherActions = other ? kindActions[other.kind] : undefined;

  return (
    <>
      {card && (
        <BellReminderCard
          key={card.entries.map((e) => e.dismissKey).join('|')}
          card={card}
          onSecondary={() => dismiss(card.entries.map((e) => e.dismissKey))}
          onPrimary={(ticked) => {
            const picked = new Set(ticked.map((e) => e.dismissKey));
            // Unticked work stays open, and a scheduled close is answered either way.
            dismiss(
              card.entries
                .filter(
                  (e) => card.kind === 'clock' || !picked.has(e.dismissKey)
                )
                .map((e) => e.dismissKey)
            );
            setAnswered(
              (prev) => new Set([...prev, ...ticked.map((e) => e.dismissKey)])
            );
            setJob({
              schedule: card.kind === 'clock',
              entries: ticked,
              index: 0,
            });
          }}
        />
      )}
      {job && step && quiz && (
        <QuizStep
          key={`${job.index}:${step.dismissKey}`}
          entry={step}
          assignment={quiz}
          rosters={rosters}
          lifecycle={quizLifecycle}
          schedule={job.schedule}
          step={stepLabel}
          onDone={(closed) => advance(job.index, step.dismissKey, closed)}
        />
      )}
      {job && step && other && otherActions && (
        <OtherStep
          key={`${job.index}:${step.dismissKey}`}
          entry={step}
          run={other.run}
          actions={otherActions}
          rosters={rosters}
          onDone={(closed) => advance(job.index, step.dismissKey, closed)}
        />
      )}
      {job && step && !quiz && !(other && otherActions) && (
        <Skip
          key={job.index}
          onDone={() => advance(job.index, step.dismissKey, false)}
        />
      )}
    </>
  );
};

/** A step whose assignment is gone moves the queue on. */
const Skip: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const done = useEffectEvent(onDone);
  useEffect(() => done(), []);
  return null;
};

const QuizStep: React.FC<{
  entry: BellEntry;
  assignment: QuizAssignment;
  rosters: ClassRoster[];
  lifecycle: QuizLifecycle;
  schedule: boolean;
  step?: string;
  onDone: (closed: boolean) => void;
}> = ({ entry, assignment: a, rosters, lifecycle, schedule, step, onDone }) => {
  const { addToast } = useDashboard();
  const actions = useQuizClassActions(a, lifecycle, rosters);
  const { classKey } = entry;
  const close = useCallback(async () => {
    if (schedule) return;
    try {
      await (classKey == null
        ? actions.closeAll()
        : actions.closeClass(classKey));
    } catch (err) {
      logError('BellReminderHost.quizClose', err);
      addToast('Could not close the class. Try again.', 'error');
      throw err;
    }
  }, [schedule, classKey, actions, addToast]);
  return (
    <QuizMakeUp
      assignment={a}
      classKey={classKey ?? Object.keys(a.periodAccess ?? {})[0] ?? ''}
      classLabel={entry.classLabel}
      rosters={rosters}
      step={step}
      scheduleOnly={schedule}
      close={close}
      onDone={onDone}
    />
  );
};

/** Other kinds have no make-up yet, so their Close runs straight away. */
const OtherStep: React.FC<{
  entry: BellEntry;
  run: OtherRun;
  actions: KindActions;
  rosters: ClassRoster[];
  onDone: (closed: boolean) => void;
}> = ({ entry, run, actions, rosters, onDone }) => {
  const { addToast } = useDashboard();
  const ca = useAssignmentClassActions(
    run,
    actions.collections,
    actions.lifecycle,
    rosters
  );
  const closeNow = useEffectEvent(async () => {
    try {
      await ca.closeClass(entry.classKey);
      onDone(true);
    } catch (err) {
      logError('BellReminderHost.close', err);
      addToast('Could not close the class. Try again.', 'error');
      onDone(false);
    }
  });
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void closeNow();
  }, []);
  return null;
};

export default BellReminderHost;

import React, { useCallback, useMemo, useState } from 'react';
import type { AssignmentKind, ClassRoster } from '@/types';
import {
  useAssignmentClassActions,
  type AssignmentClassCollections,
  type AssignmentLifecycle,
  type AssignmentRun,
} from '@/hooks/useAssignmentClassActions';
import { useDashboard } from '@/context/useDashboard';
import { isClassClosed } from '@/utils/periodAccess';
import { runPassDocs } from '@/utils/heldStudentTime';
import { logError } from '@/utils/logError';
import { AssignmentMakeUp } from './AssignmentMakeUp';
import type { MakeUpTarget } from './useMakeUpStudents';

export interface RunMakeUpProps {
  kind: AssignmentKind;
  run: AssignmentRun &
    Pick<
      MakeUpTarget,
      'classIds' | 'targetMode' | 'targetStudents' | 'excludedTargets'
    >;
  title: string;
  accent?: string;
  classKey: string | null;
  collections: AssignmentClassCollections;
  lifecycle: AssignmentLifecycle;
  rosters: readonly ClassRoster[];
  onDone: (closed: boolean) => void;
}

export const RunMakeUp: React.FC<RunMakeUpProps> = ({
  kind,
  run,
  title,
  accent,
  classKey,
  collections,
  lifecycle,
  rosters,
  onDone,
}) => {
  const { addToast } = useDashboard();
  const actions = useAssignmentClassActions(
    run,
    collections,
    lifecycle,
    rosters
  );
  const close = useCallback(async () => {
    try {
      await (classKey == null
        ? actions.closeAll()
        : actions.closeClass(classKey));
    } catch (err) {
      logError('RunMakeUp.close', err);
      addToast('Could not close the class. Try again.', 'error');
      throw err;
    }
  }, [classKey, actions, addToast]);
  const docs = useMemo(() => runPassDocs(collections, run), [collections, run]);
  const rosterList = useMemo(() => [...rosters], [rosters]);
  const [closing] = useState(() => {
    if (classKey != null) return [classKey];
    const rows = Object.entries(run.periodAccess ?? {});
    const now = Date.now();
    const open = rows.filter(([, row]) => !isClassClosed(row, now));
    return (open.length > 0 ? open : rows).map(([key]) => key);
  });
  const [classes] = useState(() =>
    closing.length > 1
      ? closing.map((key) => ({
          rosterId: run.periodAccess?.[key]?.rosterId ?? key,
          label: run.periodAccess?.[key]?.label ?? title,
        }))
      : undefined
  );
  const key = closing[0] ?? '';
  const access = run.periodAccess?.[key];
  return (
    <AssignmentMakeUp
      title={title}
      classLabel={access?.label ?? title}
      accent={accent}
      target={{
        kind,
        sessionId: run.sessionId ?? run.id,
        classIds: run.classIds,
        rosterId: access?.rosterId ?? key,
        targetMode: run.targetMode,
        targetStudents: run.targetStudents,
        excludedTargets: run.excludedTargets,
      }}
      classes={classes}
      docs={docs}
      rosters={rosterList}
      close={close}
      onDone={onDone}
    />
  );
};

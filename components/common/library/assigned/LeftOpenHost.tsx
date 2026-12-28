import React, { useState } from 'react';
import type { ClassRoster } from '@/types';
import { useAssignmentClassActions } from '@/hooks/useAssignmentClassActions';
import { usePeriodRunner } from '@/hooks/usePeriodRunner';
import { AssignedLeftOpenFlag } from './AssignedLeftOpenFlag';
import type { AssignedClass } from '@/utils/assignedStatus';

type ClassActionArgs = Parameters<typeof useAssignmentClassActions>;

export const LeftOpenHost: React.FC<{
  assignment: ClassActionArgs[0];
  collections: ClassActionArgs[1];
  lifecycle: ClassActionArgs[2];
  rosters: readonly ClassRoster[];
  singleLine: boolean;
  cls: AssignedClass;
  index: number;
  title: string;
  tourWidgetType: React.ComponentProps<
    typeof AssignedLeftOpenFlag
  >['tourWidgetType'];
  logContext: string;
  onLeaveOpen: () => void;
}> = ({
  assignment,
  collections,
  lifecycle,
  rosters,
  singleLine,
  cls,
  index,
  title,
  tourWidgetType,
  logContext,
  onLeaveOpen,
}) => {
  const actions = useAssignmentClassActions(
    assignment,
    collections,
    lifecycle,
    rosters
  );
  const run = usePeriodRunner(logContext);
  const [busy, setBusy] = useState(false);
  return (
    <AssignedLeftOpenFlag
      title={title}
      classLabel={singleLine ? null : cls.label}
      busy={busy}
      onClose={() => {
        setBusy(true);
        void run(() => actions.closeClass(singleLine ? null : cls.key)).finally(
          () => setBusy(false)
        );
      }}
      onLeaveOpen={onLeaveOpen}
      tourIndex={index}
      tourWidgetType={tourWidgetType}
    />
  );
};

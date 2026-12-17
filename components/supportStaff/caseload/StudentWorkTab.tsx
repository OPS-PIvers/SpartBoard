import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { GRADEBOOK_KIND_META } from '@/components/gradebook/kindMeta';
import { useCaseloadNow } from '@/hooks/supportStaff/useCaseload';
import {
  caseloadWorkWhen,
  type CaseloadRailStudent,
  type CaseloadSource,
} from '@/utils/supportStaff/caseload';
import { caseloadCompositeId } from '@/utils/supportStaff/caseloadLanding';
import { CaseloadOverview } from './CaseloadOverview';
import { CaseloadWorkView } from './CaseloadWorkView';
import { CaseloadMessage } from './CaseloadMessage';
import { CaseloadStudentSummary } from './CaseloadStudentDetail';

/** One student's open assignments, a row each; a row opens that student's drilldown. */
export const StudentWorkTab: React.FC<{
  source: CaseloadSource;
  student: CaseloadRailStudent;
  now: ReturnType<typeof useCaseloadNow>;
  clock: number;
  opened: string | null;
  onOpen: (compositeId: string | null) => void;
}> = ({ source, student, now, clock, opened, onOpen }) => {
  if (opened === null)
    return (
      <CaseloadOverview
        source={source}
        students={[student]}
        studentId={student.sourcedId}
        onOpenStudent={() => undefined}
        onOpenWork={(_, id) => onOpen(id)}
        now={now}
        clock={clock}
      />
    );
  const row =
    now.state.status === 'ready'
      ? now.state.data.rows.find(
          (r) =>
            r.studentSourcedId === student.sourcedId &&
            caseloadCompositeId(r) === opened
        )
      : undefined;
  const back = (
    <button
      type="button"
      onClick={() => onOpen(null)}
      {...tourAttr('caseload.back')}
      className="-ml-1 inline-flex min-h-[32px] items-center gap-1 rounded-sm px-1 text-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      Back to assignments
    </button>
  );
  if (!row)
    return (
      <div className="flex flex-col gap-4">
        <div>{back}</div>
        <CaseloadMessage title="This assignment is no longer open." />
      </div>
    );
  const meta = GRADEBOOK_KIND_META[row.kind];
  return (
    <div
      className="flex flex-col gap-4 pb-24"
      style={{ containerType: 'inline-size' }}
    >
      <div>
        {back}
        <h3 className="mt-1 break-words text-base font-bold text-slate-900">
          {row.title || meta.label}
        </h3>
        <p className="text-sm text-slate-500">
          {[
            meta.label,
            row.className,
            caseloadWorkWhen({ openAt: null, dueAt: row.dueAt }, clock),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      {source.run && (row.kind === 'quiz' || row.kind === 'writing') && (
        <CaseloadStudentSummary
          row={{
            ...row,
            sourcedId: row.studentSourcedId,
            percent: null,
            awaitingGrade: false,
          }}
          kind={row.kind}
          clock={clock}
        />
      )}
      <CaseloadWorkView
        source={source}
        input={{
          teacherUid: row.teacherUid,
          rosterId: row.rosterId,
          kind: row.kind,
          sessionId: row.sessionId,
        }}
        students={[student]}
        only={student.sourcedId}
        classlinkClassId={row.classlinkClassId}
      />
    </div>
  );
};

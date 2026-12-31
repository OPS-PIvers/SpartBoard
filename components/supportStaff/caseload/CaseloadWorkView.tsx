import React, { useMemo, useState } from 'react';
import {
  ROW_OPEN_INNER_CONTROLS,
  ROW_OPEN_STRETCH,
  openOnRowClick,
} from '@/components/common/rowOpen';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  StatusBuckets,
  type BucketKey,
} from '@/components/widgets/QuizWidget/components/monitor/StatusBuckets';
import {
  RosterRow,
  RosterScorePill,
} from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import { StudentAnswerLine } from '@/components/widgets/QuizWidget/components/results/StudentAnswerLine';
import { computeStudentDrilldown } from '@/utils/quizStudentDrilldown';
import { inStudentOrder } from '@/utils/supportStaff/caseloadQuestionOrder';
import { useCaseloadWork } from '@/hooks/supportStaff/useCaseload';
import {
  caseloadStudentName,
  compareCaseloadStudents,
  formatCaseloadTime,
  type CaseloadKind,
  type CaseloadSource,
  type CaseloadStudent,
  type CaseloadWorkInput,
  type CaseloadWorkResult,
  type CaseloadWorkRow,
} from '@/utils/supportStaff/caseload';
import { ModifyQuestionsButton } from './ModifyQuestionsButton';
import { CaseloadMessage } from './CaseloadMessage';
import { StudentRunView } from './StudentRunView';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { CaseloadProgressMeter } from './CaseloadProgressMeter';
import {
  CaseloadStudentItems,
  CaseloadStudentSummary,
} from './CaseloadStudentDetail';
import {
  caseloadProgressText,
  caseloadStatusKind,
  caseloadStatusLabel,
} from '@/utils/supportStaff/caseloadStatus';
import { SMALL_TEXT } from '@/components/widgets/QuizWidget/components/results/resultsStyles';

const ALL_BUCKETS: BucketKey[] = ['notStarted', 'inProgress', 'done'];

const StudentAnswers: React.FC<{
  result: CaseloadWorkResult;
  row: CaseloadWorkRow;
}> = ({ result, row }) => {
  const lines = useMemo(
    () =>
      result.questions && row.response
        ? computeStudentDrilldown(
            inStudentOrder(
              result.questions,
              row.response,
              result.questionOrder
            ),
            row.response
          ).lines
        : [],
    [result.questions, result.questionOrder, row.response]
  );
  if (!result.answersShown)
    return (
      <p
        className="text-brand-gray-primary"
        style={{
          fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        Answers show after all your students submit.
      </p>
    );
  if (!result.questions)
    return (
      <p
        className="text-brand-gray-primary"
        style={{
          fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {"Answers can't be shown right now."}
      </p>
    );
  if (lines.length === 0)
    return (
      <p
        className="text-brand-gray-primary"
        style={{
          fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        No answers yet.
      </p>
    );
  return (
    <ul className="flex flex-col" style={{ gap: 'min(8px, 2cqmin)' }}>
      {lines.map((line) => (
        <StudentAnswerLine key={line.questionId} line={line} />
      ))}
    </ul>
  );
};

const ProgressDetail: React.FC<{ row: CaseloadWorkRow }> = ({ row }) => {
  const text = caseloadProgressText(row.progress);
  if (!text) return null;
  return (
    <div className="flex w-full flex-col" style={{ gap: 'min(4px, 1cqmin)' }}>
      {row.status !== 'notStarted' && (
        <CaseloadProgressMeter progress={row.progress} />
      )}
      <p className="text-brand-gray-primary tabular-nums" style={SMALL_TEXT}>
        {text}
      </p>
    </div>
  );
};

const RowBadges: React.FC<{
  row: CaseloadWorkRow;
  kind: CaseloadKind;
  clock: number;
}> = ({ row, kind, clock }) => {
  const mastery =
    row.progress?.unit === 'mastered' && row.progress.total
      ? Math.round((row.progress.done / row.progress.total) * 100)
      : null;
  if (row.status === 'done')
    return (
      <>
        {row.submittedAt !== null && (
          <span
            className="text-brand-gray-primary tabular-nums"
            style={SMALL_TEXT}
          >
            {formatCaseloadTime(row.submittedAt)}
          </span>
        )}
        <RosterScorePill
          score={row.percent}
          suffix="%"
          awaitingGrade={row.awaitingGrade}
        />
      </>
    );
  if (row.status === 'inProgress') {
    const status = { ...row, kind };
    const working = caseloadStatusKind(status, clock) === 'working';
    return (
      <>
        <span
          className={`tabular-nums ${working ? 'text-emerald-700' : 'text-brand-gray-primary'}`}
          style={SMALL_TEXT}
        >
          {caseloadStatusLabel(status, clock)}
        </span>
        {mastery !== null && <RosterScorePill score={mastery} suffix="%" />}
      </>
    );
  }
  return null;
};

export const CaseloadWorkView: React.FC<{
  source: CaseloadSource;
  input: CaseloadWorkInput;
  students: CaseloadStudent[];
  classlinkClassId: string;
  only?: string;
  onRan?: () => void;
}> = (props) => {
  const { source, input, students, classlinkClassId, only, onRan } = props;
  const one = students.find((s) => s.sourcedId === only);
  if (source.run && one && (input.kind === 'quiz' || input.kind === 'writing'))
    return (
      <StudentRunView
        source={source}
        run={source.run}
        classlinkClassId={classlinkClassId}
        input={{
          teacherUid: input.teacherUid,
          rosterId: input.rosterId,
          kind: input.kind,
          sessionId: input.sessionId,
          studentSourcedId: one.sourcedId,
        }}
        student={one}
        onRan={onRan}
      />
    );
  return <WorkList {...props} />;
};

const WorkList: React.FC<React.ComponentProps<typeof CaseloadWorkView>> = ({
  source,
  input,
  students,
  classlinkClassId,
  only,
}) => {
  const { state, reload } = useCaseloadWork(
    source,
    only ? { ...input, studentSourcedId: only } : input
  );
  const clock = useMinuteClock();
  const [openBucket, setOpenBucket] = useState<BucketKey | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  if (state.status === 'loading') return <PageSkeleton layout="list" />;
  if (state.status === 'error')
    return (
      <CaseloadMessage
        title="This work didn't load."
        action={{
          label: 'Try again',
          onClick: reload,
          anchor: tourAttr('caseload.retry'),
        }}
      />
    );

  const result = state.data;
  const byId = new Map(students.map((s) => [s.sourcedId, s]));
  const rows = result.rows
    .filter((r) => only === undefined || r.sourcedId === only)
    .sort((a, b) =>
      compareCaseloadStudents(
        byId.get(a.sourcedId) ?? {
          sourcedId: a.sourcedId,
          givenName: '',
          familyName: '',
        },
        byId.get(b.sourcedId) ?? {
          sourcedId: b.sourcedId,
          givenName: '',
          familyName: '',
        }
      )
    );
  const counts = {
    notStarted: rows.filter((r) => r.status === 'notStarted').length,
    inProgress: rows.filter((r) => r.status === 'inProgress').length,
    done: rows.filter((r) => r.status === 'done').length,
  };
  const shown = openBucket ? rows.filter((r) => r.status === openBucket) : rows;
  const canExpand = result.kind === 'quiz';
  const single = only !== undefined ? rows[0] : undefined;
  if (single) {
    const student = byId.get(single.sourcedId) ?? {
      sourcedId: single.sourcedId,
      givenName: '',
      familyName: '',
    };
    return (
      <div
        className="flex flex-col"
        style={{ containerType: 'inline-size', gap: 'min(16px, 4cqmin)' }}
      >
        <CaseloadStudentSummary row={single} kind={result.kind} clock={clock} />
        {canExpand && single.status === 'notStarted' && (
          <div>
            <ModifyQuestionsButton
              student={student}
              teacherUid={input.teacherUid}
              classlinkClassId={classlinkClassId}
              sessionId={input.sessionId}
              source={source}
              index={0}
            />
          </div>
        )}
        {canExpand && single.status === 'done' && (
          <section className="flex flex-col gap-2">
            <h4 className="text-sm font-bold text-slate-700">Answers</h4>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <StudentAnswers result={result} row={single} />
            </div>
          </section>
        )}
        {single.detail && single.detail.length > 0 && (
          <CaseloadStudentItems items={single.detail} kind={result.kind} />
        )}
      </div>
    );
  }

  return (
    <div
      className="flex flex-col"
      style={{ containerType: 'inline-size', gap: 'min(12px, 3cqmin)' }}
    >
      {only === undefined && (
        <StatusBuckets
          counts={counts}
          handCount={0}
          idleCount={0}
          openBucket={openBucket}
          onToggle={(key) => setOpenBucket((cur) => (cur === key ? null : key))}
          anchor={(key) =>
            tourFieldAttr('caseload.status-bucket', 'caseload', key)
          }
          keys={ALL_BUCKETS}
          labels={{ done: 'Submitted' }}
        />
      )}
      <div className="flex flex-col" style={{ gap: 'min(6px, 1.5cqmin)' }}>
        {shown.map((row, i) => {
          const open = expanded === row.sourcedId;
          return (
            <RosterRow
              key={row.sourcedId}
              name={caseloadStudentName(byId.get(row.sourcedId))}
              muted={row.status === 'notStarted'}
              detail={<ProgressDetail row={row} />}
              wrapName
              opensFromChild={canExpand && row.status === 'done'}
              rowAttrs={tourFieldAttr(
                'caseload.result-row',
                'caseload',
                `row-${i}`
              )}
              below={
                open ? (
                  <div
                    className="border-t border-brand-gray-lightest"
                    style={{ padding: 'min(10px, 2.5cqmin)' }}
                  >
                    <StudentAnswers result={result} row={row} />
                  </div>
                ) : undefined
              }
            >
              {canExpand && row.status === 'notStarted' && (
                <ModifyQuestionsButton
                  student={
                    byId.get(row.sourcedId) ?? {
                      sourcedId: row.sourcedId,
                      givenName: '',
                      familyName: '',
                    }
                  }
                  teacherUid={input.teacherUid}
                  classlinkClassId={classlinkClassId}
                  sessionId={input.sessionId}
                  source={source}
                  index={i}
                />
              )}
              <div
                className={`contents ${ROW_OPEN_INNER_CONTROLS}`}
                onClick={
                  canExpand && row.status === 'done'
                    ? openOnRowClick(() =>
                        setExpanded(open ? null : row.sourcedId)
                      )
                    : undefined
                }
              >
                <RowBadges row={row} kind={result.kind} clock={clock} />
              </div>
              {canExpand && row.status === 'done' && (
                <button
                  type="button"
                  onClick={() => setExpanded(open ? null : row.sourcedId)}
                  {...tourFieldAttr(
                    'caseload.answers-toggle',
                    'caseload',
                    `row-${i}`
                  )}
                  aria-expanded={open}
                  aria-label={`${open ? 'Hide' : 'Show'} answers for ${caseloadStudentName(byId.get(row.sourcedId))}`}
                  className={`rounded-md p-1 text-brand-gray-primary hover:bg-brand-gray-lightest hover:text-brand-blue-dark ${ROW_OPEN_STRETCH}`}
                >
                  {open ? (
                    <ChevronUp className="h-4 w-4" aria-hidden />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden />
                  )}
                </button>
              )}
            </RosterRow>
          );
        })}
      </div>
    </div>
  );
};

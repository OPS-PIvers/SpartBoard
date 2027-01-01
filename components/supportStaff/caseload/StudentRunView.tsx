import { Button } from '@/components/common/Button';
import React, { useMemo } from 'react';
import { Hand } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  RosterRow,
  RosterRowMenu,
  RosterScorePill,
  RosterSupportChip,
  RosterTimeLeft,
  type RosterMenuItem,
} from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import { StudentAnswerLine } from '@/components/widgets/QuizWidget/components/results/StudentAnswerLine';
import { computeStudentDrilldown } from '@/utils/quizStudentDrilldown';
import { inStudentOrder } from '@/utils/supportStaff/caseloadQuestionOrder';
import { sanitizeQuizResponse } from '@/utils/security';
import { useCaseloadLive } from '@/hooks/supportStaff/useCaseload';
import {
  caseloadStudentName,
  type CaseloadRunInput,
  type CaseloadRunLive,
  type CaseloadRunSource,
  type CaseloadRunWriting,
  type CaseloadSource,
  type CaseloadStudent,
} from '@/utils/supportStaff/caseload';
import type { QuizResponse } from '@/types';
import { CaseloadMessage } from './CaseloadMessage';
import { AddTimeForm } from './AddTimeForm';
import { ModifyQuestionsButton } from './ModifyQuestionsButton';
import { CaseloadPaperPrint } from './CaseloadPaperPrint';
import { useRunControls } from './useRunControls';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { SMALL_TEXT } from '@/components/widgets/QuizWidget/components/results/resultsStyles';

const body = {
  fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
};

const QuizAnswers: React.FC<{ live: CaseloadRunLive }> = ({ live }) => {
  const response = live.kind === 'quiz' ? live.response : null;
  const lines = useMemo(
    () =>
      live.questions && response
        ? computeStudentDrilldown(
            inStudentOrder(
              live.questions,
              response as QuizResponse,
              live.questionOrder
            ),
            response as QuizResponse
          ).lines
        : [],
    [live.questions, live.questionOrder, response]
  );
  if (!live.questions)
    return (
      <p className="text-brand-gray-primary" style={body}>
        {"Answers can't be shown right now."}
      </p>
    );
  if (lines.length === 0)
    return (
      <p className="text-brand-gray-primary" style={body}>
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

const WritingPiece: React.FC<{ piece: CaseloadRunWriting | null }> = ({
  piece,
}) => {
  const html = useMemo(
    () => sanitizeQuizResponse(piece?.html ?? ''),
    [piece?.html]
  );
  if (!html)
    return (
      <p className="text-brand-gray-primary" style={body}>
        No writing yet.
      </p>
    );
  return (
    <div
      className="student-writing leading-relaxed text-brand-gray-dark [&_p]:mb-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6"
      style={body}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

interface RunViewProps {
  source: CaseloadSource;
  run: CaseloadRunSource;
  input: CaseloadRunInput;
  student: CaseloadStudent;
  classlinkClassId: string;
}

export const StudentRunView: React.FC<
  RunViewProps & { onRan?: () => void }
> = ({ onRan, ...props }) => {
  const { run, input } = props;
  const { state, reload, refresh } = useCaseloadLive(run, input);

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
  return (
    <LiveRow
      {...props}
      live={state.data}
      refresh={() => {
        refresh();
        onRan?.();
      }}
    />
  );
};

const LiveRow: React.FC<
  RunViewProps & { live: CaseloadRunLive; refresh: () => void }
> = ({ source, run, input, student, classlinkClassId, live, refresh }) => {
  const name = caseloadStudentName(student);
  const { status } = live.row;
  const working = status === 'inProgress';
  const {
    busy,
    error,
    controls,
    addingTime,
    closeAddTime,
    addTime,
    start,
    paper,
  } = useRunControls(
    run,
    input,
    {
      kind: live.kind,
      status,
      ended: live.ended,
      locked: live.locked,
      paused: live.paused,
      timed: live.timed,
    },
    refresh
  );
  const items: RosterMenuItem[] = controls.map((c) => ({
    label: c.label,
    closes: true,
    tour: tourFieldAttr('caseload.run-action', 'caseload', c.field),
    onClick: c.onClick,
  }));

  return (
    <div
      className="flex flex-col"
      style={{ containerType: 'inline-size', gap: 'min(8px, 2cqmin)' }}
    >
      <RosterRow
        name={name}
        muted={status === 'notStarted'}
        wrapName
        rowAttrs={tourFieldAttr('caseload.result-row', 'caseload', 'row-0')}
        below={
          <div
            className="flex flex-col border-t border-brand-gray-lightest"
            style={{
              padding: 'min(10px, 2.5cqmin)',
              gap: 'min(10px, 2.5cqmin)',
            }}
          >
            {addingTime && (
              <AddTimeForm
                busy={busy}
                onAdd={addTime}
                onCancel={closeAddTime}
              />
            )}
            {error && (
              <p role="alert" className="text-brand-red-primary" style={body}>
                {error}
              </p>
            )}
            {live.kind === 'quiz' && status === 'notStarted' && (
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
            {live.kind === 'quiz' ? (
              <QuizAnswers live={live} />
            ) : (
              <WritingPiece
                piece={live.response as CaseloadRunWriting | null}
              />
            )}
          </div>
        }
      >
        {live.handRaised && (
          <span
            className="inline-flex items-center font-sans font-semibold text-amber-700"
            style={{ ...SMALL_TEXT, gap: 'min(2px, 0.5cqmin)' }}
          >
            <Hand aria-hidden className="h-3 w-3" />
            Hand raised
          </span>
        )}
        {live.paused && (
          <span className="font-sans text-amber-800" style={SMALL_TEXT}>
            Paused
          </span>
        )}
        {working && !live.paused && live.deadline !== null && (
          <RosterTimeLeft deadline={live.deadline} />
        )}
        {working && live.row.answered !== null && (
          <span
            className="text-brand-gray-primary tabular-nums"
            style={SMALL_TEXT}
          >
            {live.row.answered} answered
          </span>
        )}
        {status === 'notStarted' && !live.waitingForStart && (
          <span className="text-brand-gray-primary" style={SMALL_TEXT}>
            Not started
          </span>
        )}
        {live.waitingForStart && (
          <>
            <span className="font-sans text-amber-800" style={SMALL_TEXT}>
              Waiting to start
            </span>
            <Button
              type="button"
              disabled={busy || live.ended}
              onClick={start}
              {...tourAttr('caseload.run-start')}
              textCase="sentence"
              size="sm"
              className="min-h-[32px]"
              style={body}
            >
              Start
            </Button>
          </>
        )}
        <RosterSupportChip mark={live.response?.supportAction} />
        {status === 'done' && (
          <RosterScorePill
            score={live.row.percent}
            suffix="%"
            awaitingGrade={live.row.awaitingGrade}
          />
        )}
        <RosterRowMenu
          ariaLabel={`Actions for ${name}`}
          triggerAnchor={tourAttr('caseload.run-menu')}
          items={items}
        />
      </RosterRow>
      {paper && <CaseloadPaperPrint {...paper} />}
    </div>
  );
};

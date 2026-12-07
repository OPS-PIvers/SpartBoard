import React, { useMemo, useState } from 'react';
import { Hand, Loader2 } from 'lucide-react';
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
import { sanitizeQuizResponse } from '@/utils/security';
import { logError } from '@/utils/logError';
import { useCaseloadLive } from '@/hooks/supportStaff/useCaseload';
import {
  caseloadStudentName,
  type CaseloadRunInput,
  type CaseloadRunLive,
  type CaseloadRunSource,
  type CaseloadRunWriting,
  type CaseloadStudent,
} from '@/utils/supportStaff/caseload';
import {
  caseloadCopyGroup,
  caseloadCopyPick,
  caseloadCopyRosters,
  caseloadPaperQuiz,
} from '@/utils/supportStaff/paperCopy';
import { printedGroupRecord } from '@/utils/paperPrintedVersions';
import { PaperPrintModal } from '@/components/widgets/QuizWidget/components/PaperPrintModal';
import {
  SUPPORT_RUN_MAX_MINUTES,
  type SupportRunAction,
} from '@/utils/supportStaff/contract';
import type { PaperBatch, QuizResponse } from '@/types';
import type { CaseloadPaperCopy } from '@/utils/supportStaff/caseload';
import { CaseloadMessage } from './CaseloadMessage';

const small = {
  fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
};
const body = {
  fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
};

const REFUSED: Record<string, string> = {
  ended: 'This assignment has ended. Only the teacher can open it again.',
  closed: 'This assignment is closed.',
  'time-up': 'The time limit has passed.',
  'not-started': 'This student has not started.',
  'not-held': 'This student is not waiting for Start.',
};

const refusal = (err: unknown): string => {
  const reason = (err as { details?: { reason?: unknown } } | null)?.details
    ?.reason;
  return (
    (typeof reason === 'string' ? REFUSED[reason] : undefined) ??
    "That couldn't be done. Try again."
  );
};

const QuizAnswers: React.FC<{ live: CaseloadRunLive }> = ({ live }) => {
  const response = live.kind === 'quiz' ? live.response : null;
  const lines = useMemo(
    () =>
      live.questions && response
        ? computeStudentDrilldown(live.questions, response as QuizResponse)
            .lines
        : [],
    [live.questions, response]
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
      className="leading-relaxed text-brand-gray-dark [&_p]:mb-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6"
      style={body}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

/** One student's Quiz or Writing work as it happens, with the run controls (CASELOAD_REDESIGN.md C7 to C11). */
export const StudentRunView: React.FC<{
  run: CaseloadRunSource;
  input: CaseloadRunInput;
  student: CaseloadStudent;
}> = ({ run, input, student }) => {
  const { state, reload, refresh } = useCaseloadLive(run, input);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addingTime, setAddingTime] = useState(false);
  const [minutes, setMinutes] = useState('5');
  const [paperCopy, setPaperCopy] = useState<CaseloadPaperCopy | null>(null);

  if (state.status === 'loading')
    return (
      <div className="flex justify-center py-16">
        <Loader2
          className="h-6 w-6 animate-spin text-brand-blue-primary"
          aria-label="Loading"
        />
      </div>
    );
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

  const live = state.data;
  const name = caseloadStudentName(student);
  const { status } = live.row;
  const working = status === 'inProgress';

  const act = (action: SupportRunAction, mins?: number) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    run
      .act(input, action, mins)
      .then(
        () => {
          setAddingTime(false);
          refresh();
        },
        (err: unknown) => {
          logError('caseload.run', err, { action });
          setError(refusal(err));
        }
      )
      .finally(() => setBusy(false));
  };

  const printCopy = () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    run
      .paperCopy(input)
      .then(setPaperCopy, (err: unknown) => {
        logError('caseload.paperCopy', err);
        const reason = (err as { details?: { reason?: unknown } } | null)
          ?.details?.reason;
        setError(
          reason === 'no-roster-row'
            ? "This student's class list couldn't be read. Ask the teacher to print this copy."
            : reason === 'paper-off'
              ? 'Paper copies are not on.'
              : "The paper copy couldn't be made. Try again."
        );
      })
      .finally(() => setBusy(false));
  };

  const item = (
    field: string,
    label: string,
    onClick: () => void
  ): RosterMenuItem => ({
    label,
    closes: true,
    tour: tourFieldAttr('caseload.run-action', 'caseload', field),
    onClick,
  });
  const items: RosterMenuItem[] = [];
  if (status === 'done' && !live.ended)
    items.push(item('reopen', 'Reopen', () => act('reopen')));
  else if (live.locked)
    items.push(item('unlock', 'Unlock attempt', () => act('unlock')));
  if (live.kind === 'quiz' && working)
    items.push(
      live.paused
        ? item('resume', 'Resume', () => act('resume'))
        : item('pause', 'Pause', () => act('pause'))
    );
  if (working && live.timed)
    items.push(item('add-time', 'Add time', () => setAddingTime(true)));
  if (working) items.push(item('end', 'Submit for student', () => act('end')));
  if (live.kind === 'quiz')
    items.push(item('paper-copy', 'Print paper copy', printCopy));

  const whole = Number(minutes);
  const minutesOk =
    Number.isInteger(whole) && whole >= 1 && whole <= SUPPORT_RUN_MAX_MINUTES;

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
              <form
                className="flex flex-wrap items-center"
                style={{ gap: 'min(8px, 2cqmin)' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (minutesOk) act('add-time', whole);
                }}
              >
                <label
                  className="flex items-center font-sans text-brand-gray-dark"
                  style={{ ...body, gap: 'min(6px, 1.5cqmin)' }}
                >
                  Minutes
                  <input
                    type="number"
                    min={1}
                    max={SUPPORT_RUN_MAX_MINUTES}
                    step={1}
                    value={minutes}
                    onChange={(e) => setMinutes(e.target.value)}
                    {...tourAttr('caseload.run-minutes')}
                    className="w-20 rounded-md border border-brand-gray-lighter bg-white px-2 py-1 tabular-nums"
                  />
                </label>
                <button
                  type="submit"
                  disabled={!minutesOk || busy}
                  {...tourAttr('caseload.run-add-time')}
                  className="min-h-[32px] rounded-md bg-brand-blue-primary px-3 font-sans font-semibold text-white disabled:opacity-50"
                  style={body}
                >
                  Add time
                </button>
                <button
                  type="button"
                  onClick={() => setAddingTime(false)}
                  {...tourAttr('caseload.run-cancel')}
                  className="min-h-[32px] rounded-md px-2 font-sans font-semibold text-brand-gray-dark hover:bg-brand-gray-lightest"
                  style={body}
                >
                  Cancel
                </button>
              </form>
            )}
            {error && (
              <p role="alert" className="text-brand-red-primary" style={body}>
                {error}
              </p>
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
            style={{ ...small, gap: 'min(2px, 0.5cqmin)' }}
          >
            <Hand aria-hidden className="h-3 w-3" />
            Hand raised
          </span>
        )}
        {live.paused && (
          <span
            className="font-sans font-semibold text-amber-700"
            style={small}
          >
            Paused
          </span>
        )}
        {working && !live.paused && live.deadline !== null && (
          <RosterTimeLeft deadline={live.deadline} />
        )}
        {working && live.row.answered !== null && (
          <span className="text-brand-gray-primary tabular-nums" style={small}>
            {live.row.answered} answered
          </span>
        )}
        {status === 'notStarted' && !live.waitingForStart && (
          <span className="text-brand-gray-primary" style={small}>
            Not started
          </span>
        )}
        {live.waitingForStart && (
          <>
            <span
              className="font-sans font-semibold text-amber-700"
              style={small}
            >
              Waiting for Start
            </span>
            <button
              type="button"
              disabled={busy || live.ended}
              onClick={() => act('start')}
              {...tourAttr('caseload.run-start')}
              className="min-h-[32px] rounded-md bg-brand-blue-primary px-3 font-sans font-semibold text-white disabled:opacity-50"
              style={body}
            >
              Start
            </button>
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
      {paperCopy && (
        <CaseloadPaperPrint
          copy={paperCopy}
          onSave={(batch) => run.savePaperCopy(input, batch)}
          onClose={() => setPaperCopy(null)}
          onError={setError}
        />
      )}
    </div>
  );
};

/** The teacher's own print dialog for this one student's copy, saved to the teacher's stacks. */
const CaseloadPaperPrint: React.FC<{
  copy: CaseloadPaperCopy;
  onSave: (batch: PaperBatch) => Promise<void>;
  onClose: () => void;
  onError: (message: string) => void;
}> = ({ copy, onSave, onClose, onError }) => {
  const pick = useMemo(() => caseloadCopyPick(copy), [copy]);
  const quiz = useMemo(() => caseloadPaperQuiz(copy), [copy]);
  const group = useMemo(() => caseloadCopyGroup(copy, pick), [copy, pick]);
  const rosters = useMemo(() => caseloadCopyRosters(copy), [copy]);
  return (
    <PaperPrintModal
      quiz={quiz}
      group={group}
      rosters={rosters}
      onSaveBatch={(batch) =>
        onSave({
          ...batch,
          // A question subset grades only the questions this copy printed.
          ...(pick.questionIds && !batch.versions
            ? {
                versions: [
                  {
                    label: '',
                    servedQuestionIds: pick.questionIds,
                    swaps: {},
                  },
                ],
              }
            : {}),
          printedGroup: printedGroupRecord(pick),
        })
      }
      onClose={onClose}
      onError={onError}
    />
  );
};

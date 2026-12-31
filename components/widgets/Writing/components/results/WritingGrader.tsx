import { Button } from '@/components/common/Button';
import React, { useMemo, useState } from 'react';
import type {
  Rubric,
  WritingAssignmentSession,
  WritingDraft,
  WritingPeerMark,
  WritingResponse,
  WrittenAnswerGrade,
} from '@/types';
import {
  FreeResponseGrader,
  type GraderFooterContext,
  type GraderWritingRecord,
} from '@/components/widgets/QuizWidget/components/FreeResponseGrader';
import { tourTypeAttr } from '@/config/tourAnchors';
import {
  WritingRecord,
  WritingRecordView,
} from '@/components/common/WritingRecord';
import type { WritingRecordChunk } from '@/utils/writingRecord';
import { PeerCommentsForTeacher } from '../peerReview/PeerCommentsForTeacher';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { writingEventAllowed } from '@/functions/src/shared/writingResponseState';
import {
  writingCallReason,
  type WritingResultRow,
} from '@/utils/writingGrading';
import {
  draftAtStep,
  draftQuestionId,
  writingFeedbackFromGrade,
  writingGraderQuiz,
  writingGraderResponses,
} from '@/utils/writingGraderShape';
import type {
  SaveWritingFeedbackInput,
  WritingDraftWithId,
} from '@/hooks/useWritingResults';
import { Checkbox } from '@/components/common/Checkbox';

export interface WritingGraderProps {
  session: Pick<
    WritingAssignmentSession,
    | 'id'
    | 'title'
    | 'prompt'
    | 'grading'
    | 'studentCanViewRecord'
    | 'peerReview'
  >;
  nameOf?: (uid: string) => string;
  peerNotesFixture?: (uid: string) => WritingPeerMark[] | undefined;
  rows: WritingResultRow[];
  initialUid: string | null;
  draftsByStudent: ReadonlyMap<string, WritingDraftWithId[]>;
  teacherUid: string;
  rubricExamples?: Record<string, string[]>;
  onSaveFeedback: (
    input: SaveWritingFeedbackInput
  ) => Promise<{ counts: boolean }>;
  onSaveRubric?: (rubric: Rubric) => Promise<void>;
  onReturn: (
    studentUid: string,
    revise: boolean,
    studentCanViewRecord: boolean
  ) => Promise<void>;
  onClose: () => void;
  recordFixture?: (uid: string) =>
    | {
        chunks: readonly WritingRecordChunk[];
        summary: WritingResponse['summary'];
        drafts: Pick<WritingDraft, 'number' | 'logMark'>[];
      }
    | undefined;
}

const latestNumber = (drafts: readonly WritingDraftWithId[]): number =>
  drafts.reduce((top, d) => Math.max(top, d.number), 0);

export const WritingGrader: React.FC<WritingGraderProps> = ({
  session,
  rows,
  initialUid,
  draftsByStudent,
  teacherUid,
  rubricExamples,
  onSaveFeedback,
  onSaveRubric,
  onReturn,
  onClose,
  recordFixture,
  nameOf,
  peerNotesFixture,
}) => {
  const ungraded = session.grading.mode === 'ungraded';
  const quiz = useMemo(
    () => writingGraderQuiz(session, draftsByStudent, rubricExamples),
    [session, draftsByStudent, rubricExamples]
  );
  const responses = useMemo(
    () => writingGraderResponses(rows, draftsByStudent),
    [rows, draftsByStudent]
  );
  const names = useMemo(
    () => new Map(rows.map((r) => [r.studentUid, r.name])),
    [rows]
  );
  const [initialTarget] = useState(() => {
    const drafts = initialUid ? draftsByStudent.get(initialUid) : undefined;
    return initialUid && drafts?.length
      ? {
          responseKey: initialUid,
          questionId: draftQuestionId(0),
        }
      : undefined;
  });
  const [studentView, setStudentView] = useState(session.studentCanViewRecord);
  const [busy, setBusy] = useState<null | 'return' | 'revision'>(null);
  const [message, setMessage] = useState<{
    uid: string;
    tone: 'error' | 'done';
    text: string;
  } | null>(null);

  const draftFor = (uid: string, questionId: string | undefined) =>
    draftAtStep(draftsByStudent.get(uid), questionId);
  const labels = {
    questionLabel: 'Draft',
    modeQuestion: 'Draft',
    questionStep: (index: number, _total: number, uid?: string) => {
      const drafts = uid ? draftsByStudent.get(uid) : undefined;
      const n = drafts?.length ?? 0;
      return index <= n ? `Draft ${n - index + 1} of ${n}` : `Draft ${index}`;
    },
  };

  const failText = (uid: string, err: unknown, fallback: string): string =>
    writingCallReason(err) === 'taken-back'
      ? `${names.get(uid) ?? 'The student'} took this work back.`
      : fallback;

  const save = async (
    uid: string,
    draftId: string,
    grade: WrittenAnswerGrade | null
  ) => {
    const draft = draftsByStudent.get(uid)?.find((d) => d.id === draftId);
    if (!draft) throw new Error('This draft is gone.');
    try {
      await onSaveFeedback({
        sessionId: session.id,
        studentUid: uid,
        draftId: draft.id,
        turnedInAt: draft.turnedInAt,
        feedback: writingFeedbackFromGrade(grade, ungraded),
      });
    } catch (err) {
      setMessage({
        uid,
        tone: 'error',
        text: failText(uid, err, "Couldn't save. Try again."),
      });
      throw err;
    }
  };

  const renderFooterActions = (ctx: GraderFooterContext) => {
    const uid = ctx.responseKey;
    if (!uid) return null;
    const row = rows.find((r) => r.studentUid === uid);
    const drafts = draftsByStudent.get(uid) ?? [];
    const draft = draftFor(uid, ctx.questionId);
    const isLatest = !!draft && draft.number === latestNumber(drafts);
    const status = row?.response?.status ?? null;
    const canReturn =
      isLatest &&
      status !== null &&
      writingEventAllowed(status, { type: 'return' });
    const canRevise =
      isLatest &&
      status !== null &&
      writingEventAllowed(status, { type: 'return-for-revision' });
    const shown = message?.uid === uid ? message : null;

    const doReturn = async (revise: boolean) => {
      setBusy(revise ? 'revision' : 'return');
      setMessage(null);
      try {
        if (!(await ctx.flush())) {
          setMessage({ uid, tone: 'error', text: "Couldn't save. Try again." });
          return;
        }
        await onReturn(uid, revise, studentView);
        setMessage({
          uid,
          tone: 'done',
          text: revise ? 'Returned for revision' : 'Returned',
        });
      } catch (err) {
        setMessage({
          uid,
          tone: 'error',
          text: failText(uid, err, "Couldn't return this. Try again."),
        });
      } finally {
        setBusy(null);
      }
    };

    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
          <Checkbox
            checked={studentView}
            onChange={(checked) => setStudentView(checked)}
            anchor={tourTypeAttr('writing-grading.student-record', 'writing')}
          />
          Students can replay their own writing
        </label>
        <button
          type="button"
          onClick={() => void doReturn(true)}
          disabled={!canRevise || busy !== null}
          {...tourTypeAttr('writing-grading.return-revision', 'writing')}
          className="rounded-lg border border-brand-blue-primary bg-white px-3 py-1.5 text-xs font-bold text-brand-blue-primary transition-colors hover:bg-brand-blue-lighter disabled:cursor-not-allowed disabled:opacity-50"
        >
          Return for revision
        </button>
        <Button
          type="button"
          onClick={() => void doReturn(false)}
          disabled={!canReturn || busy !== null}
          {...tourTypeAttr('writing-grading.return', 'writing')}
          textCase="sentence"
          size="sm"
        >
          Return
        </Button>
        {shown && (
          <span
            role={shown.tone === 'error' ? 'alert' : 'status'}
            className={`text-xs font-bold ${shown.tone === 'error' ? 'text-brand-red-dark' : 'text-emerald-700'}`}
          >
            {shown.text}
          </span>
        )}
      </div>
    );
  };

  const writingRecord: GraderWritingRecord = {
    label: 'Writing record',
    anchor: tourTypeAttr('writing-grading.writing-record', 'writing'),
    render: ({ responseKey: uid }) => {
      const fixture = recordFixture?.(uid);
      if (fixture)
        return (
          <WritingRecordView
            chunks={fixture.chunks}
            facts={{ summary: fixture.summary }}
            drafts={fixture.drafts}
          />
        );
      const response = rows.find((r) => r.studentUid === uid)?.response;
      if (!response) return null;
      return (
        <WritingRecord
          sessionId={session.id}
          studentUid={uid}
          facts={{
            summary: response.summary,
            logPurgedAt: response.logPurgedAt,
          }}
          drafts={draftsByStudent.get(uid)}
        />
      );
    },
  };

  return (
    <FreeResponseGrader
      quiz={quiz}
      responses={responses}
      displayNameByResponseKey={names}
      teacherUid={teacherUid}
      onSaveGrade={save}
      onClearGrade={(uid, draftId) => save(uid, draftId, null)}
      onSaveRubric={onSaveRubric}
      workIdFor={(uid, questionId) => draftFor(uid, questionId)?.id}
      graderMode="student"
      initialTarget={initialTarget}
      title={session.title}
      labels={labels}
      scoreless={ungraded}
      allowExcuse={!ungraded}
      headerAccent={LIBRARY_HEADER_ACCENTS.writing}
      renderFooterActions={renderFooterActions}
      writingRecord={writingRecord}
      renderAnswerNotes={
        session.peerReview
          ? ({ responseKey }) => (
              <PeerCommentsForTeacher
                key={responseKey}
                sessionId={session.id}
                studentUid={responseKey}
                fixture={peerNotesFixture?.(responseKey)}
                nameOf={(uid) => {
                  const name = nameOf?.(uid);
                  if (name) return name;
                  return names.get(uid) ?? 'A partner';
                }}
              />
            )
          : undefined
      }
      onClose={onClose}
    />
  );
};

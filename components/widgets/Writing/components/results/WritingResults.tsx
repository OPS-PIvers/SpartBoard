// Loads one Writing session's results and its grader; WritingResultsView and WritingGrader draw them.
import React, { useMemo, useState } from 'react';
import { useAuth } from '@/context/useAuth';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import {
  returnWriting,
  saveWritingFeedback,
  setWritingResults,
  useWritingAllDrafts,
  useWritingRecord,
  useWritingResults,
} from '@/hooks/useWritingResults';
import {
  buildWritingRows,
  isGradable,
  writingMaxPoints,
} from '@/utils/writingGrading';
import { useResultsSheetExport } from '@/hooks/useResultsSheetExport';
import { exportWritingResults } from '@/utils/writingResultsExport';
import { WritingResultsView } from './WritingResultsView';
import { WritingGrader } from './WritingGrader';
import { lastFirst } from '@/utils/studentName';
import { useDashboard } from '@/context/useDashboard';
import type { StudentResultsActions } from '@/components/widgets/QuizWidget/components/results/studentResultsSelection';

export const WritingResults: React.FC<{
  sessionId: string;
  onBack: () => void;
  /** The assignment page's Students / Results switch, under the header. */
  pageViews?: React.ReactNode;
}> = ({ sessionId, onBack, pageViews }) => {
  const { user, orgId, canAccessFeature } = useAuth();
  const { addToast } = useDashboard();
  const record = useWritingRecord(user?.uid, sessionId);
  const { session, responses, loading, error } = useWritingResults(sessionId);
  const classIds = session?.classIds ?? record?.classIds ?? null;
  const pseudonyms = useAssignmentPseudonymsMulti(
    sessionId,
    classIds,
    orgId,
    record?.targetMode === 'students' ? record.targetStudents : undefined
  );
  const rows = useMemo(
    () => buildWritingRows(responses, pseudonyms.byStudentUid),
    [responses, pseudonyms.byStudentUid]
  );
  const gradable = useMemo(() => rows.filter(isGradable), [rows]);
  const [grading, setGrading] = useState<string | null>(null);
  const gradableUids = useMemo(
    () => gradable.map((r) => r.studentUid),
    [gradable]
  );
  const drafts = useWritingAllDrafts(grading ? sessionId : null, gradableUids);
  // Opens once every copy has loaded, then stays open while new copies arrive.
  const [opened, setOpened] = useState<string | null>(null);
  if (grading && !drafts.loading && opened !== grading) setOpened(grading);
  if (!grading && opened !== null) setOpened(null);
  const sessionGrading = session?.grading ?? { mode: 'ungraded' as const };
  const title = session?.title ?? record?.title ?? 'Writing';
  const sheet = useResultsSheetExport(
    (token) =>
      exportWritingResults(
        token,
        title,
        responses,
        writingMaxPoints(sessionGrading),
        {
          byStudentUid: pseudonyms.byStudentUid,
          teacherName: user?.displayName ?? undefined,
        }
      ),
    'WritingResults.export'
  );

  const perStudent = canAccessFeature('writing-student-results');
  const resultsActions = useMemo<StudentResultsActions | undefined>(
    () =>
      perStudent
        ? {
            publish: (studentUids, visibility, expiresAt) =>
              setWritingResults({
                sessionId,
                studentUids,
                action: 'show',
                visibility:
                  visibility === 'score-only'
                    ? 'score-only'
                    : 'score-and-responses',
                expiresAt,
              }),
            hide: async (studentUids) => {
              await setWritingResults({
                sessionId,
                studentUids,
                action: 'hide',
              });
            },
            clear: async (studentUids) => {
              await setWritingResults({
                sessionId,
                studentUids,
                action: 'clear',
              });
            },
          }
        : undefined,
    [perStudent, sessionId]
  );

  return (
    <>
      <WritingResultsView
        title={title}
        rows={rows}
        maxPoints={writingMaxPoints(sessionGrading)}
        loading={loading || pseudonyms.loading}
        error={error || (!loading && !session)}
        onBack={onBack}
        onGrade={setGrading}
        sheet={sheet}
        canExport={responses.length > 0}
        pageViews={pageViews}
        resultsActions={resultsActions}
        onReturn={
          perStudent
            ? (studentUid, revise) =>
                returnWriting({ sessionId, studentUid }, revise)
            : undefined
        }
        addToast={addToast}
      />
      {opened && session && (
        <WritingGrader
          session={session}
          rows={gradable}
          initialUid={opened}
          draftsByStudent={drafts.byStudent}
          teacherUid={user?.uid ?? ''}
          rubricExamples={record?.rubricExamples}
          onSaveFeedback={saveWritingFeedback}
          onReturn={(studentUid, revise, studentCanViewRecord) =>
            returnWriting(
              {
                sessionId,
                studentUid,
                ...(studentCanViewRecord !== session.studentCanViewRecord
                  ? { studentCanViewRecord }
                  : {}),
              },
              revise
            )
          }
          onClose={() => setGrading(null)}
          nameOf={(uid) => lastFirst(pseudonyms.byStudentUid.get(uid))}
        />
      )}
    </>
  );
};

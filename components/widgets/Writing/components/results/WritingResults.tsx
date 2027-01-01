import React, { useMemo, useState } from 'react';
import { useAuth } from '@/context/useAuth';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import {
  fetchWritingDrafts,
  returnWriting,
  saveWritingFeedback,
  saveWritingSessionRubric,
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
import { useWritingDocExport } from '@/hooks/useWritingDocExport';
import { writingDocStudents } from '@/utils/writingDocExport';
import { ClassPicker } from '@/components/widgets/QuizWidget/components/monitor/PeriodBar';
import { tourTypeAttr } from '@/config/tourAnchors';
import { WritingResultsView } from './WritingResultsView';
import { WritingGrader } from './WritingGrader';
import { lastFirst } from '@/functions/src/shared/studentName';
import { useDashboard } from '@/context/useDashboard';
import { useDialog } from '@/context/useDialog';
import type { Rubric } from '@/types';
import {
  RUBRIC_SCORES_FAILED,
  RubricLibraryError,
  RubricSaveCancelled,
  rubricConversionChanged,
} from '@/utils/rubricPoints';
import { logError } from '@/utils/logError';
import {
  rememberReplacedWritingRubric,
  saveWritingRubricToLibrary,
} from '@/hooks/writingRubricLibrary';
import { withRubricExamples } from '@/functions/src/shared/rubricExamples';
import {
  WRITING_SCORES_AND_LIBRARY_FAILED,
  writingRescoreCount,
  writingRubricSavedMessage,
} from '@/utils/writingRubricEdit';
import { confirmRubricRecalculate } from '@/components/widgets/QuizWidget/components/rubricRecalculateConfirm';
import type { StudentResultsActions } from '@/components/widgets/QuizWidget/components/results/studentResultsSelection';

export const WritingResults: React.FC<{
  sessionId: string;
  onBack: () => void;
  initialClass?: string | null;
  onClassChange?: (classKey: string | null) => void;
  gradeStudentUid?: string;
}> = ({
  sessionId,
  onBack,
  initialClass = null,
  onClassChange,
  gradeStudentUid,
}) => {
  const { user, orgId, canAccessFeature } = useAuth();
  const { addToast } = useDashboard();
  const { showConfirm } = useDialog();
  const record = useWritingRecord(user?.uid, sessionId);
  const { session, responses, loading, error } = useWritingResults(sessionId);
  const classIds = session?.classIds ?? record?.classIds ?? null;
  const pseudonyms = useAssignmentPseudonymsMulti(
    sessionId,
    classIds,
    orgId,
    record?.targetMode === 'students' ? record.targetStudents : undefined
  );
  const allRows = useMemo(
    () => buildWritingRows(responses, pseudonyms.byStudentUid),
    [responses, pseudonyms.byStudentUid]
  );
  const [pickedClass, setPickedClass] = useState(initialClass ?? '');
  const periodNames = session?.periodNames ?? record?.periodNames ?? [];
  const classLabel = (id: string): string =>
    session?.periodAccess?.[id]?.label ??
    (periodNames[(classIds ?? []).indexOf(id)] || 'Class');
  const classKeys = [...(classIds ?? [])].sort((a, b) =>
    classLabel(a).localeCompare(classLabel(b), undefined, { numeric: true })
  );
  const shownClass = classKeys.includes(pickedClass) ? pickedClass : '';
  const classByUid = pseudonyms.classIdByStudentUid;
  const rows = useMemo(
    () =>
      shownClass
        ? allRows.filter(
            (r) =>
              [r.response?.classId, classByUid?.get(r.studentUid)].find(
                Boolean
              ) === shownClass
          )
        : allRows,
    [allRows, shownClass, classByUid]
  );
  const gradable = useMemo(() => rows.filter(isGradable), [rows]);
  const [grading, setGrading] = useState<string | null>(
    gradeStudentUid ?? null
  );
  const gradableUids = useMemo(
    () => gradable.map((r) => r.studentUid),
    [gradable]
  );
  const drafts = useWritingAllDrafts(grading ? sessionId : null, gradableUids);
  const [opened, setOpened] = useState<string | null>(null);
  if (
    grading &&
    gradableUids.includes(grading) &&
    !drafts.loading &&
    opened !== grading
  )
    setOpened(grading);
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

  const docs = useWritingDocExport(
    sessionId,
    title,
    writingDocStudents(allRows)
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

  const savedDrafts = async () => {
    try {
      return await fetchWritingDrafts(
        sessionId,
        allRows.filter(isGradable).map((r) => r.studentUid)
      );
    } catch (err) {
      logError('WritingResults.savedDrafts', err, { sessionId });
      throw new Error('The rubric could not be saved.', { cause: err });
    }
  };
  const rubricEdit =
    sessionGrading.mode === 'rubric' &&
    canAccessFeature('writing-rubric-edit') &&
    !!user?.uid &&
    !!session &&
    user.uid === session.teacherUid &&
    record !== undefined
      ? {
          uid: user.uid,
          sessionId,
          itemId: session.itemId,
          rubricId: sessionGrading.rubricId,
          before: withRubricExamples(
            sessionGrading.rubricSnapshot,
            record.rubricExamples
          ),
        }
      : null;
  const saveRubric = rubricEdit
    ? async (rubric: Rubric) => {
        const rubricBefore = rubricEdit.before;
        if (
          rubricConversionChanged(rubricBefore, rubric) &&
          !(await confirmRubricRecalculate(
            showConfirm,
            writingRescoreCount(rubricBefore, rubric, await savedDrafts()),
            'writing'
          ))
        )
          throw new RubricSaveCancelled();
        const { scoresFailed } = await saveWritingSessionRubric(
          sessionId,
          rubric
        ).catch((err: unknown) => {
          rememberReplacedWritingRubric(rubricEdit);
          throw err;
        });
        const { kept } = await saveWritingRubricToLibrary({
          ...rubricEdit,
          edited: rubric,
        }).catch((err: unknown) => {
          throw scoresFailed > 0 && err instanceof RubricLibraryError
            ? new Error(WRITING_SCORES_AND_LIBRARY_FAILED)
            : err;
        });
        if (scoresFailed > 0) throw new Error(RUBRIC_SCORES_FAILED);
        addToast(writingRubricSavedMessage(kept), 'success');
      }
    : undefined;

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
        docs={canAccessFeature('writing-doc-export') ? docs : undefined}
        canExport={responses.length > 0}
        classControls={
          classKeys.length > 1 ? (
            <ClassPicker
              names={classKeys}
              labelFor={classLabel}
              selected={shownClass}
              onSelect={(key) => {
                setPickedClass(key);
                onClassChange?.(key || null);
              }}
              status={session?.status === 'ended' ? 'ended' : 'active'}
              periodAccess={session?.periodAccess}
              selectAnchor={tourTypeAttr(
                'writing-results.class-picker',
                'writing'
              )}
            />
          ) : undefined
        }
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
          onSaveRubric={saveRubric}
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

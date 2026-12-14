import React, { useMemo, useState } from 'react';
import { PencilLine } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { StudentVersionDialog } from '@/components/common/library/StudentVersionEditor';
import {
  callableStudentVersionCalls,
  useStudentVersions,
  type StudentVersionCalls,
} from '@/hooks/useStudentVersions';
import {
  caseloadStudentName,
  loadStudentVersionQuestions,
  type CaseloadSource,
  type CaseloadStudent,
  type StudentVersionQuestions,
} from '@/utils/supportStaff/caseload';
import { MODIFICATION_LEVELS_FEATURE } from '@/utils/quizModificationLevels';
import { Spinner } from '@/components/common/Spinner';

const OpenDialog: React.FC<{
  quiz: StudentVersionQuestions;
  student: CaseloadStudent;
  teacherUid: string;
  classlinkClassId: string;
  calls: StudentVersionCalls;
  myEmail: string;
  levelsOn: boolean;
  onClose: () => void;
}> = ({
  quiz,
  student,
  teacherUid,
  classlinkClassId,
  calls,
  myEmail,
  levelsOn,
  onClose,
}) => {
  const scope = useMemo(
    () => ({ teacherUid, quizId: quiz.quizId, classlinkClassId }),
    [teacherUid, quiz.quizId, classlinkClassId]
  );
  const api = useStudentVersions(scope, calls);
  const questions = useMemo(
    () =>
      quiz.questions.map((q) => ({
        id: q.id,
        label: q.text,
        levelText: q.levelText,
      })),
    [quiz.questions]
  );
  return (
    <StudentVersionDialog
      onClose={onClose}
      api={api}
      studentName={caseloadStudentName(student)}
      studentSourcedId={student.sourcedId}
      classlinkClassId={classlinkClassId}
      questions={questions}
      myEmail={myEmail}
      canRemoveAny={false}
      level={levelsOn ? (quiz.level ?? 0) : 0}
    />
  );
};

/** S16: on a student's row in a Caseload quiz, opens that quiz's questions to change for this student. */
export const ModifyQuestionsButton: React.FC<{
  student: CaseloadStudent;
  teacherUid: string;
  classlinkClassId: string;
  sessionId: string;
  source: CaseloadSource;
  index: number;
}> = ({ student, teacherUid, classlinkClassId, sessionId, source, index }) => {
  const { user, canAccessFeature } = useAuth();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [quiz, setQuiz] = useState<StudentVersionQuestions | null>(null);
  const loadQuestions =
    source.studentVersions?.questions ?? loadStudentVersionQuestions;
  const calls = source.studentVersions?.calls ?? callableStudentVersionCalls;

  const open = async () => {
    if (loading) return;
    setLoading(true);
    setFailed(false);
    try {
      setQuiz(
        await loadQuestions({
          teacherUid,
          classlinkClassId,
          sessionId,
          studentSourcedId: student.sourcedId,
        })
      );
    } catch (err) {
      console.warn('[ModifyQuestionsButton] questions failed', err);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void open()}
        {...tourFieldAttr(
          'caseload.student-version',
          'caseload',
          `row-${index}`
        )}
        title={failed ? "Questions didn't load. Try again." : undefined}
        className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold hover:bg-brand-gray-lightest ${
          failed ? 'text-red-700' : 'text-brand-blue-primary'
        }`}
      >
        {loading ? (
          <Spinner size="xs" />
        ) : (
          <PencilLine className="h-3.5 w-3.5" aria-hidden />
        )}
        {failed ? 'Try again' : 'Modify questions'}
      </button>
      {quiz && (
        <OpenDialog
          quiz={quiz}
          student={student}
          teacherUid={teacherUid}
          classlinkClassId={classlinkClassId}
          calls={calls}
          myEmail={(user?.email ?? '').toLowerCase()}
          levelsOn={canAccessFeature(MODIFICATION_LEVELS_FEATURE)}
          onClose={() => setQuiz(null)}
        />
      )}
    </>
  );
};

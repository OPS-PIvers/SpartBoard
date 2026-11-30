import React, { useMemo, useState } from 'react';
import { ChevronRight, ClipboardList, Loader2 } from 'lucide-react';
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
  type CaseloadStudent,
  type CaseloadWorkItem,
  type StudentVersionQuestions,
} from '@/utils/supportStaff/caseload';
import type { CaseloadStudentPanelProps } from './studentPanels';

interface Opened {
  item: CaseloadWorkItem;
  quiz: StudentVersionQuestions;
}

const OpenDialog: React.FC<{
  opened: Opened;
  student: CaseloadStudent;
  teacherUid: string;
  classlinkClassId: string;
  calls: StudentVersionCalls;
  myEmail: string;
  onClose: () => void;
}> = ({
  opened,
  student,
  teacherUid,
  classlinkClassId,
  calls,
  myEmail,
  onClose,
}) => {
  const scope = useMemo(
    () => ({ teacherUid, quizId: opened.quiz.quizId, classlinkClassId }),
    [teacherUid, opened.quiz.quizId, classlinkClassId]
  );
  const api = useStudentVersions(scope, calls);
  const questions = useMemo(
    () => opened.quiz.questions.map((q) => ({ id: q.id, label: q.text })),
    [opened.quiz.questions]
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
    />
  );
};

/** S16: a support staff member writes this student's version of an assigned quiz. */
export const StudentVersionsPanel: React.FC<CaseloadStudentPanelProps> = ({
  student,
  teacherUid,
  classlinkClassId,
  source,
  work,
}) => {
  const { user } = useAuth();
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const quizzes = work.filter((w) => w.kind === 'quiz');
  if (quizzes.length === 0) return null;
  const loadQuestions =
    source.studentVersions?.questions ?? loadStudentVersionQuestions;
  const calls = source.studentVersions?.calls ?? callableStudentVersionCalls;

  const open = async (item: CaseloadWorkItem) => {
    if (loadingId) return;
    setLoadingId(item.sessionId);
    setFailed(false);
    try {
      const quiz = await loadQuestions({
        teacherUid,
        classlinkClassId,
        sessionId: item.sessionId,
      });
      setOpened({ item, quiz });
    } catch (err) {
      console.warn('[StudentVersionsPanel] questions failed', err);
      setFailed(true);
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <div>
      <h3 className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
        Student versions
      </h3>
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {quizzes.map((item, i) => (
          <li key={item.sessionId}>
            <button
              type="button"
              onClick={() => void open(item)}
              {...tourFieldAttr(
                'caseload.student-version',
                'caseload',
                `row-${i}`
              )}
              className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50"
            >
              <ClipboardList
                className="h-4 w-4 shrink-0 text-slate-400"
                aria-hidden
              />
              <span className="min-w-0 flex-1 break-words text-sm font-medium text-slate-900">
                {item.title || 'Quiz'}
              </span>
              {loadingId === item.sessionId ? (
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin text-slate-400"
                  aria-label="Loading"
                />
              ) : (
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-slate-300"
                  aria-hidden
                />
              )}
            </button>
          </li>
        ))}
      </ul>
      {failed && (
        <p role="alert" className="mt-1.5 px-1 text-sm text-red-700">
          Quiz didn&apos;t open. Try again.
        </p>
      )}
      {opened && (
        <OpenDialog
          opened={opened}
          student={student}
          teacherUid={teacherUid}
          classlinkClassId={classlinkClassId}
          calls={calls}
          myEmail={(user?.email ?? '').toLowerCase()}
          onClose={() => setOpened(null)}
        />
      )}
    </div>
  );
};

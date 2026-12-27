import React, { useMemo } from 'react';
import { useAuth } from '@/context/useAuth';
import { Btn } from '@/components/admin/Organization/components/primitives';
import { tourAttr } from '@/config/tourAnchors';
import { LandingGradebook } from '@/components/student/landing/LandingGradebook';
import type { StudentGradesState } from '@/hooks/useStudentGrades';
import { EMPTY_LANDING, previewedWork } from '@/utils/studentLanding';
import {
  buildStudentGradesPreview,
  seenMarksFor,
  studentGradeRows,
  type PreviewInputs,
} from '@/utils/gradebook/studentGrades';

export const PreviewAsStudentButton: React.FC<{ onClick: () => void }> = ({
  onClick,
}) => {
  const { canAccessFeature } = useAuth();
  if (!canAccessFeature('student-gradebook')) return null;
  return (
    <Btn
      variant="primary"
      {...tourAttr('gradebook.student.preview')}
      onClick={onClick}
    >
      Preview as student
    </Btn>
  );
};

interface StudentGradesPreviewProps {
  firstName: string;
  lastName: string;
  className: string;
  inputs: PreviewInputs;
  onExit: () => void;
}

const PREVIEW_NEW_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export const StudentGradesPreview: React.FC<StudentGradesPreviewProps> = ({
  firstName,
  lastName,
  className,
  inputs,
  onExit,
}) => {
  const { user } = useAuth();
  const grades = useMemo(
    (): StudentGradesState & { status: 'ready' } => ({
      status: 'ready',
      data: buildStudentGradesPreview(inputs),
    }),
    [inputs]
  );
  const previewed = useMemo(
    () => previewedWork(inputs.rows, inputs.now),
    [inputs]
  );
  const seen = seenMarksFor(
    studentGradeRows(grades.data).filter(
      (row) => inputs.now - row.updatedAt >= PREVIEW_NEW_WINDOW_MS
    )
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl bg-brand-blue-primary px-4 py-2.5 text-sm text-white">
        <b>
          Previewing as {firstName} {lastName}
        </b>
        <span>This is the Gradebook tab the student sees.</span>
        <span className="flex-1" />
        <Btn
          size="sm"
          {...tourAttr('gradebook.student.preview-exit')}
          onClick={onExit}
        >
          Back to gradebook
        </Btn>
      </div>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">
          {className}
        </h2>
        <LandingGradebook
          grades={grades}
          partition={EMPTY_LANDING}
          previewed={previewed}
          checks={{}}
          nowMs={inputs.now}
          studentUid={null}
          classId=""
          teachers={user?.displayName ?? ''}
          initialSeen={seen}
          onLockedClick={() => undefined}
        />
        <div className="flex flex-col gap-1 text-xs text-slate-600">
          {grades.data.standards === null && (
            <p>
              Standards mastery is off for this class. Turn it on in Settings.
            </p>
          )}
          <p>
            Unpublished scores, private comments and hidden flags never reach
            the student.
          </p>
        </div>
      </div>
    </div>
  );
};

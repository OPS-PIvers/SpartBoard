import React from 'react';
import type { GlobalFeature } from '@/types';
import { ViewHeader } from '@/components/admin/Organization/components/primitives';
import { PreviewRow } from '@/components/admin/access/PreviewsPanel';
import { useGlobalPermissionsEditor } from '@/components/admin/access/useGlobalPermissionsEditor';
import { StudentLandingSample } from '@/components/student/landing/StudentLandingSample';
import { useAuth } from '@/context/useAuth';

const STUDENT_PAGE_FEATURES: GlobalFeature[] = [
  'student-gradebook',
  'student-results-overview',
];

const blockLinks = (e: React.MouseEvent) => {
  if ((e.target as HTMLElement).closest('a')) e.preventDefault();
};

export const StudentPageView: React.FC = () => {
  const editor = useGlobalPermissionsEditor();
  const { isAdmin } = useAuth();
  const gradesEnabled = editor.getPermission('student-gradebook').enabled;
  const resultsEnabled = editor.getPermission(
    'student-results-overview'
  ).enabled;

  return (
    <div className="pb-6">
      <ViewHeader
        title="Student page"
        blurb="What students see when they sign in."
      />
      {isAdmin !== true ? null : editor.loading ? (
        <div className="py-4 text-sm text-slate-500">Loading...</div>
      ) : (
        <div className="divide-y divide-slate-200 border-y border-slate-200">
          {STUDENT_PAGE_FEATURES.map((id) => (
            <PreviewRow key={id} featureId={id} editor={editor} />
          ))}
        </div>
      )}
      <div
        onClickCapture={blockLinks}
        className="mt-5 h-[640px] overflow-hidden rounded-lg border border-slate-200"
      >
        <StudentLandingSample
          key={`${gradesEnabled ? 'grades' : 'completed'}-${resultsEnabled}`}
          gradesEnabled={gradesEnabled}
          initialClassId={resultsEnabled ? null : 'eng'}
          embedded
          retakes={resultsEnabled}
          results={resultsEnabled}
        />
      </div>
    </div>
  );
};

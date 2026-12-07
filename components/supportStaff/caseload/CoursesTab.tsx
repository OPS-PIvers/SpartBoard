import React, { useMemo, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { GRADEBOOK_KIND_META } from '@/components/gradebook/kindMeta';
import { ClassPageAgenda } from '@/components/student/landing/ClassPageAgenda';
import { StudentLandingLayout } from '@/components/student/landing/StudentLandingLayout';
import { LandingRowExtrasContext } from '@/components/student/landing/rowExtras';
import type { LandingTab } from '@/components/student/landing/types';
import { classPageView, readClassPageCopy } from '@/hooks/useClassPageAgendas';
import { useCaseloadStudent } from '@/hooks/supportStaff/useCaseload';
import { partitionLanding } from '@/utils/studentLanding';
import { useStudentFeatureOpen } from '@/hooks/useStudentGrades';
import { caseloadLanding } from '@/utils/supportStaff/caseloadLanding';
import {
  caseloadClassKey,
  caseloadWorkWhen,
  type CaseloadSource,
  type CaseloadStudent,
  type CaseloadStudentWork,
} from '@/utils/supportStaff/caseload';
import { CaseloadMessage } from './CaseloadMessage';
import { CaseloadWorkView } from './CaseloadWorkView';

const ROW_ANCHORS = new Set([
  'student.assignments.work-row',
  'student.assignments.live-join',
  'gradebook.student-view.done-row',
]);

const scoreTone = (w: CaseloadStudentWork): string => {
  if (w.awaitingGrade)
    return 'border border-dashed border-slate-400 text-slate-700';
  const p = w.percent ?? 0;
  if (p >= 80) return 'bg-emerald-100 text-emerald-800';
  if (p >= 60) return 'bg-amber-100 text-amber-800';
  return 'bg-red-100 text-red-800';
};

/** Staff-only marks beside the student's own row: New since the staff member was added, and the score. */
const StaffMarks: React.FC<{ work: CaseloadStudentWork }> = ({ work }) => (
  <>
    {work.isNew && (
      <span className="shrink-0 rounded-full bg-brand-blue-primary px-2 py-0.5 text-xs font-bold text-white">
        New
      </span>
    )}
    {work.status === 'done' && work.percent !== null && (
      <span
        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${scoreTone(work)}`}
        title={
          work.awaitingGrade
            ? 'A written response is not graded yet.'
            : undefined
        }
      >
        {work.percent}%
      </span>
    )}
  </>
);

/** The student's own My Assignments page, with every row opening the staff view of that work. */
export const CoursesTab: React.FC<{
  source: CaseloadSource;
  student: CaseloadStudent;
  now: number;
  /** Work to open straight away, from All students. */
  initialOpen?: string | null;
}> = ({ source, student, now, initialOpen = null }) => {
  const { state, reload } = useCaseloadStudent(source, student.sourcedId);
  const [opened, setOpened] = useState<string | null>(initialOpen);
  const [classId, setClassId] = useState<string | null>(null);
  const [tab, setTab] = useState<LandingTab>('assignments');
  const data = state.status === 'ready' ? state.data : null;
  const landing = useMemo(() => caseloadLanding(data ?? []), [data]);
  // Mirrors what the student sees on their own page.
  const attemptsLeftOn = useStudentFeatureOpen('student-attempts-left');
  const partition = useMemo(
    () =>
      partitionLanding(landing.assignments, landing.checks, now, null, {
        retakes: attemptsLeftOn,
      }),
    [landing, now, attemptsLeftOn]
  );
  const selected = data?.find((c) => caseloadClassKey(c) === classId);
  const agenda = useMemo(() => {
    if (!selected) return null;
    const copy = readClassPageCopy(
      selected.teacherUid,
      selected.classPage ?? undefined
    );
    return classPageView(copy ? [copy] : []);
  }, [selected]);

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
        title="Courses didn't load."
        action={{
          label: 'Try again',
          onClick: reload,
          anchor: tourAttr('caseload.retry'),
        }}
      />
    );

  const hit = opened ? landing.byId.get(opened) : undefined;
  const openClass = hit
    ? state.data.find((c) => caseloadClassKey(c) === hit.classKey)
    : undefined;
  if (hit && openClass) {
    const work = hit.work;
    const meta = GRADEBOOK_KIND_META[work.kind];
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-24">
        <div>
          <button
            type="button"
            onClick={() => setOpened(null)}
            {...tourAttr('caseload.back')}
            className="-ml-1 inline-flex min-h-[32px] items-center gap-1 rounded-sm px-1 text-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back to courses
          </button>
          <h3 className="mt-1 break-words text-base font-bold text-slate-900">
            {work.title || meta.label}
          </h3>
          <p className="text-sm text-slate-500">
            {[meta.label, openClass.className, caseloadWorkWhen(work, now)]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <CaseloadWorkView
          source={source}
          input={{
            teacherUid: openClass.teacherUid,
            rosterId: openClass.rosterId,
            kind: work.kind,
            sessionId: work.sessionId,
          }}
          students={[student]}
          only={student.sourcedId}
          classlinkClassId={openClass.classlinkClassId}
        />
      </div>
    );
  }

  // Every row is the student's real link; staff get their own view of that work instead.
  const intercept = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    const row = target.closest<HTMLElement>('[data-tour-field]');
    const link = target.closest('a[href^="#caseload/"]');
    const id =
      row && ROW_ANCHORS.has(row.dataset.tour ?? '')
        ? row.dataset.tourField
        : undefined;
    // Agenda and other real links pass through; only the student's work links are swallowed.
    if (link || (id && landing.byId.has(id))) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (e.type === 'click' && id && landing.byId.has(id)) setOpened(id);
  };

  return (
    <div
      className="min-h-[28rem] flex-1 overflow-hidden rounded-2xl border border-slate-200"
      onClickCapture={intercept}
      onAuxClickCapture={intercept}
    >
      <LandingRowExtrasContext.Provider
        value={(id) => {
          const w = landing.byId.get(id)?.work;
          return w ? <StaffMarks work={w} /> : null;
        }}
      >
        <StudentLandingLayout
          embedded
          classes={landing.classes}
          partition={partition}
          checks={landing.checks}
          inSessionIds={new Set()}
          nowMs={now}
          selectedClassId={selected ? classId : null}
          onSelectClass={setClassId}
          tab={tab}
          onTabChange={setTab}
          gradesEnabled={false}
          firstName={student.givenName}
          pseudonymUid={null}
          onLockedClick={(a) => setOpened(a.compositeId)}
          onOpenGradeOnly={(item) => setOpened(item.key)}
          classTop={
            agenda && (agenda.agendas.length || agenda.links.length) ? (
              <ClassPageAgenda
                view={agenda}
                embedUrlFor={source.agendaEmbedUrl}
              />
            ) : undefined
          }
        />
      </LandingRowExtrasContext.Provider>
    </div>
  );
};

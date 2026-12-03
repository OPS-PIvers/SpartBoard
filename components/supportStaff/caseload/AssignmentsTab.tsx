import React, { useMemo, useState } from 'react';
import { ArrowLeft, ChevronRight, Loader2 } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { GRADEBOOK_KIND_META } from '@/components/gradebook/kindMeta';
import { ClassPageAgenda } from '@/components/student/landing/ClassPageAgenda';
import { classPageView, readClassPageCopy } from '@/hooks/useClassPageAgendas';
import { useCaseloadStudent } from '@/hooks/supportStaff/useCaseload';
import {
  caseloadClassKey,
  caseloadSection,
  caseloadWorkWhen,
  formatCaseloadTime,
  type CaseloadSection,
  type CaseloadSource,
  type CaseloadStudent,
  type CaseloadStudentClass,
  type CaseloadStudentWork,
} from '@/utils/supportStaff/caseload';
import { CaseloadMessage } from './CaseloadMessage';
import { CaseloadWorkView } from './CaseloadWorkView';

const SECTIONS: { id: CaseloadSection; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'expired', label: 'Expired' },
  { id: 'completed', label: 'Completed' },
];

const statusText = (w: CaseloadStudentWork, now: number): string => {
  const section = caseloadSection(w);
  if (section === 'completed')
    return w.submittedAt !== null
      ? `Submitted ${formatCaseloadTime(w.submittedAt)}`
      : 'Submitted';
  if (section === 'expired') return 'Not submitted';
  const state = w.status === 'inProgress' ? 'In progress' : 'Not started';
  return [state, caseloadWorkWhen(w, now)].filter(Boolean).join(' · ');
};

const Score: React.FC<{ work: CaseloadStudentWork }> = ({ work }) => {
  if (work.status !== 'done' || work.percent === null) return null;
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
        work.awaitingGrade
          ? 'bg-amber-100 text-amber-800'
          : 'bg-brand-blue-lighter text-brand-blue-dark'
      }`}
      title={
        work.awaitingGrade ? 'A written response is not graded yet.' : undefined
      }
    >
      {work.percent}%
    </span>
  );
};

const WorkRows: React.FC<{
  items: CaseloadStudentWork[];
  offset: number;
  now: number;
  onOpen: (w: CaseloadStudentWork) => void;
}> = ({ items, offset, now, onOpen }) => (
  <ul className="divide-y divide-slate-200 border-y border-slate-200">
    {items.map((w, i) => {
      const meta = GRADEBOOK_KIND_META[w.kind];
      const Icon = meta.icon;
      return (
        <li key={`${w.kind}:${w.sessionId}`}>
          <button
            type="button"
            onClick={() => onOpen(w)}
            {...tourFieldAttr(
              'caseload.work-row',
              'caseload',
              `row-${offset + i}`
            )}
            className="flex min-h-[44px] w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-blue-primary"
          >
            <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-medium text-slate-900">
                {w.title || meta.label}
              </span>
              <span className="block text-xs text-slate-500">
                {[meta.label, statusText(w, now)].join(' · ')}
              </span>
            </span>
            {w.isNew && (
              <span className="shrink-0 text-xs font-semibold text-brand-blue-primary">
                New
              </span>
            )}
            <Score work={w} />
            <ChevronRight
              className="h-4 w-4 shrink-0 text-slate-300"
              aria-hidden
            />
          </button>
        </li>
      );
    })}
  </ul>
);

const ClassBlock: React.FC<{
  cls: CaseloadStudentClass;
  index: number;
  offset: number;
  now: number;
  agendaOpen: boolean;
  onToggleAgenda: () => void;
  embedUrlFor?: (fileId: string) => string;
  onOpen: (w: CaseloadStudentWork) => void;
}> = ({
  cls,
  index,
  offset,
  now,
  agendaOpen,
  onToggleAgenda,
  embedUrlFor,
  onOpen,
}) => {
  const page = useMemo(() => {
    const copy = readClassPageCopy(cls.teacherUid, cls.classPage ?? undefined);
    return classPageView(copy ? [copy] : []);
  }, [cls.teacherUid, cls.classPage]);
  const hasPage = page.agendas.length > 0 || page.links.length > 0;
  const sections = SECTIONS.map(({ id, label }) => ({
    id,
    label,
    items: cls.work.filter((w) => caseloadSection(w) === id),
  })).filter((sec) => sec.items.length > 0);
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h3 className="break-words text-base font-bold text-slate-900">
            {cls.className}
          </h3>
          {cls.teacherName && (
            <p className="text-sm text-slate-500">{cls.teacherName}</p>
          )}
        </div>
        {hasPage && (
          <button
            type="button"
            onClick={onToggleAgenda}
            aria-expanded={agendaOpen}
            {...tourFieldAttr(
              'caseload.agenda-toggle',
              'caseload',
              `row-${index}`
            )}
            className="min-h-[32px] rounded-sm text-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
          >
            {agendaOpen ? 'Hide agenda' : 'Show agenda'}
          </button>
        )}
      </div>
      {hasPage && agendaOpen && (
        <div className="max-w-3xl">
          <ClassPageAgenda view={page} embedUrlFor={embedUrlFor} />
        </div>
      )}
      {cls.work.length === 0 ? (
        <p className="border-y border-slate-200 py-3 text-sm text-slate-500">
          Nothing has been assigned in {cls.className} yet.
        </p>
      ) : (
        sections.map(({ id, label, items }, n) => (
          <div key={id}>
            <h4 className="mb-1.5 text-sm font-semibold text-slate-600">
              {label}{' '}
              <span className="font-normal tabular-nums text-slate-400">
                {items.length}
              </span>
            </h4>
            <WorkRows
              items={items}
              offset={
                offset +
                sections.slice(0, n).reduce((sum, x) => sum + x.items.length, 0)
              }
              now={now}
              onOpen={onOpen}
            />
          </div>
        ))
      )}
    </section>
  );
};

/** One student's work in each Class the caller sees them in: open, expired and completed, with the Class agenda (CASELOAD_REDESIGN.md C5, C6). */
export const AssignmentsTab: React.FC<{
  source: CaseloadSource;
  student: CaseloadStudent;
  /** A Class key, or null for every Class. */
  classKey: string | null;
  now: number;
}> = ({ source, student, classKey, now }) => {
  const { state, reload } = useCaseloadStudent(source, student.sourcedId);
  const [opened, setOpened] = useState<{
    classKey: string;
    kind: CaseloadStudentWork['kind'];
    sessionId: string;
  } | null>(null);
  const [agenda, setAgenda] = useState<Record<string, boolean>>({});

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
        title="Assignments didn't load."
        action={{
          label: 'Try again',
          onClick: reload,
          anchor: tourAttr('caseload.retry'),
        }}
      />
    );

  const classes = state.data.filter(
    (c) => classKey === null || caseloadClassKey(c) === classKey
  );
  const openClass = opened
    ? state.data.find((c) => caseloadClassKey(c) === opened.classKey)
    : undefined;
  const work = openClass?.work.find(
    (w) => w.kind === opened?.kind && w.sessionId === opened?.sessionId
  );

  if (openClass && work) {
    const meta = GRADEBOOK_KIND_META[work.kind];
    return (
      <div className="flex flex-col gap-4">
        <div>
          <button
            type="button"
            onClick={() => setOpened(null)}
            {...tourAttr('caseload.back')}
            className="-ml-1 inline-flex min-h-[32px] items-center gap-1 rounded-sm px-1 text-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back to assignments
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

  return (
    <div className="flex flex-col gap-8">
      {classes.map((cls, i) => {
        const key = caseloadClassKey(cls);
        const start = classes
          .slice(0, i)
          .reduce((sum, c) => sum + c.work.length, 0);
        return (
          <ClassBlock
            key={key}
            cls={cls}
            index={i}
            offset={start}
            now={now}
            agendaOpen={agenda[key] ?? classes.length === 1}
            onToggleAgenda={() =>
              setAgenda((cur) => ({
                ...cur,
                [key]: !(cur[key] ?? classes.length === 1),
              }))
            }
            embedUrlFor={source.agendaEmbedUrl}
            onOpen={(w) =>
              setOpened({ classKey: key, kind: w.kind, sessionId: w.sessionId })
            }
          />
        );
      })}
    </div>
  );
};

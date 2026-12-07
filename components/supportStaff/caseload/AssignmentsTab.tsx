import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  ChevronRight,
  Clock,
  Loader2,
} from 'lucide-react';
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
import {
  caseloadLook,
  kindAccent,
  scoreTone,
  SECTION_TONE,
  type CaseloadLook,
} from './caseloadTone';

const SECTIONS: { id: CaseloadSection; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'expired', label: 'Expired' },
  { id: 'completed', label: 'Completed' },
];

const statusParts = (
  w: CaseloadStudentWork,
  now: number
): { state: string; when: string | null; tone: string } => {
  const section = caseloadSection(w);
  if (section === 'completed')
    return {
      state: 'Submitted',
      when: w.submittedAt !== null ? formatCaseloadTime(w.submittedAt) : null,
      tone: 'text-emerald-700',
    };
  if (section === 'expired')
    return { state: 'Not submitted', when: null, tone: 'text-red-700' };
  return w.status === 'inProgress'
    ? {
        state: 'In progress',
        when: caseloadWorkWhen(w, now) || null,
        tone: 'text-amber-700',
      }
    : {
        state: 'Not started',
        when: caseloadWorkWhen(w, now) || null,
        tone: 'text-slate-600',
      };
};

const Score: React.FC<{ work: CaseloadStudentWork }> = ({ work }) => {
  if (work.status !== 'done' || work.percent === null) return null;
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${scoreTone(
        work.percent,
        work.awaitingGrade
      )}`}
      title={
        work.awaitingGrade ? 'A written response is not graded yet.' : undefined
      }
    >
      {work.percent}%
    </span>
  );
};

const KindIcon: React.FC<{
  kind: CaseloadStudentWork['kind'];
  look: CaseloadLook;
}> = ({ kind, look }) => {
  const Icon = GRADEBOOK_KIND_META[kind].icon;
  const accent = kindAccent(kind);
  if (look === 'a')
    return (
      <Icon
        className="h-5 w-5 shrink-0"
        style={{ color: accent }}
        aria-hidden
      />
    );
  return (
    <span
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
      style={
        look === 'b'
          ? { backgroundColor: `${accent}1f`, color: accent }
          : { backgroundColor: accent, color: '#fff' }
      }
      aria-hidden
    >
      <Icon className="h-4 w-4" />
    </span>
  );
};

const StatusWord: React.FC<{ work: CaseloadStudentWork; now: number }> = ({
  work,
  now,
}) => {
  const { state, tone } = statusParts(work, now);
  if (work.status === 'done') return null;
  const Icon =
    caseloadSection(work) === 'expired'
      ? AlertCircle
      : work.status === 'inProgress'
        ? Clock
        : null;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 text-xs font-semibold ${tone}`}
    >
      {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
      {state}
    </span>
  );
};

const WorkRows: React.FC<{
  items: CaseloadStudentWork[];
  offset: number;
  now: number;
  look: CaseloadLook;
  onOpen: (w: CaseloadStudentWork) => void;
}> = ({ items, offset, now, look, onOpen }) => (
  <ul className="divide-y divide-slate-200 border-y border-slate-200 bg-white">
    {items.map((w, i) => {
      const meta = GRADEBOOK_KIND_META[w.kind];
      const { state, when, tone } = statusParts(w, now);
      const missed = caseloadSection(w) === 'expired';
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
            className={`flex min-h-[52px] w-full items-center gap-3 px-3 py-2.5 text-left focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-blue-primary ${
              look === 'c' && missed
                ? 'bg-red-50/60 hover:bg-red-50'
                : 'hover:bg-slate-50'
            }`}
          >
            <KindIcon kind={w.kind} look={look} />
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-semibold text-slate-900">
                {w.title || meta.label}
              </span>
              {look === 'c' ? (
                <span className="block text-xs text-slate-600">
                  <span
                    className="font-semibold"
                    style={{ color: kindAccent(w.kind) }}
                  >
                    {meta.label}
                  </span>
                  {[when && w.status === 'done' ? `Submitted ${when}` : when]
                    .filter(Boolean)
                    .map((t) => ` · ${t}`)}
                </span>
              ) : (
                <span className="block text-xs text-slate-600">
                  {meta.label}
                  {' · '}
                  <span className={`font-semibold ${tone}`}>{state}</span>
                  {when && ` · ${when}`}
                </span>
              )}
            </span>
            {w.isNew && (
              <span className="shrink-0 rounded-full bg-brand-blue-primary px-2 py-0.5 text-xs font-bold text-white">
                New
              </span>
            )}
            {look === 'c' && <StatusWord work={w} now={now} />}
            <Score work={w} />
            <ChevronRight
              className="h-4 w-4 shrink-0 text-slate-400"
              aria-hidden
            />
          </button>
        </li>
      );
    })}
  </ul>
);

const SectionHeading: React.FC<{
  id: CaseloadSection;
  label: string;
  count: number;
  look: CaseloadLook;
}> = ({ id, label, count, look }) => {
  const tone = SECTION_TONE[id];
  const Icon = tone.icon;
  if (look === 'b')
    return (
      <h4
        className={`flex items-center gap-2 px-3 py-1.5 text-sm font-bold ${tone.band}`}
      >
        <Icon className="h-4 w-4" aria-hidden />
        {label}
        <span className="font-semibold tabular-nums opacity-80">{count}</span>
      </h4>
    );
  return (
    <h4
      className={`mb-1.5 flex items-center gap-2 text-sm font-bold ${
        look === 'a' ? tone.text : 'text-slate-800'
      }`}
    >
      <Icon className={`h-4 w-4 ${tone.text}`} aria-hidden />
      {label}
      <span
        className={`rounded-full px-1.5 text-xs font-bold tabular-nums ${tone.count}`}
      >
        {count}
      </span>
    </h4>
  );
};

const ClassBlock: React.FC<{
  cls: CaseloadStudentClass;
  look: CaseloadLook;
  index: number;
  offset: number;
  now: number;
  agendaOpen: boolean;
  onToggleAgenda: () => void;
  embedUrlFor?: (fileId: string) => string;
  onOpen: (w: CaseloadStudentWork) => void;
}> = ({
  cls,
  look,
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
      <div
        className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 ${
          look === 'c' ? 'rounded-lg bg-brand-blue-lighter px-3 py-2' : ''
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          {look !== 'c' && (
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                look === 'b'
                  ? 'bg-brand-blue-primary text-white'
                  : 'bg-brand-blue-lighter text-brand-blue-primary'
              }`}
              aria-hidden
            >
              <BookOpen className="h-5 w-5" />
            </span>
          )}
          <div className="min-w-0">
            <h3 className="break-words text-lg font-bold text-brand-blue-dark">
              {cls.className}
            </h3>
            {cls.teacherName && (
              <p className="text-sm text-slate-600">{cls.teacherName}</p>
            )}
          </div>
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
            <SectionHeading
              id={id}
              label={label}
              count={items.length}
              look={look}
            />
            <WorkRows
              look={look}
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
  const look = caseloadLook();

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
            look={look}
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

import React, { useState } from 'react';
import { ArrowLeft, ChevronRight, Loader2, UsersRound } from 'lucide-react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { GRADEBOOK_KIND_META } from '@/components/gradebook/kindMeta';
import { useCaseload } from '@/hooks/supportStaff/useCaseload';
import {
  caseloadStudentName,
  caseloadWorkWhen,
  compareCaseloadStudents,
  type CaseloadClass,
  type CaseloadSource,
  type CaseloadStudent,
  type CaseloadWorkItem,
} from '@/utils/supportStaff/caseload';
import { CaseloadMessage } from './CaseloadMessage';
import { CaseloadWorkView } from './CaseloadWorkView';
import { CASELOAD_STUDENT_PANELS } from './studentPanels';

type View =
  | { view: 'home' }
  | { view: 'work'; classKey: string; sessionId: string }
  | { view: 'student'; classKey: string; sourcedId: string };

const classKeyOf = (c: CaseloadClass) => `${c.teacherUid}/${c.rosterId}`;

const SectionLabel: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <h3 className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
    {children}
  </h3>
);

const WorkRow: React.FC<{
  item: CaseloadWorkItem;
  cls: CaseloadClass;
  index: number;
  now: number;
  showWho: boolean;
  onOpen: () => void;
}> = ({ item, cls, index, now, showWho, onOpen }) => {
  const meta = GRADEBOOK_KIND_META[item.kind];
  const Icon = meta.icon;
  const when = caseloadWorkWhen(item, now);
  const who =
    showWho && item.studentIds.length < cls.students.length
      ? cls.students
          .filter((s) => item.studentIds.includes(s.sourcedId))
          .sort(compareCaseloadStudents)
          .map(caseloadStudentName)
          .join('; ')
      : '';
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        {...tourFieldAttr('caseload.work-row', 'caseload', `row-${index}`)}
        className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50"
      >
        <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-medium text-slate-900">
            {item.title || meta.label}
          </span>
          <span className="block text-xs text-slate-500">
            {[meta.label, when, who].filter(Boolean).join(' · ')}
          </span>
        </span>
        {item.isNew && (
          <span className="shrink-0 text-xs font-semibold text-brand-blue-primary">
            New
          </span>
        )}
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" aria-hidden />
      </button>
    </li>
  );
};

const WorkList: React.FC<{
  cls: CaseloadClass;
  items: CaseloadWorkItem[];
  now: number;
  showWho: boolean;
  onOpen: (item: CaseloadWorkItem) => void;
}> = ({ cls, items, now, showWho, onOpen }) =>
  items.length === 0 ? (
    <p className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-500">
      No work assigned yet.
    </p>
  ) : (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
      {items.map((item, i) => (
        <WorkRow
          key={`${item.kind}:${item.sessionId}`}
          item={item}
          cls={cls}
          index={i}
          now={now}
          showWho={showWho}
          onOpen={() => onOpen(item)}
        />
      ))}
    </ul>
  );

const ClassSection: React.FC<{
  cls: CaseloadClass;
  now: number;
  onOpenWork: (item: CaseloadWorkItem) => void;
  onOpenStudent: (s: CaseloadStudent) => void;
}> = ({ cls, now, onOpenWork, onOpenStudent }) => {
  const students = [...cls.students].sort(compareCaseloadStudents);
  return (
    <section className="flex flex-col gap-3">
      <div className="px-1">
        <h2 className="break-words text-lg font-bold text-slate-900">
          {cls.className}
        </h2>
        {cls.teacherName && (
          <p className="text-sm text-slate-500">{cls.teacherName}</p>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div>
          <SectionLabel>Students</SectionLabel>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {students.map((s, i) => (
              <li key={s.sourcedId}>
                <button
                  type="button"
                  onClick={() => onOpenStudent(s)}
                  {...tourFieldAttr(
                    'caseload.student-row',
                    'caseload',
                    `row-${i}`
                  )}
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-medium text-slate-900 hover:bg-slate-50"
                >
                  <span className="min-w-0 flex-1 break-words">
                    {caseloadStudentName(s)}
                  </span>
                  <ChevronRight
                    className="h-4 w-4 shrink-0 text-slate-300"
                    aria-hidden
                  />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <SectionLabel>Assignments</SectionLabel>
          <WorkList
            cls={cls}
            items={cls.work}
            now={now}
            showWho
            onOpen={onOpenWork}
          />
        </div>
      </div>
    </section>
  );
};

/** Full page for support staff (SUPPORT_STAFF.md slice 2): their students by Class and the work each was given. */
export const CaseloadPage: React.FC<{
  source: CaseloadSource;
  enabled: boolean;
  onClose: () => void;
  /** Fixed clock for fixtures; defaults to the time the page opened. */
  now?: number;
}> = ({ source, enabled, onClose, now: fixedNow }) => {
  const { state, reload } = useCaseload(source, enabled);
  const [view, setView] = useState<View>({ view: 'home' });
  const [openedAt] = useState(() => Date.now());
  const now = fixedNow ?? openedAt;
  const classes = state.status === 'ready' ? state.data : [];
  const cls =
    view.view === 'home'
      ? undefined
      : classes.find((c) => classKeyOf(c) === view.classKey);
  const work =
    view.view === 'work'
      ? cls?.work.find((w) => w.sessionId === view.sessionId)
      : undefined;
  const student =
    view.view === 'student'
      ? cls?.students.find((s) => s.sourcedId === view.sourcedId)
      : undefined;
  const home = () => setView({ view: 'home' });

  const openWork = (c: CaseloadClass, item: CaseloadWorkItem) =>
    setView({
      view: 'work',
      classKey: classKeyOf(c),
      sessionId: item.sessionId,
    });

  let body: React.ReactNode;
  if (!enabled) {
    body = <CaseloadMessage title="Caseload is not available" />;
  } else if (state.status === 'loading') {
    body = (
      <div className="flex justify-center py-16">
        <Loader2
          className="h-6 w-6 animate-spin text-brand-blue-primary"
          aria-label="Loading"
        />
      </div>
    );
  } else if (state.status === 'error') {
    body = (
      <CaseloadMessage
        title="Caseload didn't load."
        action={{ label: 'Try again', onClick: reload }}
      />
    );
  } else if (cls && work) {
    const meta = GRADEBOOK_KIND_META[work.kind];
    const when = caseloadWorkWhen(work, now);
    body = (
      <div className="flex flex-col gap-4">
        <div className="px-1">
          <h2 className="break-words text-lg font-bold text-slate-900">
            {work.title || meta.label}
          </h2>
          <p className="text-sm text-slate-500">
            {[meta.label, cls.className, when].filter(Boolean).join(' · ')}
          </p>
        </div>
        <CaseloadWorkView
          source={source}
          input={{
            teacherUid: cls.teacherUid,
            rosterId: cls.rosterId,
            kind: work.kind,
            sessionId: work.sessionId,
          }}
          students={cls.students}
          classlinkClassId={cls.classlinkClassId}
        />
      </div>
    );
  } else if (cls && student) {
    const items = cls.work.filter((w) =>
      w.studentIds.includes(student.sourcedId)
    );
    body = (
      <div className="flex flex-col gap-4">
        <div className="px-1">
          <h2 className="break-words text-lg font-bold text-slate-900">
            {caseloadStudentName(student)}
          </h2>
          <p className="text-sm text-slate-500">
            {[cls.className, cls.teacherName].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div>
          <SectionLabel>Assignments</SectionLabel>
          <WorkList
            cls={cls}
            items={items}
            now={now}
            showWho={false}
            onOpen={(item) => openWork(cls, item)}
          />
        </div>
        {CASELOAD_STUDENT_PANELS.map(({ id, Panel }) => (
          <Panel
            key={id}
            student={student}
            teacherUid={cls.teacherUid}
            rosterId={cls.rosterId}
            classlinkClassId={cls.classlinkClassId}
            className={cls.className}
            source={source}
          />
        ))}
      </div>
    );
  } else if (classes.length === 0) {
    body = (
      <CaseloadMessage
        title="No students yet"
        body="A teacher adds you to students in their class."
      />
    );
  } else {
    body = (
      <div className="flex flex-col gap-8">
        {classes.map((c) => (
          <ClassSection
            key={classKeyOf(c)}
            cls={c}
            now={now}
            onOpenWork={(item) => openWork(c, item)}
            onOpenStudent={(s) =>
              setView({
                view: 'student',
                classKey: classKeyOf(c),
                sourcedId: s.sourcedId,
              })
            }
          />
        ))}
      </div>
    );
  }

  const inside = view.view !== 'home' && !!cls;
  return (
    <div
      className="fixed inset-0 z-modal flex flex-col overscroll-none bg-slate-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="caseload-title"
    >
      <header className="flex h-14 shrink-0 items-center gap-3 bg-brand-blue-primary px-4 text-white shadow-xs md:h-16">
        <button
          type="button"
          onClick={inside ? home : onClose}
          {...(inside ? tourAttr('caseload.back') : tourAttr('caseload.close'))}
          className="relative touch-target-expand -ml-1.5 rounded-lg p-1.5 hover:bg-white/20"
          aria-label={inside ? 'Back to Caseload' : 'Back to board'}
          title={inside ? 'Back to Caseload' : 'Back to board'}
        >
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <UsersRound
          className="hidden h-5 w-5 text-white/70 md:block"
          aria-hidden
        />
        <h1 id="caseload-title" className="text-base font-bold md:text-lg">
          Caseload
        </h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto pb-24">
        <div className="mx-auto w-full max-w-4xl px-4 py-6">{body}</div>
      </div>
    </div>
  );
};

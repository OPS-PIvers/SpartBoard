import React from 'react';
import { CheckCircle2, Circle, XCircle } from 'lucide-react';
import {
  formatCaseloadTime,
  type CaseloadDetailItem,
  type CaseloadKind,
  type CaseloadNowRow,
  type CaseloadWorkRow,
} from '@/utils/supportStaff/caseload';
import {
  caseloadAgo,
  caseloadProgressText,
  caseloadStatusKind,
  caseloadStatusLabel,
} from '@/utils/supportStaff/caseloadStatus';
import { CaseloadProgressMeter } from './CaseloadProgressMeter';

const LEVEL: Record<
  'new' | 'learning' | 'familiar' | 'mastered',
  { label: string; dot: string }
> = {
  mastered: { label: 'Mastered', dot: 'bg-emerald-500' },
  familiar: { label: 'Familiar', dot: 'bg-sky-500' },
  learning: { label: 'Learning', dot: 'bg-amber-500' },
  new: { label: 'New', dot: 'bg-slate-300' },
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div className="min-w-0">
    <dt className="text-xs font-semibold text-slate-500">{label}</dt>
    <dd className="mt-0.5 font-semibold text-slate-800 tabular-nums">
      {children}
    </dd>
  </div>
);

/** Status, progress, last activity and score for one student on one piece of work. */
export const CaseloadStudentSummary: React.FC<{
  row: Omit<CaseloadWorkRow, 'response'> &
    Partial<Pick<CaseloadNowRow, 'handRaised' | 'waitingForStart' | 'paused'>>;
  kind: CaseloadKind;
  clock: number;
}> = ({ row, kind, clock }) => {
  const status = { ...row, kind };
  const statusKind = caseloadStatusKind(status, clock);
  const progress = caseloadProgressText(row.progress);
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <dl className="grid grid-cols-2 gap-4 text-[15px] [@container(min-width:36rem)]:grid-cols-4">
        <Field label="Status">
          <span
            className={
              statusKind === 'working' ? 'text-emerald-700' : undefined
            }
          >
            {caseloadStatusLabel(status, clock)}
          </span>
        </Field>
        <Field label="Progress">{progress ?? 'None yet'}</Field>
        <Field label="Last active">
          {row.activeAt ? `${caseloadAgo(row.activeAt, clock)} ago` : 'Never'}
        </Field>
        {row.status === 'done' &&
        (row.percent !== null || row.awaitingGrade) ? (
          <Field label="Score">
            {row.percent !== null ? `${row.percent}%` : 'Needs grading'}
          </Field>
        ) : (
          <Field label="Submitted">
            {row.status === 'done' && row.submittedAt !== null
              ? formatCaseloadTime(row.submittedAt)
              : row.status === 'done'
                ? 'Yes'
                : 'Not yet'}
          </Field>
        )}
      </dl>
      {row.status !== 'notStarted' && row.progress?.total ? (
        <div className="mt-4">
          <CaseloadProgressMeter progress={row.progress} />
        </div>
      ) : null}
      {row.status === 'done' &&
        (row.percent !== null || row.awaitingGrade) &&
        row.submittedAt !== null && (
          <p className="mt-3 text-sm text-slate-500">
            Submitted {formatCaseloadTime(row.submittedAt)}
          </p>
        )}
    </div>
  );
};

const HEADINGS: Partial<Record<CaseloadKind, string>> = {
  flashcards: 'Cards',
  'guided-learning': 'Slides',
  'video-activity': 'Questions',
};

const DONE_WORD: Partial<Record<CaseloadKind, [string, string]>> = {
  flashcards: ['Answered', 'Not answered'],
  'guided-learning': ['Viewed', 'Not viewed'],
  'video-activity': ['Answered', 'Not answered'],
};

const ItemState: React.FC<{ item: CaseloadDetailItem; kind: CaseloadKind }> = ({
  item,
  kind,
}) => {
  if (item.state === 'done' || item.state === 'open') {
    const [yes, no] = DONE_WORD[kind] ?? ['Done', 'Not yet'];
    const done = item.state === 'done';
    const Icon = done ? CheckCircle2 : Circle;
    return (
      <span
        className={`inline-flex shrink-0 items-center gap-1.5 text-sm ${done ? 'text-emerald-700' : 'text-slate-500'}`}
      >
        <Icon className="h-4 w-4" aria-hidden />
        {done ? yes : no}
      </span>
    );
  }
  const level = LEVEL[item.state];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-sm text-slate-700">
      <span className={`h-2.5 w-2.5 rounded-full ${level.dot}`} aria-hidden />
      {level.label}
    </span>
  );
};

/** Each card, slide or video question, with where this student is on it. */
export const CaseloadStudentItems: React.FC<{
  items: CaseloadDetailItem[];
  kind: CaseloadKind;
}> = ({ items, kind }) => (
  <section className="flex flex-col gap-2">
    <h4 className="text-sm font-bold text-slate-700">
      {HEADINGS[kind] ?? 'Items'}
    </h4>
    <ol className="divide-y divide-slate-200/70 rounded-xl border border-slate-200 bg-white">
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-3 px-4 py-2.5 text-[15px]">
          <span className="w-6 shrink-0 text-right text-slate-400 tabular-nums">
            {i + 1}
          </span>
          <div className="min-w-0 flex-1">
            <p className="break-words text-slate-800">
              {item.label ||
                `${HEADINGS[kind]?.slice(0, -1) ?? 'Item'} ${i + 1}`}
            </p>
            {item.answer != null && item.answer !== '' && (
              <p className="mt-0.5 flex items-start gap-1.5 break-words text-sm text-slate-600">
                {item.correct === true && (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                    aria-label="Correct"
                  />
                )}
                {item.correct === false && (
                  <XCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-brand-red-primary"
                    aria-label="Incorrect"
                  />
                )}
                <span>{item.answer}</span>
              </p>
            )}
          </div>
          <ItemState item={item} kind={kind} />
        </li>
      ))}
    </ol>
  </section>
);

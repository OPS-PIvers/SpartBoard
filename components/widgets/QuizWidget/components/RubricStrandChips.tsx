/**
 * Strand tagging chips for a single annotation — shared by the text popover
 * (`AnnotatedResponseView`) and the audio timestamp notes
 * (`AudioAnnotatedResponseView`).
 *
 * The `name` on each tag is snapshotted when the tag is added, because the
 * student review reads the question's base `rubricSnapshot` and can't resolve
 * a criterion id that came from a per-student override rubric. The live name
 * wins whenever the id is still in the effective rubric. Tag mutation lives in
 * `utils/rubricStrandTags.ts`.
 */

import React from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Rubric } from '@/types';
import { tourFieldAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import {
  orphanedStrandTags,
  strandLabel,
  type RubricStrandTag,
} from '@/utils/rubricStrandTags';

const ROW_BASE =
  'flex min-w-0 items-start gap-1.5 rounded-md px-1.5 py-0.5 text-left text-xs font-semibold transition focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-1 disabled:cursor-not-allowed disabled:opacity-50';

interface ChipsProps {
  /** Effective rubric for this response; no chips render without one. */
  rubric: Rubric | undefined;
  value: RubricStrandTag[] | undefined;
  onToggle: (criterionId: string) => void;
  disabled?: boolean;
  /** Anchor for one strand chip, keyed by criterion id. */
  chipAnchor?: (criterionId: string) => TourAnchorAttrs;
}

/** One check row per criterion, full name shown. Keys 1-9 tag while the list has focus. */
export const RubricStrandChips: React.FC<ChipsProps> = ({
  rubric,
  value,
  onToggle,
  disabled = false,
  chipAnchor,
}) => {
  const { t } = useTranslation();
  const tagged = value ?? [];
  if (!rubric || rubric.criteria.length === 0) return null;
  const orphans = orphanedStrandTags(tagged, rubric);
  const isOn = (id: string) => tagged.some((tg) => tg.criterionId === id);
  return (
    <div className="flex flex-col gap-1">
      <div
        role="group"
        aria-label={t('quizMediaResponse.grading.rubricTags.label')}
        className="flex flex-col"
        onKeyDown={(e) => {
          if (disabled || e.ctrlKey || e.metaKey || e.altKey) return;
          const n = Number(e.key);
          if (!Number.isInteger(n) || n < 1) return;
          const c = rubric.criteria[n - 1];
          if (!c) return;
          e.preventDefault();
          onToggle(c.id);
        }}
      >
        {rubric.criteria.map((c) => {
          const on = isOn(c.id);
          return (
            <button
              {...chipAnchor?.(c.id)}
              key={c.id}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              aria-label={t(
                on
                  ? 'quizMediaResponse.grading.rubricTags.remove'
                  : 'quizMediaResponse.grading.rubricTags.add',
                { name: c.name }
              )}
              onClick={() => onToggle(c.id)}
              {...tourFieldAttr('quiz-grading.strand-chip', 'quiz', c.id)}
              className={`${ROW_BASE} ${
                on
                  ? 'bg-brand-blue-lighter text-brand-blue-dark'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span
                aria-hidden
                className={`mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                  on
                    ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
                    : 'border-slate-300 bg-white'
                }`}
              >
                {on && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
              <span className="min-w-0 leading-snug">{c.name}</span>
            </button>
          );
        })}
        {/* A strand that left the rubric keeps its snapshot so the tag can still be removed. */}
        {orphans.map((tg) => (
          <button
            key={tg.criterionId}
            type="button"
            aria-pressed
            disabled={disabled}
            aria-label={t('quizMediaResponse.grading.rubricTags.remove', {
              name: tg.name,
            })}
            onClick={() => onToggle(tg.criterionId)}
            {...tourFieldAttr(
              'quiz-grading.strand-chip-orphan',
              'quiz',
              tg.criterionId
            )}
            className={`${ROW_BASE} text-slate-500`}
          >
            <span
              aria-hidden
              className="mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded border border-slate-400 bg-slate-400 text-white"
            >
              <Check className="h-3 w-3" strokeWidth={3} />
            </span>
            <span className="min-w-0 leading-snug line-through">{tg.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

interface PillsProps {
  tags: RubricStrandTag[] | undefined;
  /** Supplied on the teacher side so a renamed strand shows its live name. */
  rubric?: Rubric;
  className?: string;
  tone?: 'light' | 'dark';
}

/** Read-only rendering of the same tags, for lists and the student review. */
export const RubricStrandPills: React.FC<PillsProps> = ({
  tags,
  rubric,
  className = '',
  tone = 'light',
}) => {
  const { t } = useTranslation();
  if (!tags || tags.length === 0) return null;
  const pillCls =
    tone === 'dark'
      ? 'border-brand-blue-lighter/50 bg-brand-blue-light/30 text-brand-blue-lighter'
      : 'border-brand-blue-primary/20 bg-brand-blue-lighter text-brand-blue-primary';
  // Deliberately not a list role: these render inside a button in the
  // grader's highlights rail, where list semantics are dropped anyway. A
  // visually-hidden prefix carries the meaning instead.
  return (
    <span className={`flex flex-wrap gap-1 ${className}`}>
      <span className="sr-only">
        {t('quizMediaResponse.grading.rubricTags.evidenceFor')}:{' '}
      </span>
      {tags.map((tag) => (
        <span
          key={tag.criterionId}
          className={`rounded-full border px-1.5 py-0.5 text-[10px] font-bold leading-tight ${pillCls}`}
        >
          {strandLabel(tag, rubric)}
        </span>
      ))}
    </span>
  );
};

export default RubricStrandChips;

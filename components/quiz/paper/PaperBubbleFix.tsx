import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { tourFieldAttr } from '@/config/tourAnchors';
import {
  answerOfBubbles,
  bubblesOfAnswer,
  type PaperBubbleEdit,
} from '@/utils/paperBubbleEdit';

/** The import's letter buttons for one scanned answer: the teacher fixes a misread bubble in the grader. */
export const PaperBubbleFix: React.FC<{
  edit: PaperBubbleEdit;
  answer: string;
  fieldKey: string;
  onSave: (answer: string) => Promise<unknown>;
}> = ({ edit, answer, fieldKey, onSave }) => {
  const { t } = useTranslation();
  const tb = (key: string, params?: Record<string, unknown>) =>
    t(`quizMediaResponse.grading.bubbles.${key}`, params);
  const [pending, setPending] = useState<number[][] | null>(null);
  const [failed, setFailed] = useState(false);
  const bubbles = pending ?? bubblesOfAnswer(edit, answer);

  const save = (next: number[][]) => {
    const text = answerOfBubbles(edit, next);
    if (text === answer) return;
    setPending(next);
    setFailed(false);
    onSave(text)
      .catch(() => setFailed(true))
      .finally(() => setPending(null));
  };
  const pick = (row: number, c: number) =>
    save(
      bubbles.map((marks, i) => {
        if (i !== row) return marks;
        if (!edit.rows[i].multi) return [c];
        return marks.includes(c)
          ? marks.filter((m) => m !== c)
          : [...marks, c].sort((a, b) => a - b);
      })
    );
  const clear = (row: number) =>
    save(bubbles.map((marks, i) => (i === row ? [] : marks)));
  const single = !edit.group && edit.rows.length === 1;
  const picked = single ? bubbles[0]?.[0] : undefined;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3">
      {edit.rows.map((row, r) => (
        <div key={r} className="flex flex-wrap items-center gap-2">
          <span className="min-w-8 text-sm font-semibold text-slate-700">
            {row.label}.
          </span>
          <span className="flex flex-wrap gap-1">
            {row.letters.map((letter, c) => {
              const on = (bubbles[r] ?? []).includes(c);
              return (
                <button
                  key={letter}
                  type="button"
                  {...tourFieldAttr(
                    'quiz-grading.paper-bubble',
                    'quiz',
                    `${fieldKey}-${r}-${letter}`
                  )}
                  aria-label={tb('letter', { label: row.label, letter })}
                  aria-pressed={on}
                  disabled={pending !== null}
                  onClick={() => pick(r, c)}
                  className={`h-7 w-7 rounded-full border text-xs font-bold disabled:cursor-wait ${
                    on
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 text-slate-700 hover:bg-brand-blue-lighter/40'
                  }`}
                >
                  {letter}
                </button>
              );
            })}
          </span>
          <Button
            type="button"
            {...tourFieldAttr(
              'quiz-grading.paper-bubble-blank',
              'quiz',
              `${fieldKey}-${r}`
            )}
            aria-label={tb('blankLabel', { label: row.label })}
            aria-pressed={(bubbles[r] ?? []).length === 0}
            disabled={pending !== null}
            onClick={() => clear(r)}
            variant="quiet"
            textCase="sentence"
            size="sm"
            shape="pill"
            className="h-7"
          >
            {tb('blank')}
          </Button>
          {pending !== null && r === 0 && (
            <Loader2
              aria-label={tb('saving')}
              className="h-4 w-4 animate-spin text-slate-400"
            />
          )}
        </div>
      ))}
      {single && (
        <p className="text-sm text-slate-700">
          {picked === undefined ? (
            <span className="italic text-slate-500">{tb('none')}</span>
          ) : (
            edit.options[picked]
          )}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-xs text-brand-red-primary">
          {tb('failed')}
        </p>
      )}
    </div>
  );
};

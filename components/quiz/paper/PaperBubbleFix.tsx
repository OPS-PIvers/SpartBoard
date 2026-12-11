import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Loader2, X } from 'lucide-react';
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
  const key = bubblesOfAnswer(edit, edit.question.correctAnswer);
  const isKey = (r: number, c: number) => (key[r] ?? []).includes(c);
  const rowRight = (r: number) => {
    const got = [...(bubbles[r] ?? [])].sort().join();
    return got !== '' && got === [...(key[r] ?? [])].sort().join();
  };
  const letterStyle = (on: boolean, right: boolean) =>
    on && right
      ? 'border-emerald-600 bg-emerald-600 text-white'
      : on
        ? 'border-brand-red-primary bg-brand-red-primary text-white'
        : right
          ? 'border-emerald-600 bg-white text-emerald-700 ring-1 ring-emerald-600'
          : 'border-slate-300 bg-white text-slate-700 hover:border-brand-blue-primary hover:text-brand-blue-primary';
  const chip =
    'h-9 shrink-0 rounded-md border text-sm font-bold shadow-sm transition-colors disabled:cursor-wait [-webkit-tap-highlight-color:transparent]';

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3">
      {edit.rows.map((row, r) => (
        <div key={r} className="flex flex-nowrap items-center gap-2">
          <span className="min-w-8 text-sm font-semibold text-slate-700">
            {row.label}.
          </span>
          <span className="inline-flex shrink-0 flex-nowrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {row.letters.map((letter, c) => {
              const on = (bubbles[r] ?? []).includes(c);
              const right = isKey(r, c);
              return (
                <button
                  key={letter}
                  type="button"
                  {...tourFieldAttr(
                    'quiz-grading.paper-bubble',
                    'quiz',
                    `${fieldKey}-${r}-${letter}`
                  )}
                  aria-label={tb(right ? 'letterKey' : 'letter', {
                    label: row.label,
                    letter,
                  })}
                  aria-pressed={on}
                  disabled={pending !== null}
                  onClick={() => pick(r, c)}
                  className={`${chip} w-9 ${letterStyle(on, right)}`}
                >
                  {letter}
                </button>
              );
            })}
            <button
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
              className={`${chip} px-3 ${letterStyle((bubbles[r] ?? []).length === 0, false)}`}
            >
              {tb('blank')}
            </button>
          </span>
          {rowRight(r) ? (
            <Check
              role="img"
              aria-label={tb('right')}
              className="h-5 w-5 shrink-0 text-emerald-600"
            />
          ) : (
            <X
              role="img"
              aria-label={tb('wrong')}
              className="h-5 w-5 shrink-0 text-brand-red-primary"
            />
          )}
          {pending !== null && r === 0 && (
            <Loader2
              aria-label={tb('saving')}
              className="h-4 w-4 animate-spin text-slate-400"
            />
          )}
        </div>
      ))}
      {failed && (
        <p role="alert" className="text-xs text-brand-red-primary">
          {tb('failed')}
        </p>
      )}
    </div>
  );
};

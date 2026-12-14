import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/common/Button';
import { BubbleLetterButton } from './BubbleLetterButton';
import { SectionLabel } from '@/components/common/SectionLabel';
import { tourFieldAttr } from '@/config/tourAnchors';
import {
  answerOfBubbles,
  bubblesOfAnswer,
  type PaperBubbleEdit,
} from '@/utils/paperBubbleEdit';
import { Spinner } from '@/components/common/Spinner';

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
  const [pending, setPending] = useState<{
    marks: number[][];
    from: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // Keep the teacher's pick until the saved answer arrives from the listener.
  if (pending && pending.from !== answer && !saving) setPending(null);
  const bubbles = pending?.marks ?? bubblesOfAnswer(edit, answer);

  const save = (next: number[][]) => {
    const text = answerOfBubbles(edit, next);
    if (text === answer) return;
    setPending({ marks: next, from: answer });
    setSaving(true);
    setFailed(false);
    onSave(text)
      .catch(() => {
        setFailed(true);
        setPending(null);
      })
      .finally(() => setSaving(false));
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

  return (
    <section aria-label={tb('heading')} className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <SectionLabel as="h4" size="micro" tracking="wider" space="none">
          {tb('heading')}
        </SectionLabel>
        <p className="text-xs text-slate-500">{tb('hint')}</p>
      </div>
      <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3">
        {edit.rows.map((row, r) => {
          const blank = (bubbles[r] ?? []).length === 0;
          const keyBlank = (key[r] ?? []).length === 0;
          return (
            <div key={r} className="flex items-start gap-2">
              <span className="min-w-8 text-sm font-semibold leading-7 text-slate-700">
                {row.label}.
              </span>
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                {row.letters.map((letter, c) => {
                  const on = (bubbles[r] ?? []).includes(c);
                  const right = isKey(r, c);
                  return (
                    <BubbleLetterButton
                      key={letter}
                      letter={letter}
                      on={on}
                      verdict={
                        on
                          ? right
                            ? 'right'
                            : 'wrong'
                          : right
                            ? 'key'
                            : undefined
                      }
                      {...tourFieldAttr(
                        'quiz-grading.paper-bubble',
                        'quiz',
                        `${fieldKey}-${r}-${letter}`
                      )}
                      aria-label={tb(
                        on
                          ? right
                            ? 'pickedRight'
                            : 'pickedWrong'
                          : right
                            ? 'letterKey'
                            : 'letter',
                        { label: row.label, letter }
                      )}
                      aria-pressed={on}
                      disabled={saving}
                      onClick={() => pick(r, c)}
                    />
                  );
                })}
                <Button
                  type="button"
                  {...tourFieldAttr(
                    'quiz-grading.paper-bubble-blank',
                    'quiz',
                    `${fieldKey}-${r}`
                  )}
                  aria-label={tb('blankLabel', { label: row.label })}
                  aria-pressed={blank}
                  disabled={saving}
                  onClick={() => clear(r)}
                  variant={blank ? 'dark' : 'quiet'}
                  textCase="sentence"
                  size="sm"
                  shape="pill"
                  className={`h-7 ${blank ? `ring-2 ring-offset-1 ${keyBlank ? 'ring-emerald-600' : 'ring-brand-red-primary'}` : ''}`}
                >
                  {tb('blank')}
                </Button>
              </span>
              {saving && r === 0 && (
                <Spinner
                  size="sm"
                  tone="muted"
                  label={tb('saving')}
                  className="mt-1.5 shrink-0"
                />
              )}
            </div>
          );
        })}
        {failed && (
          <p role="alert" className="text-xs text-brand-red-primary">
            {tb('failed')}
          </p>
        )}
      </div>
    </section>
  );
};

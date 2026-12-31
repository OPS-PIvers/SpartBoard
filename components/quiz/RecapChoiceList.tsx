import React from 'react';
import { Check, X as XIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { QuizPublicQuestion } from '@/types';
import type { AnswerPicture } from '@/utils/quizAnswerImages';
import { recapChoiceMarks } from '@/utils/quizRecapChoiceMarks';
import { parseMultiAnswer } from '@/utils/quizMultiAnswer';
import { normalizeAnswer } from '@/hooks/useQuizSession';
import { AnswerPictureText } from './AnswerPictureText';

export const RecapChoiceList: React.FC<{
  question: QuizPublicQuestion;
  canonicalChoices: readonly string[];
  hiddenChoices?: readonly string[];
  studentAnswer: string;
  verdict: boolean | undefined;
  correctAnswer: string | undefined;
  rightPicks?: readonly string[];
  pictures: ReadonlyMap<string, AnswerPicture>;
}> = ({
  question,
  canonicalChoices,
  hiddenChoices,
  studentAnswer,
  verdict,
  correctAnswer,
  rightPicks,
  pictures,
}) => {
  const { t } = useTranslation();
  const hidden = new Set(hiddenChoices ?? []);
  const rows = canonicalChoices
    .map((canonical, i) => ({
      canonical,
      text: question.choices?.[i] ?? canonical,
    }))
    .filter((row) => !hidden.has(row.canonical));
  const shownKeys = new Set(rows.map((row) => normalizeAnswer(row.canonical)));
  for (const pick of question.type === 'MA'
    ? parseMultiAnswer(studentAnswer)
    : studentAnswer
      ? [studentAnswer]
      : []) {
    if (!shownKeys.has(normalizeAnswer(pick))) {
      shownKeys.add(normalizeAnswer(pick));
      rows.push({ canonical: pick, text: pick });
    }
  }
  const marks = recapChoiceMarks(
    question.type,
    rows.map((row) => row.canonical),
    studentAnswer,
    verdict,
    correctAnswer,
    rightPicks
  );
  const rightText = 'text-emerald-700';
  const wrongText = 'text-red-700';
  const plainText = 'text-slate-700';
  const mutedText = 'text-slate-500';
  const lines = 'border-slate-200 divide-slate-200';

  return (
    <>
      {!studentAnswer && (
        <p className={`text-xs ${mutedText}`}>
          {t('quizStudent.results.noResponse')}
        </p>
      )}
      <ul className={`divide-y overflow-hidden rounded-lg border ${lines}`}>
        {rows.map(({ text: choice }, i) => {
          const mark = marks[i] ?? 'none';
          const isPick =
            mark === 'right' || mark === 'wrong' || mark === 'picked';
          const tone =
            mark === 'right' || mark === 'key'
              ? rightText
              : mark === 'wrong'
                ? wrongText
                : mark === 'picked'
                  ? plainText
                  : mutedText;
          const rowBg =
            mark === 'right'
              ? 'bg-emerald-50'
              : mark === 'wrong'
                ? 'bg-red-50'
                : mark === 'picked'
                  ? 'bg-slate-100'
                  : '';
          const tag = isPick
            ? t('quizStudent.results.yourAnswerTag')
            : mark === 'key'
              ? t('quizStudent.results.correctAnswerTag')
              : null;
          return (
            <li
              key={`${i}-${choice}`}
              data-mark={mark}
              className={`flex items-center gap-2.5 px-3 py-2 text-sm ${rowBg}`}
            >
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center">
                {mark === 'right' || mark === 'key' ? (
                  <Check className={`h-4 w-4 ${rightText}`} aria-hidden />
                ) : mark === 'wrong' ? (
                  <XIcon className={`h-4 w-4 ${wrongText}`} aria-hidden />
                ) : (
                  <span
                    className={`h-3.5 w-3.5 border-2 ${question.type === 'MA' ? 'rounded-sm' : 'rounded-full'} ${
                      mark === 'picked'
                        ? 'border-slate-700 bg-slate-700'
                        : 'border-slate-300'
                    }`}
                    aria-hidden
                  />
                )}
              </span>
              <span
                className={`min-w-0 flex-1 wrap-break-word ${tone} ${
                  isPick ? 'font-semibold' : ''
                }`}
              >
                <AnswerPictureText text={choice} pictures={pictures} />
              </span>
              {tag && (
                <span className={`shrink-0 text-xs font-semibold ${tone}`}>
                  {tag}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
};

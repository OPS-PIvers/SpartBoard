import { tourAttr } from '@/config/tourAnchors';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, XCircle, ArrowRight, BookOpen } from 'lucide-react';
import { GuidedLearningPublicStep } from '@/types';
import { playableQuestion } from '../../utils/playableQuestion';
import {
  chromeSurface,
  chromeBody,
  focusRing,
  primaryBtn,
} from '@/components/common/lightChrome';
import { Select } from '@/components/common/Select';

export interface QuestionAnswerKey {
  correctAnswer?: string;
  matchingPairs?: { left: string; right: string }[];
  sortingItems?: string[];
}

interface Props {
  step: GuidedLearningPublicStep;
  onAnswer: (answer: string | string[], isCorrect: boolean | null) => void;
  onContinue: () => void;
  correctAnswer?: string;
  correctMatchingPairs?: { left: string; right: string }[];
  correctSortingItems?: string[];
  studentMode?: boolean;
  revealKey?: QuestionAnswerKey;
  priorAnswer?: string | string[];
  allowChange?: boolean;
}

function matchingFrom(answer: string | string[] | undefined) {
  const out: Record<string, string> = {};
  if (!Array.isArray(answer)) return out;
  for (const a of answer) {
    const i = a.indexOf(':');
    if (i > 0) out[a.slice(0, i)] = a.slice(i + 1);
  }
  return out;
}

function answerText(answer: string | string[]): string {
  if (typeof answer === 'string') return answer;
  return answer
    .map((a) => {
      const i = a.indexOf(':');
      return i < 0 ? a : `${a.slice(0, i)} → ${a.slice(i + 1)}`;
    })
    .join(', ');
}

export const QuestionInteraction: React.FC<Props> = ({
  step,
  onAnswer,
  onContinue,
  correctAnswer,
  correctMatchingPairs,
  correctSortingItems,
  studentMode = false,
  revealKey,
  priorAnswer,
  allowChange = false,
}) => {
  const { t } = useTranslation();
  const q = step.question;
  const [revealedStepId, setRevealedStepId] = useState<string | null>(null);
  const revealed = revealedStepId === step.id;
  const [shown] = useState(() =>
    q
      ? playableQuestion(q, correctSortingItems ?? revealKey?.sortingItems)
      : undefined
  );
  const priorSorting =
    Array.isArray(priorAnswer) &&
    q?.type === 'sorting' &&
    priorAnswer.length === (shown?.sortingItems ?? []).length
      ? priorAnswer
      : null;
  const [selectedMC, setSelectedMC] = useState<string | null>(
    typeof priorAnswer === 'string' && priorAnswer ? priorAnswer : null
  );
  const [matchingAnswers, setMatchingAnswers] = useState<
    Record<string, string>
  >(() => matchingFrom(priorAnswer));
  const [sortingOrder, setSortingOrder] = useState<string[]>(
    priorSorting ?? shown?.sortingItems ?? []
  );
  const [submitted, setSubmitted] = useState(priorAnswer !== undefined);
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
  const [recorded, setRecorded] = useState(priorAnswer);

  if (!q) return null;

  const grade = (): { answer: string | string[]; correct: boolean | null } => {
    if (q.type === 'multiple-choice') {
      return {
        answer: selectedMC ?? '',
        correct:
          !studentMode && correctAnswer ? selectedMC === correctAnswer : null,
      };
    }
    if (q.type === 'matching') {
      return {
        answer: Object.entries(matchingAnswers).map(([l, r]) => `${l}:${r}`),
        correct:
          !studentMode && correctMatchingPairs
            ? correctMatchingPairs.every(
                (pair) => matchingAnswers[pair.left] === pair.right
              )
            : null,
      };
    }
    if (q.type === 'sorting') {
      return {
        answer: sortingOrder,
        correct:
          !studentMode && correctSortingItems
            ? sortingOrder.every((item, i) => item === correctSortingItems[i])
            : null,
      };
    }
    return { answer: '', correct: null };
  };

  const handleSubmit = () => {
    const { answer, correct } = grade();
    setIsCorrect(correct);
    setRecorded(undefined);
    setSubmitted(true);
    onAnswer(answer, correct);
  };
  const longest = (texts: string[]) =>
    Math.max(0, ...texts.map((text) => text.length));
  const matchTermEm =
    1.5 +
    0.55 *
      longest((shown?.matchingLeft ?? []).flatMap((term) => term.split(/\s+/)));
  const matchSelectEm = 3 + 0.5 * longest(shown?.matchingRight ?? []);
  const showRecorded = studentMode || recorded !== undefined;

  const canSubmit = (() => {
    if (q.type === 'multiple-choice') return selectedMC !== null;
    if (q.type === 'matching')
      return (shown?.matchingLeft ?? []).every((l) => matchingAnswers[l]);
    if (q.type === 'sorting') {
      const expected = q.sortingItems ?? [];
      return expected.length > 0 && sortingOrder.length === expected.length;
    }
    return true;
  })();

  return (
    <div
      className="w-full h-full flex items-center justify-center overflow-y-auto custom-scrollbar"
      style={{
        padding:
          'var(--gl-text-body, calc(min(12px, 3cqmin) * var(--widget-text-scale, 1)))',
      }}
    >
      <div
        className={`${chromeSurface} rounded-2xl w-full max-h-full overflow-y-auto`}
        style={{
          maxWidth:
            q.type === 'matching'
              ? 'min(calc(var(--gl-question-max-w, 420px) * 1.75), 90cqw)'
              : 'var(--gl-question-max-w, min(420px, 90cqw))',
          padding: 'min(14px, 3.5cqmin)',
        }}
      >
        <p
          className="text-slate-900 font-bold mb-4 leading-snug"
          style={{
            fontSize:
              'var(--gl-text-title, calc(min(15px, 4cqmin) * var(--widget-text-scale, 1)))',
          }}
        >
          {q.text}
        </p>

        {!submitted ? (
          <>
            {/* Multiple Choice */}
            {q.type === 'multiple-choice' && (
              <div className="space-y-2">
                {(q.choices ?? []).map((choice) => (
                  <button
                    {...tourAttr('gl-player.answer-choice')}
                    key={choice}
                    onClick={() => setSelectedMC(choice)}
                    aria-pressed={selectedMC === choice}
                    className={`w-full text-left rounded-xl border transition-all active:scale-[0.98] ${
                      selectedMC === choice
                        ? 'border-brand-blue-primary bg-brand-blue-lighter text-slate-900'
                        : 'border-slate-300 bg-white text-slate-900 hover:border-slate-400 hover:bg-slate-50'
                    }`}
                    style={{
                      padding: 'min(10px, 2.5cqmin) min(14px, 3.5cqmin)',
                      fontSize:
                        'var(--gl-text-body, calc(min(13px, 3.5cqmin) * var(--widget-text-scale, 1)))',
                    }}
                  >
                    {choice}
                  </button>
                ))}
              </div>
            )}

            {/* Matching */}
            {q.type === 'matching' && (
              <div className="space-y-2">
                <p
                  className={`${chromeBody} font-medium mb-2`}
                  style={{
                    fontSize:
                      'var(--gl-text-small, calc(min(11px, 2.8cqmin) * var(--widget-text-scale, 1)))',
                  }}
                >
                  {t('glPlayer.question.matchPrompt')}
                </p>
                {(shown?.matchingLeft ?? []).map((left) => (
                  <div
                    key={left}
                    className="flex flex-wrap items-center"
                    style={{
                      gap: 'min(8px, 2cqmin)',
                      fontSize:
                        'var(--gl-text-body, calc(min(12px, 3cqmin) * var(--widget-text-scale, 1)))',
                    }}
                  >
                    <span
                      className="text-slate-900 font-bold min-w-0 bg-slate-50 border border-slate-200 rounded-lg wrap-break-word"
                      style={{
                        flex: `1 1 ${matchTermEm}em`,
                        padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
                        fontSize:
                          'var(--gl-text-body, calc(min(12px, 3cqmin) * var(--widget-text-scale, 1)))',
                      }}
                    >
                      {left}
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-slate-600 font-bold"
                      style={{
                        fontSize:
                          'var(--gl-text-body, calc(min(12px, 3cqmin) * var(--widget-text-scale, 1)))',
                      }}
                    >
                      →
                    </span>
                    <div
                      className="min-w-0"
                      style={{ flex: `3 1 ${matchSelectEm}em` }}
                    >
                      <Select
                        aria-label={left}
                        anchor={tourAttr('gl-player.match-select')}
                        size="scaled"
                        scaledFontSize={
                          'var(--gl-text-body, calc(min(12px, 3cqmin) * var(--widget-text-scale, 1)))'
                        }
                        className="w-full"
                        style={{
                          padding:
                            'min(6px, 1.5cqmin) 2em min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
                        }}
                        value={matchingAnswers[left] ?? ''}
                        onChange={(value) =>
                          setMatchingAnswers((prev) => ({
                            ...prev,
                            [left]: value,
                          }))
                        }
                        options={[
                          {
                            value: '',
                            label: t('glPlayer.question.selectPlaceholder'),
                          },
                          ...(shown?.matchingRight ?? []).map((r) => ({
                            value: r,
                            label: r,
                          })),
                        ]}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Sorting */}
            {q.type === 'sorting' && (
              <div className="space-y-1.5">
                <p
                  className={`${chromeBody} font-medium mb-2`}
                  style={{
                    fontSize:
                      'var(--gl-text-small, calc(min(11px, 2.8cqmin) * var(--widget-text-scale, 1)))',
                  }}
                >
                  {t('glPlayer.question.sortPrompt')}
                </p>
                {sortingOrder.map((item, idx) => (
                  <div
                    key={item}
                    className="flex items-center bg-slate-50 border border-slate-200 rounded-lg"
                    style={{
                      gap: 'min(8px, 2cqmin)',
                      padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
                    }}
                  >
                    <span
                      className="text-slate-600 font-mono font-bold text-center"
                      style={{
                        width: 'min(20px, 5cqmin)',
                        fontSize:
                          'var(--gl-text-small, calc(min(11px, 2.8cqmin) * var(--widget-text-scale, 1)))',
                      }}
                    >
                      {idx + 1}
                    </span>
                    <span
                      className="flex-1 min-w-0 text-slate-900 font-bold wrap-break-word"
                      style={{
                        fontSize:
                          'var(--gl-text-body, calc(min(12px, 3cqmin) * var(--widget-text-scale, 1)))',
                      }}
                    >
                      {item}
                    </span>
                    <div
                      className="flex flex-col"
                      style={{ gap: 'min(2px, 0.5cqmin)' }}
                    >
                      <button
                        {...tourAttr('gl-player.sort-up')}
                        disabled={idx === 0}
                        onClick={() => {
                          const arr = [...sortingOrder];
                          [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
                          setSortingOrder(arr);
                        }}
                        className={`text-slate-500 hover:text-slate-900 disabled:opacity-30 leading-none transition-colors ${focusRing}`}
                        style={{
                          fontSize:
                            'var(--gl-text-small, calc(min(10px, 2.5cqmin) * var(--widget-text-scale, 1)))',
                        }}
                        aria-label={t('quizStudent.ordering.moveUp', {
                          position: item,
                        })}
                      >
                        ▲
                      </button>
                      <button
                        {...tourAttr('gl-player.sort-down')}
                        disabled={idx === sortingOrder.length - 1}
                        onClick={() => {
                          const arr = [...sortingOrder];
                          [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
                          setSortingOrder(arr);
                        }}
                        className={`text-slate-500 hover:text-slate-900 disabled:opacity-30 leading-none transition-colors ${focusRing}`}
                        style={{
                          fontSize:
                            'var(--gl-text-small, calc(min(10px, 2.5cqmin) * var(--widget-text-scale, 1)))',
                        }}
                        aria-label={t('quizStudent.ordering.moveDown', {
                          position: item,
                        })}
                      >
                        ▼
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <button
              {...tourAttr('gl-player.question-submit')}
              onClick={handleSubmit}
              disabled={!canSubmit}
              className={`${primaryBtn} w-full disabled:bg-slate-200 disabled:text-slate-500 transition-all active:scale-95`}
              style={{
                marginTop: 'min(16px, 4cqmin)',
                padding:
                  'var(--gl-text-small, calc(min(10px, 2.5cqmin) * var(--widget-text-scale, 1)))',
                fontSize:
                  'var(--gl-text-body, calc(min(14px, 3.5cqmin) * var(--widget-text-scale, 1)))',
              }}
            >
              {t('glPlayer.question.submit')}
            </button>
          </>
        ) : (
          <div className="text-center">
            {showRecorded ? (
              <>
                <BookOpen
                  className="text-brand-blue-primary mx-auto mb-2"
                  style={{
                    width: 'min(40px, 10cqmin)',
                    height: 'min(40px, 10cqmin)',
                  }}
                />
                <p
                  className="font-bold mb-1 text-brand-blue-primary"
                  style={{
                    fontSize:
                      'var(--gl-text-title, calc(min(16px, 4cqmin) * var(--widget-text-scale, 1)))',
                  }}
                >
                  {t('glPlayer.question.recorded')}
                </p>
                {recorded !== undefined && answerText(recorded) && (
                  <p
                    className="text-slate-700"
                    style={{
                      fontSize:
                        'var(--gl-text-body, calc(min(12px, 3cqmin) * var(--widget-text-scale, 1)))',
                    }}
                  >
                    {t('glPlayer.question.yourAnswer', {
                      answer: answerText(recorded),
                    })}
                  </p>
                )}
                {allowChange && (
                  <button
                    {...tourAttr('gl-player.change-answer')}
                    type="button"
                    onClick={() => {
                      setRecorded(undefined);
                      setSubmitted(false);
                    }}
                    className={`rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-50 transition-colors ${focusRing}`}
                    style={{
                      marginTop: 'min(8px, 2cqmin)',
                      padding: 'min(6px, 1.5cqmin) min(12px, 3cqmin)',
                      fontSize:
                        'var(--gl-text-small, calc(min(12px, 3cqmin) * var(--widget-text-scale, 1)))',
                    }}
                  >
                    {t('glPlayer.question.change')}
                  </button>
                )}
              </>
            ) : isCorrect ? (
              <>
                <CheckCircle2
                  className="text-green-600 mx-auto mb-2"
                  style={{
                    width: 'min(40px, 10cqmin)',
                    height: 'min(40px, 10cqmin)',
                  }}
                />
                <p
                  className="font-bold mb-1 text-green-800"
                  style={{
                    fontSize:
                      'var(--gl-text-title, calc(min(16px, 4cqmin) * var(--widget-text-scale, 1)))',
                  }}
                >
                  {t('glPlayer.question.correct')}
                </p>
              </>
            ) : (
              <>
                <XCircle
                  className="text-red-600 mx-auto mb-2"
                  style={{
                    width: 'min(40px, 10cqmin)',
                    height: 'min(40px, 10cqmin)',
                  }}
                />
                <p
                  className="font-bold mb-1 text-red-800"
                  style={{
                    fontSize:
                      'var(--gl-text-title, calc(min(16px, 4cqmin) * var(--widget-text-scale, 1)))',
                  }}
                >
                  {t('glPlayer.question.notQuite')}
                </p>
                {correctAnswer && (
                  <p
                    className="text-slate-700 font-medium mb-3 rounded-lg border border-red-300 bg-red-50 px-2 py-1"
                    style={{
                      fontSize:
                        'var(--gl-text-body, calc(min(12px, 3cqmin) * var(--widget-text-scale, 1)))',
                    }}
                  >
                    {t('glPlayer.question.correctAnswer')}{' '}
                    <span className="text-slate-900">{correctAnswer}</span>
                  </p>
                )}
              </>
            )}
            <button
              {...tourAttr('gl-player.question-continue')}
              onClick={onContinue}
              className={`${primaryBtn} flex items-center mx-auto transition-all active:scale-95`}
              style={{
                marginTop:
                  'var(--gl-text-body, calc(min(12px, 3cqmin) * var(--widget-text-scale, 1)))',
                padding: 'min(8px, 2cqmin) min(16px, 4cqmin)',
                gap: 'min(6px, 1.5cqmin)',
                fontSize:
                  'var(--gl-text-body, calc(min(14px, 3.5cqmin) * var(--widget-text-scale, 1)))',
              }}
            >
              {t('glPlayer.question.continue')}
              <ArrowRight
                aria-hidden="true"
                style={{
                  width: 'min(16px, 4cqmin)',
                  height: 'min(16px, 4cqmin)',
                }}
              />
            </button>
          </div>
        )}
        {revealKey && (
          <div
            className="border-t border-slate-200 text-left"
            style={{
              marginTop: 'min(14px, 3.5cqmin)',
              paddingTop: 'min(10px, 2.5cqmin)',
            }}
          >
            <button
              {...tourAttr('gl-player.reveal-answer')}
              type="button"
              aria-expanded={revealed}
              onClick={() => setRevealedStepId(revealed ? null : step.id)}
              className={`rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-50 transition-colors ${focusRing}`}
              style={{
                padding: 'min(6px, 1.5cqmin) min(12px, 3cqmin)',
                fontSize:
                  'var(--gl-text-small, calc(min(12px, 3cqmin) * var(--widget-text-scale, 1)))',
              }}
            >
              {revealed ? t('glPlayer.reveal.hide') : t('glPlayer.reveal.show')}
            </button>
            {revealed && (
              <div
                role="region"
                aria-label={t('glPlayer.reveal.title')}
                data-testid="gl-answer-key"
                className="rounded-xl bg-green-50 border border-green-300 text-green-800"
                style={{
                  marginTop: 'min(8px, 2cqmin)',
                  padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
                  fontSize:
                    'var(--gl-text-body, calc(min(13px, 3.5cqmin) * var(--widget-text-scale, 1)))',
                }}
              >
                <p
                  className="font-bold text-green-800"
                  style={{ marginBottom: 'min(4px, 1cqmin)' }}
                >
                  {t('glPlayer.reveal.title')}
                </p>
                {q.type === 'multiple-choice' && (
                  <p>{revealKey.correctAnswer}</p>
                )}
                {q.type === 'matching' && (
                  <ul>
                    {(revealKey.matchingPairs ?? []).map((p) => (
                      <li key={p.left}>
                        {p.left} → {p.right}
                      </li>
                    ))}
                  </ul>
                )}
                {q.type === 'sorting' && (
                  <ol className="list-decimal list-inside">
                    {(revealKey.sortingItems ?? []).map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

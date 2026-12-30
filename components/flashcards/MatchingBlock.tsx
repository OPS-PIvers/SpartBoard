import React, { useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { FlashcardSide } from '@/types';
import { IconButton } from '@/components/common/IconButton';
import { CardPicture } from './CardPicture';
import { cx, getFlashcardSides } from './playerUtils';
import { optionOwners, type TestQuestion } from './testQuestions';

type MatchSelection =
  | { kind: 'prompt'; questionId: string }
  | { kind: 'option'; index: number }
  | null;

interface MatchingBlockProps {
  questions: TestQuestion[];
  showFirst: FlashcardSide;
  dark: boolean;
  responseFor: (question: TestQuestion) => string;
  onAnswer: (question: TestQuestion, response: string) => void;
  autoFocus?: boolean;
}

const textSize = (px: number, cq: number): string =>
  `calc(min(${px}px, ${cq}cqmin) * var(--widget-text-scale, 1))`;

export const MatchingBlock: React.FC<MatchingBlockProps> = ({
  questions,
  showFirst,
  dark,
  responseFor,
  onAnswer,
  autoFocus = false,
}) => {
  const { t } = useTranslation();
  const [selection, setSelection] = useState<MatchSelection>(null);
  const promptRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const options = questions[0]?.options ?? [];
  const owners = optionOwners(options, questions, responseFor);

  const focusNextUnmatched = (after: string, pairedIds: Set<string>): void => {
    const from = questions.findIndex((question) => question.id === after);
    const ordered = [...questions.slice(from + 1), ...questions.slice(0, from)];
    const next = ordered.find(
      (question) => !pairedIds.has(question.id) && !responseFor(question)
    );
    if (!next) return;
    promptRefs.current[questions.indexOf(next)]?.focus();
  };

  const pair = (question: TestQuestion, index: number): void => {
    const text = options[index];
    if (text === undefined) return;
    const owner = owners[index];
    if (owner && owner !== question.id) {
      const previous = questions.find((candidate) => candidate.id === owner);
      if (previous) onAnswer(previous, '');
    }
    onAnswer(question, text);
    setSelection(null);
    focusNextUnmatched(question.id, new Set([question.id]));
  };

  const pickPrompt = (question: TestQuestion): void => {
    if (selection?.kind === 'option') {
      pair(question, selection.index);
      return;
    }
    if (selection?.kind === 'prompt' && selection.questionId === question.id) {
      setSelection(null);
      return;
    }
    setSelection({ kind: 'prompt', questionId: question.id });
    const free = owners.findIndex((owner) => owner === null);
    optionRefs.current[free === -1 ? 0 : free]?.focus();
  };

  const pickOption = (index: number): void => {
    if (selection?.kind === 'prompt') {
      const question = questions.find(
        (candidate) => candidate.id === selection.questionId
      );
      if (question) pair(question, index);
      return;
    }
    if (selection?.kind === 'option' && selection.index === index) {
      setSelection(null);
      return;
    }
    setSelection({ kind: 'option', index });
    const open = questions.findIndex((question) => !responseFor(question));
    promptRefs.current[open === -1 ? 0 : open]?.focus();
  };

  const tileClass = (active: boolean, done: boolean): string =>
    cx(
      'w-full min-w-0 rounded-xl border-2 text-left font-bold transition focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-rose-200 [-webkit-tap-highlight-color:transparent]',
      active
        ? 'border-rose-500 bg-rose-600 text-white'
        : done
          ? dark
            ? 'border-cyan-300/40 bg-cyan-950/40 text-white'
            : 'border-rose-200 bg-rose-50 text-rose-950'
          : dark
            ? 'border-white/15 bg-white/10 text-white hover:bg-white/20'
            : 'border-slate-200 bg-slate-50 text-slate-900 hover:border-rose-300 hover:bg-rose-50'
    );

  const openPrompt = questions.findIndex((question) => !responseFor(question));
  const firstOpenPrompt = openPrompt === -1 ? 0 : openPrompt;
  const promptSide: FlashcardSide = showFirst;
  const answerSide: FlashcardSide =
    showFirst === 'term' ? 'definition' : 'term';

  return (
    <div
      className="grid grid-cols-2"
      style={{ gap: 'min(12px, 2.6cqmin)' }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && selection) {
          event.stopPropagation();
          setSelection(null);
        }
      }}
    >
      <div
        role="group"
        aria-label={t(`flashcards.settings.${promptSide}`)}
        className="grid content-start"
        style={{ gap: 'min(8px, 1.8cqmin)' }}
      >
        {questions.map((question, index) => {
          const sides = getFlashcardSides(question.card, showFirst);
          const response = responseFor(question);
          const active =
            selection?.kind === 'prompt' &&
            selection.questionId === question.id;
          return (
            <div
              key={question.id}
              id={`flashcard-test-${question.id}`}
              className="relative"
            >
              {/* no-tour-anchor: student page; live tours run in the teacher app */}
              <button
                ref={(node) => {
                  promptRefs.current[index] = node;
                }}
                type="button"
                autoFocus={autoFocus && index === firstOpenPrompt}
                aria-pressed={active}
                aria-label={
                  response
                    ? t('flashcards.test.matchedWith', {
                        prompt: sides.prompt,
                        answer: response,
                      })
                    : undefined
                }
                onClick={() => pickPrompt(question)}
                className={tileClass(active, Boolean(response))}
                style={{
                  minHeight: 44,
                  padding: 'min(10px, 2.3cqmin) min(12px, 2.7cqmin)',
                  paddingRight: response ? 'min(40px, 9cqmin)' : undefined,
                  fontSize: textSize(13, 3.4),
                }}
              >
                <CardPicture url={sides.promptImage} />
                <span className="block min-w-0 wrap-anywhere">
                  {sides.prompt}
                </span>
                {response && (
                  <span
                    className={cx(
                      'block min-w-0 font-semibold wrap-anywhere',
                      active
                        ? 'text-white/90'
                        : dark
                          ? 'text-cyan-100'
                          : 'text-rose-800'
                    )}
                    style={{
                      marginTop: 'min(5px, 1.1cqmin)',
                      fontSize: textSize(12, 3.1),
                    }}
                  >
                    {response}
                  </span>
                )}
              </button>
              {response && (
                <IconButton
                  icon={
                    <X
                      aria-hidden="true"
                      style={{
                        width: 'min(16px, 3.8cqmin)',
                        height: 'min(16px, 3.8cqmin)',
                      }}
                    />
                  }
                  label={t('flashcards.test.matchRemove')}
                  variant={dark ? 'on-dark' : 'muted'}
                  size="sm"
                  className="absolute"
                  style={{
                    top: 'min(8px, 1.8cqmin)',
                    right: 'min(6px, 1.4cqmin)',
                  }}
                  onClick={() => {
                    onAnswer(question, '');
                    setSelection(null);
                    promptRefs.current[index]?.focus();
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
      <div
        role="group"
        aria-label={t(`flashcards.settings.${answerSide}`)}
        className="grid content-start"
        style={{ gap: 'min(8px, 1.8cqmin)' }}
      >
        {options.map((option, index) => {
          const active =
            selection?.kind === 'option' && selection.index === index;
          const owner = questions.find(
            (question) => question.id === owners[index]
          );
          const used = owner !== undefined;
          const ownerPrompt = owner
            ? getFlashcardSides(owner.card, showFirst).prompt
            : null;
          return (
            // no-tour-anchor: student page; live tours run in the teacher app
            <button
              key={index}
              ref={(node) => {
                optionRefs.current[index] = node;
              }}
              type="button"
              aria-pressed={active}
              aria-label={
                ownerPrompt
                  ? t('flashcards.test.answerUsedBy', {
                      answer: option,
                      prompt: ownerPrompt,
                    })
                  : undefined
              }
              onClick={() => pickOption(index)}
              className={cx(
                tileClass(active, used),
                'flex items-start justify-between'
              )}
              style={{
                minHeight: 44,
                gap: 'min(6px, 1.3cqmin)',
                padding: 'min(10px, 2.3cqmin) min(12px, 2.7cqmin)',
                fontSize: textSize(13, 3.4),
              }}
            >
              <span className="min-w-0 wrap-anywhere">{option}</span>

              {used && (
                <Check
                  aria-hidden="true"
                  className="shrink-0"
                  style={{
                    width: 'min(16px, 3.8cqmin)',
                    height: 'min(16px, 3.8cqmin)',
                  }}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

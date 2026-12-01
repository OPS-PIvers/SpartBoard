import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Flag,
  Loader2,
  RotateCcw,
  Send,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { uppercaseFlashcardCharacter } from '@/config/flashcardCharBars';
import { cx } from './playerUtils';

/** The missed-card pile a round summary can offer; absent hides it. */
export interface RoundSummaryMissed {
  count: number;
  /** This round studied only missed cards. */
  only: boolean;
  onStudy: () => void;
  onStudyAll: () => void;
}

interface RoundSummaryProps {
  round: number;
  correct: number;
  wrong: number;
  dark: boolean;
  onNextRound: () => void;
  onRestart?: () => void;
  missed?: RoundSummaryMissed;
  nextLabel?: string;
}

export const RoundSummary: React.FC<RoundSummaryProps> = ({
  round,
  correct,
  wrong,
  dark,
  onNextRound,
  onRestart,
  missed,
  nextLabel,
}) => {
  const { t } = useTranslation();
  const missedOnly = missed?.only === true;
  const studyMissed = missed?.count
    ? {
        label: t('flashcards.missed.study', { count: missed.count }),
        onClick: missed.onStudy,
      }
    : null;
  const studyAll = missed
    ? { label: t('flashcards.missed.studyAll'), onClick: missed.onStudyAll }
    : null;
  // A missed-only round leads with the pile; a normal round keeps Next round first.
  const primary = (missedOnly ? (studyMissed ?? studyAll) : null) ?? {
    label: nextLabel ?? t('flashcards.summary.next'),
    onClick: onNextRound,
  };
  const secondary = missedOnly ? (studyMissed ? studyAll : null) : studyMissed;
  const secondaryClass = cx(
    'inline-flex items-center rounded-full font-black transition focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-rose-300',
    dark
      ? 'bg-white/10 text-white hover:bg-white/20'
      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
  );
  return (
    <div className="flex h-full w-full items-center justify-center bg-transparent">
      <section
        className={cx(
          'w-full max-w-xl rounded-[min(28px,6cqmin)] border text-center shadow-2xl backdrop-blur-xl',
          dark
            ? 'border-white/15 bg-slate-950/55 text-white'
            : 'border-slate-200 bg-white/90 text-slate-900'
        )}
        style={{ padding: 'min(34px, 7cqmin)' }}
      >
        <p
          className={cx(
            'font-black uppercase tracking-[0.2em]',
            dark ? 'text-cyan-200' : 'text-rose-600'
          )}
          style={{
            fontSize: 'calc(min(12px, 3.2cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {t('flashcards.summary.complete', { round })}
        </p>
        <h2
          className="font-black"
          style={{
            marginTop: 'min(10px, 2cqmin)',
            fontSize: 'calc(min(36px, 9cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {t('flashcards.summary.heading')}
        </h2>
        <div
          className="grid grid-cols-2"
          style={{ gap: 'min(12px, 3cqmin)', marginTop: 'min(24px, 5cqmin)' }}
        >
          <div
            className={cx(
              'rounded-[min(20px,4cqmin)]',
              dark ? 'bg-emerald-400/15' : 'bg-emerald-50'
            )}
            style={{ padding: 'min(18px, 4cqmin)' }}
          >
            <div
              className="font-black text-emerald-500"
              style={{
                fontSize:
                  'calc(min(32px, 8cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {correct}
            </div>
            <div
              className={cx(
                'font-bold',
                dark ? 'text-emerald-100' : 'text-emerald-800'
              )}
              style={{
                fontSize:
                  'calc(min(12px, 3.2cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {t('flashcards.summary.correct')}
            </div>
          </div>
          <div
            className={cx(
              'rounded-[min(20px,4cqmin)]',
              dark ? 'bg-amber-300/15' : 'bg-amber-50'
            )}
            style={{ padding: 'min(18px, 4cqmin)' }}
          >
            <div
              className="font-black text-amber-500"
              style={{
                fontSize:
                  'calc(min(32px, 8cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {wrong}
            </div>
            <div
              className={cx(
                'font-bold',
                dark ? 'text-amber-100' : 'text-amber-800'
              )}
              style={{
                fontSize:
                  'calc(min(12px, 3.2cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {t('flashcards.summary.learning')}
            </div>
          </div>
        </div>
        <div
          className="flex flex-wrap justify-center"
          style={{ gap: 'min(10px, 2.5cqmin)', marginTop: 'min(24px, 5cqmin)' }}
        >
          {/* no-tour-anchor: end-of-round screen; a tour would not wait out a full round */}
          <button
            type="button"
            onClick={primary.onClick}
            className="inline-flex items-center rounded-full bg-rose-600 font-black text-white shadow-lg shadow-rose-600/25 transition hover:bg-rose-700 focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-rose-300"
            style={{
              gap: 'min(8px, 2cqmin)',
              padding: 'min(12px, 3cqmin) min(20px, 5cqmin)',
              fontSize:
                'calc(min(13px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {primary.label}
            <ArrowRight
              aria-hidden="true"
              style={{
                width: 'min(18px, 4cqmin)',
                height: 'min(18px, 4cqmin)',
              }}
            />
          </button>
          {secondary && (
            // no-tour-anchor: end-of-round screen; a tour would not wait out a full round
            <button
              type="button"
              onClick={secondary.onClick}
              className={secondaryClass}
              style={{
                padding: 'min(12px, 3cqmin) min(20px, 5cqmin)',
                fontSize:
                  'calc(min(13px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {secondary.label}
            </button>
          )}
          {onRestart && !missedOnly && (
            // no-tour-anchor: end-of-round screen; a tour would not wait out a full round
            <button
              type="button"
              onClick={onRestart}
              className={secondaryClass}
              style={{
                gap: 'min(8px, 2cqmin)',
                padding: 'min(12px, 3cqmin) min(20px, 5cqmin)',
                fontSize:
                  'calc(min(13px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              <RotateCcw
                aria-hidden="true"
                style={{
                  width: 'min(17px, 4cqmin)',
                  height: 'min(17px, 4cqmin)',
                }}
              />
              {t('flashcards.summary.restart')}
            </button>
          )}
        </div>
      </section>
    </div>
  );
};

interface CheckSubmitPanelProps {
  mode: 'flashcards' | 'write' | 'speak';
  dark: boolean;
  submitting: boolean;
  error?: string | null;
  flaggedCount: number;
  onSubmit: () => void;
}

export const CheckSubmitPanel: React.FC<CheckSubmitPanelProps> = ({
  mode,
  dark,
  submitting,
  error,
  flaggedCount,
  onSubmit,
}) => {
  const { t } = useTranslation();
  return (
    <div className="flex h-full w-full items-center justify-center bg-transparent">
      <section
        className={cx(
          'w-full max-w-xl rounded-[min(28px,6cqmin)] border text-center shadow-2xl',
          dark
            ? 'border-white/15 bg-slate-950/55 text-white'
            : 'border-slate-200 bg-white text-slate-900'
        )}
        style={{ padding: 'min(34px, 7cqmin)' }}
      >
        <h2
          className="font-black"
          style={{
            fontSize: 'calc(min(30px, 8cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {t('flashcards.check.readyTitle')}
        </h2>
        <p
          className={dark ? 'text-white/75' : 'text-slate-600'}
          style={{
            marginTop: 'min(10px, 2.4cqmin)',
            fontSize: 'calc(min(14px, 3.6cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {t(
            mode === 'flashcards'
              ? 'flashcards.check.readyFlashcards'
              : mode === 'speak'
                ? 'flashcards.check.readySpeak'
                : 'flashcards.check.readyWrite'
          )}
        </p>
        {flaggedCount > 0 && (
          <p
            className={cx(
              'inline-flex items-center font-bold',
              dark ? 'text-amber-100' : 'text-amber-800'
            )}
            style={{
              gap: 'min(6px, 1.4cqmin)',
              marginTop: 'min(10px, 2.4cqmin)',
              fontSize:
                'calc(min(12px, 3.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <Flag
              aria-hidden="true"
              style={{
                width: 'min(14px, 3.4cqmin)',
                height: 'min(14px, 3.4cqmin)',
              }}
            />
            {t('flashcards.check.flagged', { count: flaggedCount })}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className={cx(
              'font-bold',
              dark ? 'text-rose-100' : 'text-rose-800'
            )}
            style={{
              marginTop: 'min(12px, 3cqmin)',
              fontSize:
                'calc(min(12px, 3.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {error}
          </p>
        )}
        {/* no-tour-anchor: student page; live tours run in the teacher app */}
        <button
          type="button"
          onClick={onSubmit}
          disabled={submitting}
          className="mx-auto inline-flex items-center rounded-full bg-rose-600 font-black text-white shadow-lg shadow-rose-600/25 transition hover:bg-rose-700 focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-60"
          style={{
            gap: 'min(8px, 2cqmin)',
            marginTop: 'min(22px, 5cqmin)',
            padding: 'min(12px, 3cqmin) min(22px, 5cqmin)',
            fontSize: 'calc(min(14px, 3.6cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {submitting ? (
            <Loader2
              aria-hidden="true"
              className="animate-spin"
              style={{
                width: 'min(18px, 4cqmin)',
                height: 'min(18px, 4cqmin)',
              }}
            />
          ) : (
            <Send
              aria-hidden="true"
              style={{
                width: 'min(18px, 4cqmin)',
                height: 'min(18px, 4cqmin)',
              }}
            />
          )}
          {t(
            submitting
              ? 'flashcards.check.submitting'
              : 'flashcards.check.submit'
          )}
        </button>
      </section>
    </div>
  );
};

interface CharacterBarProps {
  characters: readonly string[];
  inputRef: React.RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (value: string) => void;
  dark: boolean;
}

export const CharacterBar: React.FC<CharacterBarProps> = ({
  characters,
  inputRef,
  value,
  onChange,
  dark,
}) => {
  const { t } = useTranslation();
  const [uppercase, setUppercase] = useState(false);
  if (characters.length === 0) return null;

  const insertCharacter = (character: string, shiftKey: boolean): void => {
    const input = inputRef.current;
    const nextCharacter =
      uppercase !== shiftKey
        ? uppercaseFlashcardCharacter(character)
        : character;
    const start = input?.selectionStart ?? value.length;
    const end = input?.selectionEnd ?? start;
    const nextValue = `${value.slice(0, start)}${nextCharacter}${value.slice(end)}`;
    onChange(nextValue);
    window.requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(
        start + nextCharacter.length,
        start + nextCharacter.length
      );
    });
  };

  return (
    <div
      className="flex flex-wrap items-center justify-center"
      style={{ gap: 'min(5px, 1.2cqmin)' }}
    >
      {/* no-tour-anchor: student page; live tours run in the teacher app */}
      <button
        type="button"
        aria-label={t(
          uppercase
            ? 'flashcards.characters.lowercase'
            : 'flashcards.characters.uppercase'
        )}
        aria-pressed={uppercase}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setUppercase((current) => !current)}
        className={cx(
          'rounded-lg border font-black transition',
          uppercase
            ? 'border-rose-500 bg-rose-500 text-white'
            : dark
              ? 'border-white/15 bg-white/10 text-white hover:bg-white/20'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
        )}
        style={{ padding: 'min(6px, 1.5cqmin)' }}
      >
        <ArrowUp
          aria-hidden="true"
          style={{
            width: 'min(15px, 3.5cqmin)',
            height: 'min(15px, 3.5cqmin)',
          }}
        />
      </button>
      {characters.map((character) => (
        // no-tour-anchor: student page; live tours run in the teacher app
        <button
          key={character}
          type="button"
          aria-label={t('flashcards.characters.insert', {
            character: uppercase
              ? uppercaseFlashcardCharacter(character)
              : character,
          })}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => insertCharacter(character, event.shiftKey)}
          className={cx(
            'rounded-lg border font-black transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-400',
            dark
              ? 'border-white/15 bg-white/10 text-white hover:bg-white/20'
              : 'border-slate-200 bg-white text-rose-950 hover:border-rose-300 hover:bg-rose-50'
          )}
          style={{
            minWidth: 'min(30px, 7cqmin)',
            padding: 'min(6px, 1.5cqmin)',
            fontSize: 'calc(min(14px, 3.6cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {uppercase ? uppercaseFlashcardCharacter(character) : character}
        </button>
      ))}
    </div>
  );
};

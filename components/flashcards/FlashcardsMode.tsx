import { isPageCovered } from '@/utils/pageCovers';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Star,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import type { FlashcardCard, FlashcardSide } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { RoundSummary, type RoundSummaryMissed } from './PlayerPrimitives';
import { answerDisplayLines } from '@/utils/flashcardAnswerRows';
import { CardPicture } from './CardPicture';
import { cx, getFlashcardSides } from './playerUtils';
import { useFitCardText } from './useFitCardText';
import { SectionLabel } from '@/components/common/SectionLabel';

interface FlashcardsModeProps {
  missed?: RoundSummaryMissed;
  cards: FlashcardCard[];
  round: number;
  showFirst: FlashcardSide;
  starred: string[];
  showMarks: boolean;
  dark: boolean;
  textZoom?: number;
  onRecord: (cardId: string, correct: boolean) => void;
  onStar: (cardId: string) => void;
  onNextRound: () => void;
  onRestart?: () => void;
}

const CardLines: React.FC<{ text: string }> = ({ text }) => {
  const lines = answerDisplayLines(text);
  if (lines.length === 1) return <>{text}</>;
  const [first, ...others] = lines;
  return (
    <>
      <span className="block">{first}</span>
      <span
        className="block font-bold opacity-60"
        style={{ fontSize: '0.42em', marginTop: '0.5em' }}
      >
        {others.map((line, index) => (
          <span key={index} className="block">
            {line}
          </span>
        ))}
      </span>
    </>
  );
};

export const FlashcardsMode: React.FC<FlashcardsModeProps> = ({
  cards,
  round,
  showFirst,
  starred,
  showMarks,
  dark,
  textZoom = 1,
  onRecord,
  onStar,
  onNextRound,
  onRestart,
  missed,
}) => {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [slideDirection, setSlideDirection] = useState<-1 | 1>(1);
  const [flipped, setFlipped] = useState(false);
  const [summary, setSummary] = useState(false);
  const [correct, setCorrect] = useState(0);
  const [wrong, setWrong] = useState(0);
  const card = cards[index];
  const cardSides = card ? getFlashcardSides(card, showFirst) : null;
  const { faceRef: promptFaceRef, textRef: promptTextRef } = useFitCardText(
    dark && !summary,
    `${card?.id}:${index}:${cardSides?.prompt}:${cardSides?.promptImage}`,
    textZoom
  );
  const { faceRef: answerFaceRef, textRef: answerTextRef } = useFitCardText(
    dark && !summary,
    `${card?.id}:${index}:${cardSides?.answer}:${cardSides?.answerImage}`,
    textZoom
  );

  const move = useCallback(
    (direction: -1 | 1): void => {
      if (cards.length === 0) return;
      if (
        showMarks &&
        (index + direction < 0 || index + direction > cards.length - 1)
      )
        return;
      setSlideDirection(direction);
      setIndex(
        (current) => (current + direction + cards.length) % cards.length
      );
      setFlipped(false);
    },
    [cards.length, index, showMarks]
  );

  const record = useCallback(
    (isCorrect: boolean): void => {
      if (!card) return;
      onRecord(card.id, isCorrect);
      if (isCorrect) setCorrect((count) => count + 1);
      else setWrong((count) => count + 1);
      if (index >= cards.length - 1) setSummary(true);
      else {
        setSlideDirection(1);
        setIndex((current) => current + 1);
        setFlipped(false);
      }
    },
    [card, cards.length, index, onRecord]
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (isPageCovered() || summary) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.closest('input, textarea, select, [contenteditable="true"]') ||
          (target.closest('button') && !rootRef.current?.contains(target)))
      ) {
        return;
      }
      if (
        event.repeat &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown')
      )
        return;
      if (event.key === ' ') {
        event.preventDefault();
        setFlipped((current) => !current);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        move(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        move(1);
      } else if (showMarks && event.key === 'ArrowUp') {
        event.preventDefault();
        record(true);
      } else if (showMarks && event.key === 'ArrowDown') {
        event.preventDefault();
        record(false);
      } else if (showMarks && event.key.toLocaleLowerCase() === 's' && card) {
        event.preventDefault();
        onStar(card.id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [card, move, onStar, record, showMarks, summary]);

  if (summary) {
    return (
      <RoundSummary
        round={round}
        correct={correct}
        wrong={wrong}
        dark={dark}
        onNextRound={onNextRound}
        onRestart={onRestart}
        missed={missed}
      />
    );
  }

  if (!card || !cardSides) return null;
  const sides = cardSides;
  const canFlip = sides.answer !== '';
  const shown = flipped && canFlip;
  const isStarred = starred.includes(card.id);
  const iconSize = {
    width: 'min(20px, 4.5cqmin)',
    height: 'min(20px, 4.5cqmin)',
  };

  const answerSide = showFirst === 'term' ? 'definition' : 'term';
  const labelSize = dark
    ? 'calc(clamp(11px, 2.6cqmin, 22px) * var(--widget-text-scale, 1))'
    : 'calc(min(11px, 2.8cqmin) * var(--widget-text-scale, 1))';
  const hintSize = dark
    ? 'calc(clamp(11px, 2.4cqmin, 20px) * var(--widget-text-scale, 1))'
    : 'calc(min(11px, 3cqmin) * var(--widget-text-scale, 1))';
  const edge = dark ? 'clamp(10px, 3cqmin, 26px)' : undefined;
  const facePadding = dark
    ? `calc(${labelSize} * 1.6 + ${edge} * 1.5) ${edge}`
    : 'min(38px, 8cqmin)';
  const labelPosition = dark
    ? { top: edge, left: edge }
    : { top: 'min(18px, 4cqmin)', left: 'min(22px, 5cqmin)' };

  return (
    <div
      ref={rootRef}
      className="flex h-full min-h-0 w-full flex-col items-center justify-center bg-transparent"
      style={{ gap: 'min(14px, 3cqmin)' }}
    >
      <div
        key={`${card.id}:${index}`}
        className={cx(
          'relative min-h-0 w-full flex-1 perspective-1000 animate-in fade-in duration-200',
          !dark && 'max-w-3xl',
          slideDirection === 1
            ? 'motion-safe:slide-in-from-right-8'
            : 'motion-safe:slide-in-from-left-8'
        )}
      >
        <span className="sr-only" aria-live="polite">
          {shown
            ? `${t(`flashcards.cards.${answerSide}`)}: ${sides.answer}`
            : ''}
        </span>
        <button
          type="button"
          {...tourAttr('flashcards.present-flip')}
          aria-pressed={canFlip ? shown : undefined}
          aria-label={
            canFlip
              ? `${t(`flashcards.cards.${shown ? answerSide : showFirst}`)}: ${shown ? sides.answer : sides.prompt}. ${t(shown ? 'flashcards.cards.flipToPrompt' : 'flashcards.cards.flipToAnswer')}`
              : `${t('flashcards.cards.term')}: ${sides.prompt}`
          }
          onClick={() => {
            if (canFlip) setFlipped((current) => !current);
          }}
          className={cx(
            'relative h-full w-full rounded-[min(30px,6cqmin)] text-left shadow-2xl transition-transform duration-500 transform-3d motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-rose-400',
            shown && 'motion-safe:transform-[rotateY(180deg)]'
          )}
        >
          <div
            aria-hidden="true"
            className={cx(
              'absolute inset-0 flex flex-col items-center overflow-y-auto rounded-[min(30px,6cqmin)] border text-center backface-hidden motion-reduce:transition-opacity motion-reduce:duration-200',
              shown && 'motion-reduce:opacity-0',
              dark
                ? 'border-white/15 bg-slate-950/65 text-white'
                : 'border-slate-200 bg-white text-slate-900'
            )}
            ref={promptFaceRef}
            style={{ padding: facePadding }}
          >
            <SectionLabel
              as="span"
              size="inherit"
              weight="black"
              tone={dark ? 'onDarkCyan' : 'rose'}
              block={false}
              className="absolute"
              style={{ ...labelPosition, fontSize: labelSize }}
            >
              {t(`flashcards.cards.${canFlip ? showFirst : 'term'}`)}
            </SectionLabel>
            <div className="my-auto flex w-full flex-col items-center">
              <CardPicture url={sides.promptImage} />
              <span
                ref={promptTextRef}
                className={cx(
                  'text-center font-black leading-tight text-balance',
                  dark ? 'block w-full' : 'max-w-[22ch]'
                )}
                style={
                  dark
                    ? undefined
                    : {
                        fontSize:
                          'calc(clamp(22px, 10cqmin, 58px) * var(--widget-text-scale, 1))',
                      }
                }
              >
                <CardLines text={sides.prompt} />
              </span>
            </div>
            {canFlip && (
              <span
                className={cx(
                  'absolute font-bold',
                  dark ? 'text-white/85' : 'text-slate-500'
                )}
                style={{
                  bottom: edge ?? 'min(18px, 4cqmin)',
                  fontSize: hintSize,
                }}
              >
                {t('flashcards.cards.flipHint')}
              </span>
            )}
          </div>
          <div
            aria-hidden="true"
            className={cx(
              'absolute inset-0 flex flex-col items-center overflow-y-auto rounded-[min(30px,6cqmin)] border text-center backface-hidden transform-[rotateY(180deg)] motion-reduce:transform-none motion-reduce:transition-opacity motion-reduce:duration-200',
              !shown && 'motion-reduce:opacity-0',
              dark
                ? 'border-cyan-200/20 bg-cyan-950/65 text-white'
                : 'border-sky-200 bg-sky-50 text-sky-950'
            )}
            ref={answerFaceRef}
            style={{ padding: facePadding }}
          >
            <span
              className={cx(
                'absolute font-black uppercase tracking-widest',
                dark ? 'text-cyan-200' : 'text-sky-700'
              )}
              style={{ ...labelPosition, fontSize: labelSize }}
            >
              {t(
                showFirst === 'term'
                  ? 'flashcards.cards.definition'
                  : 'flashcards.cards.term'
              )}
            </span>
            <div className="my-auto flex w-full flex-col items-center">
              <CardPicture url={sides.answerImage} />
              <span
                ref={answerTextRef}
                className={cx(
                  'text-center font-black leading-tight text-balance',
                  dark ? 'block w-full' : 'max-w-[26ch]'
                )}
                style={
                  dark
                    ? undefined
                    : {
                        fontSize:
                          'calc(clamp(20px, 8cqmin, 48px) * var(--widget-text-scale, 1))',
                      }
                }
              >
                <CardLines text={sides.answer} />
              </span>
            </div>
          </div>
        </button>
        {showMarks && (
          // no-tour-anchor: marks show only on student pages, never on the board
          <button
            type="button"
            onClick={() => onStar(card.id)}
            aria-label={t(
              isStarred
                ? 'flashcards.cards.favoriteRemove'
                : 'flashcards.cards.favoriteAdd'
            )}
            aria-pressed={isStarred}
            className={cx(
              'touch-target-expand absolute rounded-full transition focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-amber-300',
              isStarred
                ? 'bg-amber-400 text-amber-950'
                : dark
                  ? 'bg-white/10 text-white hover:bg-white/20'
                  : 'bg-slate-100 text-amber-900 hover:bg-amber-100'
            )}
            style={{
              right: 'min(18px, 4cqmin)',
              top: 'min(18px, 4cqmin)',
              padding: 'min(9px, 2cqmin)',
            }}
          >
            <Star
              aria-hidden="true"
              fill={isStarred ? 'currentColor' : 'none'}
              style={iconSize}
            />
          </button>
        )}
      </div>

      <div
        className="flex shrink-0 items-center justify-center"
        style={{ gap: 'min(10px, 2.2cqmin)' }}
      >
        <button
          type="button"
          {...tourAttr('flashcards.present-previous')}
          onClick={() => move(-1)}
          aria-label={t('flashcards.cards.previous')}
          disabled={showMarks && index <= 0}
          className={cx(
            'touch-target-expand rounded-full transition disabled:opacity-40 focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-rose-300',
            dark
              ? 'bg-white/10 text-white hover:bg-white/20'
              : 'bg-white text-slate-700 shadow-sm hover:bg-slate-50'
          )}
          style={{ padding: 'min(11px, 2.5cqmin)' }}
        >
          <ArrowLeft aria-hidden="true" style={iconSize} />
        </button>

        {showMarks && (
          // no-tour-anchor: marks show only on student pages, never on the board
          <button
            type="button"
            onClick={() => record(false)}
            aria-label={t('flashcards.cards.learning')}
            className={cx(
              'inline-flex items-center rounded-full font-black transition focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-amber-300',
              dark
                ? 'bg-amber-300/15 text-amber-100 hover:bg-amber-300/25'
                : 'bg-amber-100 text-amber-900 hover:bg-amber-200'
            )}
            style={{
              gap: 'min(5px, 1.2cqmin)',
              padding: 'min(10px, 2.3cqmin) min(14px, 3.5cqmin)',
              fontSize:
                'calc(min(12px, 3.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <ThumbsDown aria-hidden="true" style={iconSize} />
            <ArrowDown aria-hidden="true" className="sr-only" />
            {t('flashcards.cards.learning')}
          </button>
        )}

        <div
          className={cx(
            'min-w-[5.5em] text-center font-black tabular-nums',
            dark ? 'text-white' : 'text-slate-700'
          )}
          style={{
            fontSize: 'calc(min(13px, 3.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {index + 1}/{cards.length}
        </div>

        {showMarks && (
          // no-tour-anchor: marks show only on student pages, never on the board
          <button
            type="button"
            onClick={() => record(true)}
            aria-label={t('flashcards.cards.correct')}
            className={cx(
              'inline-flex items-center rounded-full font-black transition focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-emerald-300',
              dark
                ? 'bg-emerald-300/15 text-emerald-100 hover:bg-emerald-300/25'
                : 'bg-emerald-100 text-emerald-900 hover:bg-emerald-200'
            )}
            style={{
              gap: 'min(5px, 1.2cqmin)',
              padding: 'min(10px, 2.3cqmin) min(14px, 3.5cqmin)',
              fontSize:
                'calc(min(12px, 3.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <ThumbsUp aria-hidden="true" style={iconSize} />
            <ArrowUp aria-hidden="true" className="sr-only" />
            {t('flashcards.cards.correct')}
          </button>
        )}

        <button
          type="button"
          {...tourAttr('flashcards.present-next')}
          onClick={() => move(1)}
          aria-label={t('flashcards.cards.next')}
          disabled={showMarks && index >= cards.length - 1}
          className={cx(
            'touch-target-expand rounded-full transition disabled:opacity-40 focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-rose-300',
            dark
              ? 'bg-white/10 text-white hover:bg-white/20'
              : 'bg-white text-slate-700 shadow-sm hover:bg-slate-50'
          )}
          style={{ padding: 'min(11px, 2.5cqmin)' }}
        >
          <ArrowRight aria-hidden="true" style={iconSize} />
        </button>
      </div>
    </div>
  );
};

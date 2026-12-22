import React from 'react';
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  rectIntersection,
  useDroppable,
  useDraggable,
  type DragEndEvent,
} from '@dnd-kit/core';
import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { QuizPublicQuestion } from '@/types';
import { useResetOnChange } from '@/hooks/useResetOnChange';
import {
  ANSWER_TILE_WIDTH,
  AnswerImageZoomButton,
  AnswerLabel,
  ZoomableAnswerImage,
  AnswerImageReloadArea,
} from './AnswerImage';
import { seededBankOrder } from '@/utils/quizShuffle';
import { pictureOnlyName } from './pictureOnlyName';
import {
  QUIET_DND_ACCESSIBILITY,
  ignoreHeldEnter,
  useKeyboardChipFocus,
} from './bankInputA11y';
import { ReadAloudButton } from './readAloud/ReadAloudButton';
import {
  SIDE_BANK_PANEL,
  SIDE_BANK_WRAPPER,
  hasSideBank,
} from './structuredLayout';
import { READ_ALOUD_HIGHLIGHT_CLASS } from './readAloud/readAloudHighlight';
import type { ReadAloudItemControls } from './readAloud/useQuizReadAloud';
import { tourAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

interface MatchingResponseInputProps {
  question: QuizPublicQuestion;
  savedAnswer: string | null;
  onChange: (answer: string) => void;
  disabled?: boolean;
  light?: boolean;
  readAloud?: ReadAloudItemControls;
  sideBank?: boolean;
  shuffleSeed?: string;
}

const BANK_ID = '__bank__';

interface DraggableChipProps {
  id: string;
  label: string;
  image?: string;
  selected: boolean;
  disabled?: boolean;
  onTap: (byKeyboard: boolean) => void;
  ariaLabel?: string;
  light?: boolean;
  placed?: boolean;
  pictureOnly?: boolean;
}

const DraggableChip: React.FC<DraggableChipProps> = ({
  id,
  label,
  image,
  selected,
  disabled,
  onTap,
  ariaLabel,
  light,
  placed,
  pictureOnly = false,
}) => {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({ id, disabled });
  const tile = Boolean(image) && !placed;
  const style: React.CSSProperties = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : {};
  const chip = (
    <button
      type="button"
      ref={setNodeRef}
      data-chip={id}
      onClick={(e) => {
        e.preventDefault();
        if (!disabled) onTap(e.detail === 0);
      }}
      style={style}
      className={`min-h-[44px] rounded-xl text-sm font-bold border-2 select-none touch-none transition-colors ${tile ? `${ANSWER_TILE_WIDTH} flex flex-col p-2` : placed && image ? 'flex-1 p-2 text-left' : 'px-3 py-2'} ${
        isDragging
          ? 'opacity-40'
          : selected
            ? light
              ? 'bg-brand-blue-primary border-brand-blue-light text-white shadow-xs ring-2 ring-brand-blue-light/40'
              : 'bg-brand-blue-light border-brand-blue-lighter text-white shadow-lg ring-2 ring-brand-blue-lighter'
            : light
              ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50 hover:border-brand-blue-light/60'
              : 'bg-slate-700 border-slate-600 text-white hover:bg-slate-600 hover:border-brand-blue-lighter/60'
      } ${disabled ? 'cursor-default opacity-60' : 'cursor-grab active:cursor-grabbing'}`}
      {...listeners}
      {...attributes}
      aria-pressed={selected}
      aria-label={ariaLabel ?? label}
      title={label}
    >
      <AnswerLabel
        label={label}
        image={image}
        layout={tile ? 'tile' : 'compact'}
        pictureOnly={pictureOnly}
      />
    </button>
  );
  if (!image) return chip;
  if (placed)
    return (
      <span className="flex flex-1 items-center gap-1">
        {chip}
        <AnswerImageZoomButton
          src={image}
          label={label}
          className={isDragging ? 'invisible' : ''}
        />
      </span>
    );
  return (
    <span className="relative inline-flex">
      {chip}
      <AnswerImageZoomButton
        src={image}
        label={label}
        className={`absolute right-3 top-3 ${isDragging ? 'invisible' : ''}`}
      />
    </span>
  );
};

interface DropZoneProps {
  id: string;
  filledLabel: string | null;
  selectedChipId: string | null;
  onTap: (byKeyboard: boolean) => void;
  onChipTap: () => void;
  disabled?: boolean;
  termLabel?: string;
  light?: boolean;
}

const DropZone: React.FC<DropZoneProps> = ({
  id,
  filledLabel,
  selectedChipId,
  onTap,
  onChipTap,
  disabled,
  termLabel,
  light,
}) => {
  const { t } = useTranslation();
  const { isOver, setNodeRef } = useDroppable({ id, disabled });
  const ariaLabel = filledLabel
    ? t('quizStudent.matchedTo', {
        name: filledLabel,
        term: termLabel ?? '',
      }).trim()
    : t('quizStudent.dropZoneFor', {
        term: termLabel ?? t('quizStudent.thisTerm'),
      });
  return (
    <button
      {...tourAttr('student.quiz.matching-slot')}
      type="button"
      ref={setNodeRef}
      onClick={(e) => {
        e.preventDefault();
        if (disabled) return;
        if (filledLabel && !selectedChipId) {
          onChipTap();
        } else {
          onTap(e.detail === 0);
        }
      }}
      aria-label={ariaLabel}
      className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl text-sm font-bold border-2 border-dashed transition-colors text-left ${
        isOver
          ? light
            ? 'border-brand-blue-light bg-brand-blue-lighter text-brand-blue-primary'
            : 'border-brand-blue-lighter bg-brand-blue-light/40 text-white'
          : filledLabel
            ? light
              ? 'border-brand-blue-primary/40 bg-brand-blue-lighter text-slate-900 border-solid'
              : 'border-brand-blue-lighter/40 bg-brand-blue-light/20 text-white border-solid'
            : light
              ? 'border-slate-300 bg-slate-50 text-slate-500'
              : 'border-slate-600 bg-slate-800/40 text-slate-500'
      } ${disabled ? 'cursor-default' : 'cursor-pointer'}`}
    >
      {filledLabel ?? t('quizStudent.dropHere')}
    </button>
  );
};

export const MatchingResponseInput: React.FC<MatchingResponseInputProps> = ({
  question,
  savedAnswer,
  onChange,
  disabled,
  light,
  readAloud,
  sideBank = true,
  shuffleSeed = '',
}) => {
  const { t } = useTranslation();
  const side = sideBank && hasSideBank(question);
  const speaker = (kind: 'matchingLeft' | 'matchingRight', text: string) =>
    readAloud ? (
      <ReadAloudButton
        label={t('quizReadAloud.readItem', 'Read item aloud')}
        status={readAloud.status(kind, text)}
        onClick={() => readAloud.play(kind, text)}
        onStop={readAloud.stop}
      />
    ) : null;
  const rowHighlight = (
    kind: 'matchingLeft' | 'matchingRight',
    text: string
  ) => (readAloud?.highlighted(kind, text) ? READ_ALOUD_HIGHLIGHT_CLASS : '');
  const terms = React.useMemo<string[]>(
    () => question.matchingLeft ?? [],
    [question.matchingLeft]
  );
  const allOptions = React.useMemo<string[]>(
    () => question.matchingRight ?? [],
    [question.matchingRight]
  );
  const termImages =
    question.matchingLeftImages?.length === terms.length
      ? question.matchingLeftImages
      : undefined;
  const optionImages =
    question.matchingRightImages?.length === allOptions.length
      ? question.matchingRightImages
      : undefined;
  const termPicture = (index: number) =>
    pictureOnlyName(t, question, terms[index], termImages?.[index], index + 1);
  const optionPicture = (index: number) =>
    pictureOnlyName(
      t,
      question,
      allOptions[index],
      optionImages?.[index],
      index + 1
    );
  const optionName = (index: number) =>
    optionPicture(index) ?? allOptions[index];

  const [placements, bankOrder] = React.useMemo(() => {
    const initialPlacements: Record<string, number | null> = {};
    terms.forEach((t) => {
      initialPlacements[t] = null;
    });

    if (savedAnswer) {
      const used = new Set<number>();
      for (const pair of savedAnswer.split('|')) {
        const sep = pair.indexOf(':');
        if (sep < 0) continue;
        const term = pair.slice(0, sep);
        const def = pair.slice(sep + 1);
        if (!(term in initialPlacements)) continue;
        const idx = allOptions.findIndex(
          (opt, i) => opt === def && !used.has(i)
        );
        if (idx >= 0) {
          initialPlacements[term] = idx;
          used.add(idx);
        }
      }
    }

    const placedIndices = new Set(
      Object.values(initialPlacements).filter((v): v is number => v !== null)
    );
    const remaining = seededBankOrder(
      allOptions.length,
      `${shuffleSeed}:${question.id}`,
      false
    ).filter((i) => !placedIndices.has(i));
    return [initialPlacements, remaining];
  }, [question.id, shuffleSeed, terms, allOptions, savedAnswer]);

  const [zonePlacements, setZonePlacements] = React.useState(placements);
  const [bankItems, setBankItems] = React.useState<number[]>(bankOrder);
  const [selectedSource, setSelectedSource] = React.useState<
    | { kind: 'bank'; optionIndex: number }
    | { kind: 'zone'; term: string; optionIndex: number }
    | null
  >(null);

  const [undo, setUndo] = React.useState<{
    zones: Record<string, number | null>;
    bank: number[];
  } | null>(null);

  const [announcement, setAnnouncement] = React.useState('');

  useResetOnChange(question.id, () => {
    setZonePlacements(placements);
    setBankItems(bankOrder);
    setSelectedSource(null);
    setUndo(null);
    setAnnouncement('');
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );
  const [rootRef, focusChip] = useKeyboardChipFocus();

  const emit = React.useCallback(
    (zones: Record<string, number | null>) => {
      const answer = terms
        .map((t) => {
          const idx = zones[t];
          const def = idx !== null && idx !== undefined ? allOptions[idx] : '';
          return `${t}:${def}`;
        })
        .join('|');
      onChange(answer);
    },
    [terms, allOptions, onChange]
  );

  const termNameOf = (term: string) => termPicture(terms.indexOf(term)) ?? term;
  const placedMessage = (optionIndex: number, term: string) =>
    t('quizBlanks.placed', '{{word}} placed in {{blank}}.', {
      word: optionName(optionIndex),
      blank: termNameOf(term),
    });
  const returnedMessage = (optionIndex: number) =>
    t('quizBlanks.returned', '{{word}} returned to the word bank.', {
      word: optionName(optionIndex),
    });

  const placeInZone = (
    optionIndex: number,
    targetTerm: string,
    source: 'bank' | { fromTerm: string }
  ) => {
    const next = { ...zonePlacements };
    const displaced = next[targetTerm];
    next[targetTerm] = optionIndex;
    if (source !== 'bank') {
      next[source.fromTerm] = null;
    }
    let nextBank = bankItems;
    if (source === 'bank') {
      nextBank = nextBank.filter((i) => i !== optionIndex);
    }
    if (displaced !== null && displaced !== undefined) {
      nextBank = [...nextBank, displaced];
    }
    setZonePlacements(next);
    setBankItems(nextBank);
    setSelectedSource(null);
    setUndo(null);
    setAnnouncement(
      displaced !== null && displaced !== undefined
        ? `${placedMessage(optionIndex, targetTerm)} ${returnedMessage(displaced)}`
        : placedMessage(optionIndex, targetTerm)
    );
    emit(next);
  };

  const returnToBank = (term: string) => {
    const idx = zonePlacements[term];
    if (idx === null || idx === undefined) return;
    const next = { ...zonePlacements, [term]: null };
    const nextBank = [...bankItems, idx];
    setZonePlacements(next);
    setBankItems(nextBank);
    setSelectedSource(null);
    setUndo(null);
    setAnnouncement(returnedMessage(idx));
    emit(next);
  };

  const reset = () => {
    if (Object.values(zonePlacements).some((v) => v !== null))
      setUndo({ zones: zonePlacements, bank: bankItems });
    const blank: Record<string, number | null> = {};
    terms.forEach((t) => {
      blank[t] = null;
    });
    setZonePlacements(blank);
    setBankItems(
      seededBankOrder(allOptions.length, `${shuffleSeed}:${question.id}`, false)
    );
    setSelectedSource(null);
    setAnnouncement('');
    emit(blank);
  };

  const undoReset = () => {
    if (!undo) return;
    setZonePlacements(undo.zones);
    setBankItems(undo.bank);
    setSelectedSource(null);
    setAnnouncement('');
    emit(undo.zones);
    setUndo(null);
  };

  const handleDragEnd = (e: DragEndEvent) => {
    if (disabled) return;
    const { active, over } = e;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);

    if (activeId.startsWith('bank-')) {
      const optionIndex = Number(activeId.slice('bank-'.length));
      if (overId.startsWith('zone-')) {
        const term = overId.slice('zone-'.length);
        placeInZone(optionIndex, term, 'bank');
      }
      // Drop on bank (or anywhere else) is a no-op.
    } else if (activeId.startsWith('zone-')) {
      const fromTerm = activeId.slice('zone-'.length);
      const optionIndex = zonePlacements[fromTerm];
      if (optionIndex === null || optionIndex === undefined) return;
      if (overId === BANK_ID) {
        returnToBank(fromTerm);
      } else if (overId.startsWith('zone-')) {
        const targetTerm = overId.slice('zone-'.length);
        if (targetTerm === fromTerm) return;
        placeInZone(optionIndex, targetTerm, { fromTerm });
      }
    }
  };

  const handleBankChipTap = (optionIndex: number) => {
    if (disabled) return;
    if (
      selectedSource?.kind === 'bank' &&
      selectedSource.optionIndex === optionIndex
    ) {
      setSelectedSource(null);
      return;
    }
    setSelectedSource({ kind: 'bank', optionIndex });
  };

  const handleZoneTap = (term: string, byKeyboard: boolean) => {
    if (disabled || !selectedSource) return;
    if (byKeyboard) focusChip(`zone-${term}`);
    if (selectedSource.kind === 'bank') {
      placeInZone(selectedSource.optionIndex, term, 'bank');
    } else if (selectedSource.kind === 'zone') {
      if (selectedSource.term === term) return;
      placeInZone(selectedSource.optionIndex, term, {
        fromTerm: selectedSource.term,
      });
    }
  };

  const handleZoneChipTap = (term: string, byKeyboard: boolean) => {
    if (disabled) return;
    const optionIndex = zonePlacements[term];
    if (optionIndex === null || optionIndex === undefined) return;
    if (selectedSource?.kind === 'zone' && selectedSource.term === term) {
      if (byKeyboard) focusChip(`bank-${optionIndex}`);
      returnToBank(term);
      return;
    }
    setSelectedSource({ kind: 'zone', term, optionIndex });
  };

  return (
    <AnswerImageReloadArea light={light === true}>
      <DndContext
        accessibility={QUIET_DND_ACCESSIBILITY}
        sensors={sensors}
        collisionDetection={rectIntersection}
        onDragEnd={handleDragEnd}
      >
        <div
          ref={rootRef}
          onKeyDown={ignoreHeldEnter}
          className={`space-y-4 ${side ? SIDE_BANK_WRAPPER : ''}`}
        >
          {/* Term + zone rows */}
          <div className="space-y-2">
            {terms.map((term, termIndex) => {
              const placedIdx = zonePlacements[term];
              const placedLabel =
                placedIdx !== null && placedIdx !== undefined
                  ? allOptions[placedIdx]
                  : null;
              const termName = termPicture(termIndex);
              const placedSelected =
                selectedSource?.kind === 'zone' && selectedSource.term === term;
              return (
                <div key={term} className="flex items-center gap-3">
                  <span
                    className={`flex w-1/2 min-w-0 gap-2 rounded-xl text-sm font-bold wrap-break-word items-center ${light ? 'text-slate-700' : 'text-slate-200'} ${rowHighlight('matchingLeft', term)}`}
                    title={term}
                  >
                    <span
                      data-testid="matching-term"
                      className="flex min-w-0 flex-1 flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2"
                    >
                      {termImages?.[termIndex] && (
                        <ZoomableAnswerImage
                          src={termImages[termIndex]}
                          label={termName ?? term}
                          layout="compact"
                        />
                      )}
                      <span
                        className={
                          termName
                            ? 'sr-only'
                            : 'min-w-0 flex-1 wrap-break-word'
                        }
                      >
                        {termName ?? term}
                      </span>
                    </span>
                    {speaker('matchingLeft', term)}
                  </span>
                  {placedLabel ? (
                    <span
                      className={`flex flex-1 items-center gap-1 rounded-xl ${rowHighlight('matchingRight', placedLabel)}`}
                    >
                      <DraggableChip
                        id={`zone-${term}`}
                        label={optionName(placedIdx as number)}
                        pictureOnly={!!optionPicture(placedIdx as number)}
                        image={
                          placedIdx !== null && placedIdx !== undefined
                            ? optionImages?.[placedIdx]
                            : undefined
                        }
                        selected={placedSelected}
                        disabled={disabled}
                        onTap={(byKeyboard) =>
                          handleZoneChipTap(term, byKeyboard)
                        }
                        ariaLabel={t('quizStudent.matchedTo', {
                          name: optionName(placedIdx as number),
                          term: termName ?? term,
                        })}
                        light={light}
                        placed
                      />
                      {speaker('matchingRight', placedLabel)}
                    </span>
                  ) : (
                    <DropZone
                      id={`zone-${term}`}
                      filledLabel={null}
                      selectedChipId={null}
                      onTap={(byKeyboard) => handleZoneTap(term, byKeyboard)}
                      onChipTap={() => handleZoneChipTap(term, false)}
                      disabled={disabled}
                      termLabel={termName ?? term}
                      light={light}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Word bank */}
          <BankDropZone light={light} side={side}>
            <div className="flex items-center justify-between mb-2">
              <SectionLabel
                as="span"
                size="xs"
                tracking="wider"
                tone={light ? 'muted' : 'faint'}
                block={false}
              >
                {t('quizStudent.wordBank')}
              </SectionLabel>
              <button
                {...tourAttr('student.quiz.matching-reset')}
                type="button"
                onClick={undo ? undoReset : reset}
                disabled={disabled}
                className={`flex items-center gap-1 min-h-[44px] px-3 text-xs font-bold rounded-lg transition-colors disabled:opacity-30 ${light ? 'text-slate-600 hover:text-slate-700 hover:bg-slate-100' : 'text-slate-400 hover:text-white hover:bg-slate-700'}`}
                aria-label={
                  undo ? t('quizStudent.undoReset') : t('quizStudent.resetAll')
                }
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {undo ? t('quizSubmit.undo') : t('quizStudent.reset')}
              </button>
            </div>
            <div className="flex flex-wrap gap-2 min-h-[48px]">
              {bankItems.length === 0 && (
                <span className="text-xs text-slate-500 italic px-2 py-1">
                  {t('quizStudent.allOptionsPlaced')}
                </span>
              )}
              {bankItems.map((optionIndex) => {
                const selected =
                  selectedSource?.kind === 'bank' &&
                  selectedSource.optionIndex === optionIndex;
                return (
                  <span
                    key={optionIndex}
                    className={`inline-flex ${optionImages?.[optionIndex] ? 'items-stretch' : 'items-center self-center'} gap-1 rounded-xl ${rowHighlight('matchingRight', allOptions[optionIndex])}`}
                  >
                    <DraggableChip
                      id={`bank-${optionIndex}`}
                      label={optionName(optionIndex)}
                      pictureOnly={!!optionPicture(optionIndex)}
                      image={optionImages?.[optionIndex]}
                      selected={selected}
                      disabled={disabled}
                      onTap={() => handleBankChipTap(optionIndex)}
                      ariaLabel={t('quizStudent.inWordBank', {
                        name: optionName(optionIndex),
                      })}
                      light={light}
                    />
                    {speaker('matchingRight', allOptions[optionIndex])}
                  </span>
                );
              })}
            </div>
          </BankDropZone>
        </div>
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </DndContext>
    </AnswerImageReloadArea>
  );
};

const BankDropZone: React.FC<{
  children: React.ReactNode;
  light?: boolean;
  side?: boolean;
}> = ({ children, light, side }) => {
  const { isOver, setNodeRef } = useDroppable({ id: BANK_ID });
  return (
    <div
      ref={setNodeRef}
      className={`p-3 rounded-2xl border-2 border-dashed transition-colors ${side ? SIDE_BANK_PANEL : ''} ${
        isOver
          ? light
            ? 'border-brand-blue-light bg-brand-blue-lighter'
            : 'border-brand-blue-lighter bg-brand-blue-light/20'
          : light
            ? 'border-slate-300 bg-slate-50'
            : 'border-slate-700 bg-slate-900/40'
      }`}
    >
      {children}
    </div>
  );
};

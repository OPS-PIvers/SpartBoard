/**
 * Student-facing ordering question input. Numbered drop zones (1, 2, 3, …)
 * stack vertically; below them a word bank holds unplaced items in a
 * per-attempt unique shuffle. Students drag (or tap-to-place) items into
 * the slots, rearrange between zones, or send items back to the bank.
 *
 * Builds the legacy pipe-joined wire format on every change so the
 * teacher's `gradeAnswer()` continues to work.
 */

import React from 'react';
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  rectIntersection,
  useDroppable,
  useDraggable,
  type DragEndEvent,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { QuizPublicQuestion } from '@/types';
import { useResetOnChange } from '@/hooks/useResetOnChange';
import {
  ANSWER_TILE_WIDTH,
  AnswerImageZoomButton,
  AnswerLabel,
  AnswerImageReloadArea,
} from './AnswerImage';
import { seededBankOrder } from '@/utils/quizShuffle';
import { pictureOnlyName } from './pictureOnlyName';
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

interface OrderingResponseInputProps {
  question: QuizPublicQuestion;
  savedAnswer: string | null;
  onChange: (answer: string) => void;
  disabled?: boolean;
  light?: boolean;
  /** D8 speaker beside every item; absent when read-aloud is off. */
  readAloud?: ReadAloudItemControls;
  /** False keeps the word bank below the list, for narrow hosts like the review game. */
  sideBank?: boolean;
  /** Per student and attempt, so each student's word bank order differs. */
  shuffleSeed?: string;
}

const BANK_ID = '__bank__';

const DraggableChip: React.FC<{
  id: string;
  label: string;
  image?: string;
  selected: boolean;
  disabled?: boolean;
  onTap: () => void;
  ariaLabel?: string;
  light?: boolean;
  /** The item is only a picture; `label` is its spoken name. */
  pictureOnly?: boolean;
}> = ({
  id,
  label,
  image,
  selected,
  disabled,
  onTap,
  ariaLabel,
  light,
  pictureOnly = false,
}) => {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({ id, disabled });
  const style: React.CSSProperties = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : {};
  const chip = (
    <button
      type="button"
      ref={setNodeRef}
      onClick={(e) => {
        e.preventDefault();
        if (!disabled) onTap();
      }}
      style={style}
      className={`min-h-[44px] rounded-xl text-sm font-bold border-2 select-none touch-none transition-colors ${image ? `${ANSWER_TILE_WIDTH} flex flex-col p-2` : 'px-3 py-2'} ${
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
        layout="tile"
        pictureOnly={pictureOnly}
      />
    </button>
  );
  if (!image) return chip;
  return (
    <span className="relative inline-flex">
      {chip}
      {!isDragging && (
        <AnswerImageZoomButton
          src={image}
          label={label}
          className="absolute right-3 top-3"
        />
      )}
    </span>
  );
};

const Slot: React.FC<{
  id: string;
  index: number;
  filledLabel: string | null;
  filledImage?: string;
  /** The placed item is only a picture; `filledLabel` is its spoken name. */
  filledPictureOnly?: boolean;
  selectedHere: boolean;
  onTapEmpty: () => void;
  onChipTap: () => void;
  onMove: (dir: 'up' | 'down') => void;
  upDisabled: boolean;
  downDisabled: boolean;
  disabled?: boolean;
  light?: boolean;
  speaker?: React.ReactNode;
  highlighted?: boolean;
}> = ({
  id,
  index,
  filledLabel,
  filledImage,
  filledPictureOnly = false,
  selectedHere,
  onTapEmpty,
  onChipTap,
  onMove,
  upDisabled,
  downDisabled,
  disabled,
  light,
  speaker,
  highlighted,
}) => {
  const { t } = useTranslation();
  const { isOver, setNodeRef } = useDroppable({ id, disabled });
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    transform,
    isDragging,
  } = useDraggable({
    id: `slot-${index}`,
    disabled: (disabled ?? false) || filledLabel === null,
  });
  const dragStyle: React.CSSProperties = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : {};
  const slotPosition = t('quizStudent.ordering.position', { n: index + 1 });
  return (
    <div
      ref={setNodeRef}
      className={`flex items-center gap-2 rounded-xl ${highlighted ? READ_ALOUD_HIGHLIGHT_CLASS : ''}`}
    >
      <span
        className={`font-black text-sm w-6 shrink-0 text-center ${light ? 'text-brand-blue-primary' : 'text-brand-blue-lighter'}`}
      >
        {index + 1}.
      </span>
      {filledLabel ? (
        <button
          type="button"
          ref={setDragRef}
          onClick={(e) => {
            e.preventDefault();
            if (!disabled) onChipTap();
          }}
          style={dragStyle}
          title={filledLabel}
          className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl text-sm font-bold border-2 transition-colors text-left select-none touch-none ${
            isDragging
              ? 'opacity-40'
              : selectedHere
                ? light
                  ? 'bg-brand-blue-primary border-brand-blue-light text-white shadow-xs ring-2 ring-brand-blue-light/40'
                  : 'bg-brand-blue-light border-brand-blue-lighter text-white shadow-lg ring-2 ring-brand-blue-lighter'
                : light
                  ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50 hover:border-brand-blue-light/60'
                  : 'bg-slate-700 border-slate-600 text-white hover:bg-slate-600 hover:border-brand-blue-lighter/60'
          } ${disabled ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'}`}
          {...listeners}
          {...attributes}
          aria-label={`${filledLabel}, ${slotPosition}`}
          aria-pressed={selectedHere}
        >
          <AnswerLabel
            label={filledLabel}
            image={filledImage}
            layout="compact"
            pictureOnly={filledPictureOnly}
          />
        </button>
      ) : (
        <button
          {...tourAttr('student.quiz.ordering-empty-slot')}
          type="button"
          onClick={(e) => {
            e.preventDefault();
            if (!disabled) onTapEmpty();
          }}
          aria-label={t('quizStudent.ordering.emptySlot', {
            position: slotPosition,
          })}
          className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl text-sm font-bold border-2 border-dashed transition-colors text-left ${
            isOver
              ? light
                ? 'border-brand-blue-light bg-brand-blue-lighter text-brand-blue-primary'
                : 'border-brand-blue-lighter bg-brand-blue-light/40 text-white'
              : light
                ? 'border-slate-300 bg-slate-50 text-slate-500'
                : 'border-slate-600 bg-slate-800/40 text-slate-500'
          } ${disabled ? 'cursor-default' : 'cursor-pointer'}`}
        >
          {t('quizStudent.dropHere')}
        </button>
      )}
      {filledLabel && filledImage ? (
        <AnswerImageZoomButton
          src={filledImage}
          label={filledLabel}
          className={isDragging ? 'invisible' : ''}
        />
      ) : null}
      {filledLabel ? speaker : null}
      <div className="flex flex-col">
        <button
          {...tourAttr('student.quiz.ordering-move-up')}
          type="button"
          onClick={() => onMove('up')}
          disabled={(disabled ?? false) || upDisabled || !filledLabel}
          className={`min-w-[44px] min-h-[36px] p-1 disabled:opacity-20 transition-colors ${light ? 'text-slate-500 hover:text-slate-700' : 'text-slate-400 hover:text-white'}`}
          aria-label={t('quizStudent.ordering.moveUp', {
            position: slotPosition,
          })}
        >
          ▲
        </button>
        <button
          {...tourAttr('student.quiz.ordering-move-down')}
          type="button"
          onClick={() => onMove('down')}
          disabled={(disabled ?? false) || downDisabled || !filledLabel}
          className={`min-w-[44px] min-h-[36px] p-1 disabled:opacity-20 transition-colors ${light ? 'text-slate-500 hover:text-slate-700' : 'text-slate-400 hover:text-white'}`}
          aria-label={t('quizStudent.ordering.moveDown', {
            position: slotPosition,
          })}
        >
          ▼
        </button>
      </div>
    </div>
  );
};

export const OrderingResponseInput: React.FC<OrderingResponseInputProps> = ({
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
  const speaker = (text: string) =>
    readAloud ? (
      <ReadAloudButton
        label={t('quizReadAloud.readItem', 'Read item aloud')}
        status={readAloud.status('orderingItem', text)}
        onClick={() => readAloud.play('orderingItem', text)}
        onStop={readAloud.stop}
      />
    ) : null;
  const isHighlighted = (text: string) =>
    readAloud?.highlighted('orderingItem', text) === true;
  const items = React.useMemo<string[]>(
    () => question.orderingItems ?? [],
    [question.orderingItems]
  );
  const images =
    question.orderingImages?.length === items.length
      ? question.orderingImages
      : undefined;
  const pictureName = (index: number) =>
    pictureOnlyName(t, question, items[index], images?.[index], index + 1);

  // Slot state: each slot holds either an item index (into `items`) or null.
  // Bank holds the rest, in shuffled order. Seeded by question id, so it stays put on remount.
  const [initialSlots, initialBank] = React.useMemo(() => {
    const slots: (number | null)[] = items.map(() => null);
    const used = new Set<number>();
    if (savedAnswer) {
      const parts = savedAnswer.split('|');
      for (let i = 0; i < parts.length && i < items.length; i++) {
        const idx = items.findIndex(
          (item, j) => item === parts[i] && !used.has(j)
        );
        if (idx >= 0) {
          slots[i] = idx;
          used.add(idx);
        }
      }
    }
    // Shuffle the full list, then drop placed items, so the bank keeps its order.
    const bank = seededBankOrder(
      items.length,
      `${shuffleSeed}:${question.id}`,
      true
    ).filter((i) => !used.has(i));
    return [slots, bank];
  }, [question.id, shuffleSeed, items, savedAnswer]);

  const [slots, setSlots] = React.useState<(number | null)[]>(initialSlots);
  const [bankItems, setBankItems] = React.useState<number[]>(initialBank);
  const [selectedSource, setSelectedSource] = React.useState<
    | { kind: 'bank'; itemIndex: number }
    | { kind: 'slot'; slotIndex: number; itemIndex: number }
    | null
  >(null);

  const [undo, setUndo] = React.useState<{
    slots: (number | null)[];
    bank: number[];
  } | null>(null);

  useResetOnChange(question.id, () => {
    setSlots(initialSlots);
    setBankItems(initialBank);
    setSelectedSource(null);
    setUndo(null);
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const emit = React.useCallback(
    (next: (number | null)[]) => {
      const answer = next
        .map((idx) => (idx !== null && idx !== undefined ? items[idx] : ''))
        .join('|');
      onChange(answer);
    },
    [items, onChange]
  );

  // ─── Mutation helpers ─────────────────────────────────────────────────────
  /** Place an item into a slot. Source = bank or another slot. */
  // Compute next state outside the setState updater (React purity) so
  // emit/onChange isn't invoked twice in StrictMode.
  const placeInSlot = (
    itemIndex: number,
    targetSlot: number,
    source: 'bank' | { fromSlot: number }
  ) => {
    const next = [...slots];
    const displaced = next[targetSlot];
    next[targetSlot] = itemIndex;
    if (source !== 'bank') {
      next[source.fromSlot] = null;
    }
    let nextBank = bankItems;
    if (source === 'bank') {
      nextBank = nextBank.filter((i) => i !== itemIndex);
    }
    if (displaced !== null && displaced !== undefined) {
      nextBank = [...nextBank, displaced];
    }
    setSlots(next);
    setBankItems(nextBank);
    setSelectedSource(null);
    setUndo(null);
    emit(next);
  };

  const returnToBank = (slotIndex: number) => {
    const idx = slots[slotIndex];
    if (idx === null || idx === undefined) return;
    const next = [...slots];
    next[slotIndex] = null;
    setSlots(next);
    setBankItems([...bankItems, idx]);
    setSelectedSource(null);
    setUndo(null);
    emit(next);
  };

  const swapSlots = (slotIndex: number, dir: 'up' | 'down') => {
    const target = dir === 'up' ? slotIndex - 1 : slotIndex + 1;
    if (target < 0 || target >= slots.length) return;
    const next = [...slots];
    [next[slotIndex], next[target]] = [next[target], next[slotIndex]];
    setSlots(next);
    setSelectedSource(null);
    setUndo(null);
    emit(next);
  };

  const reset = () => {
    if (slots.some((v) => v !== null)) setUndo({ slots, bank: bankItems });
    const blank = items.map(() => null);
    setSlots(blank);
    setBankItems(
      seededBankOrder(items.length, `${shuffleSeed}:${question.id}`, true)
    );
    setSelectedSource(null);
    emit(blank);
  };

  const undoReset = () => {
    if (!undo) return;
    setSlots(undo.slots);
    setBankItems(undo.bank);
    setSelectedSource(null);
    emit(undo.slots);
    setUndo(null);
  };

  // ─── Drag handlers ────────────────────────────────────────────────────────
  const handleDragEnd = (e: DragEndEvent) => {
    if (disabled) return;
    const { active, over } = e;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);

    if (activeId.startsWith('bank-')) {
      const itemIndex = Number(activeId.slice('bank-'.length));
      if (overId.startsWith('slot-')) {
        const target = Number(overId.slice('slot-'.length));
        // Only allow drop on an empty target — slots that are full route
        // through their chip handle and are handled by the slot-drag branch.
        // If the target is full, swap the items: bank in, displaced to bank.
        placeInSlot(itemIndex, target, 'bank');
      }
    } else if (activeId.startsWith('slot-')) {
      const fromSlot = Number(activeId.slice('slot-'.length));
      const itemIndex = slots[fromSlot];
      if (itemIndex === null || itemIndex === undefined) return;
      if (overId === BANK_ID) {
        returnToBank(fromSlot);
      } else if (overId.startsWith('slot-')) {
        const targetSlot = Number(overId.slice('slot-'.length));
        if (targetSlot === fromSlot) return;
        placeInSlot(itemIndex, targetSlot, { fromSlot });
      }
    }
  };

  // ─── Tap-to-place handlers ────────────────────────────────────────────────
  const handleBankChipTap = (itemIndex: number) => {
    if (disabled) return;
    if (
      selectedSource?.kind === 'bank' &&
      selectedSource.itemIndex === itemIndex
    ) {
      setSelectedSource(null);
      return;
    }
    setSelectedSource({ kind: 'bank', itemIndex });
  };

  const handleEmptySlotTap = (slotIndex: number) => {
    if (disabled || !selectedSource) return;
    if (selectedSource.kind === 'bank') {
      placeInSlot(selectedSource.itemIndex, slotIndex, 'bank');
    } else {
      if (selectedSource.slotIndex === slotIndex) return;
      placeInSlot(selectedSource.itemIndex, slotIndex, {
        fromSlot: selectedSource.slotIndex,
      });
    }
  };

  const handleSlotChipTap = (slotIndex: number) => {
    if (disabled) return;
    const itemIndex = slots[slotIndex];
    if (itemIndex === null || itemIndex === undefined) return;
    if (
      selectedSource?.kind === 'slot' &&
      selectedSource.slotIndex === slotIndex
    ) {
      // Tap a selected slot chip again → return to bank.
      returnToBank(slotIndex);
      return;
    }
    setSelectedSource({ kind: 'slot', slotIndex, itemIndex });
  };

  return (
    <AnswerImageReloadArea light={light === true}>
      <DndContext
        sensors={sensors}
        collisionDetection={rectIntersection}
        onDragEnd={handleDragEnd}
      >
        <div className={`space-y-4 ${side ? SIDE_BANK_WRAPPER : ''}`}>
          <div className="space-y-2">
            {slots.map((slot, i) => {
              const label =
                slot !== null && slot !== undefined ? items[slot] : null;
              const selectedHere =
                selectedSource?.kind === 'slot' &&
                selectedSource.slotIndex === i;
              return (
                <Slot
                  key={i}
                  id={`slot-${i}`}
                  index={i}
                  filledLabel={
                    slot !== null && slot !== undefined
                      ? (pictureName(slot) ?? label)
                      : label
                  }
                  filledPictureOnly={
                    slot !== null && slot !== undefined && !!pictureName(slot)
                  }
                  filledImage={
                    slot !== null && slot !== undefined
                      ? images?.[slot]
                      : undefined
                  }
                  selectedHere={selectedHere}
                  onTapEmpty={() => handleEmptySlotTap(i)}
                  onChipTap={() => handleSlotChipTap(i)}
                  onMove={(dir) => swapSlots(i, dir)}
                  upDisabled={i === 0}
                  downDisabled={i === slots.length - 1}
                  disabled={disabled}
                  light={light}
                  speaker={label ? speaker(label) : null}
                  highlighted={label ? isHighlighted(label) : false}
                />
              );
            })}
          </div>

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
                {...tourAttr('student.quiz.ordering-reset')}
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
                  {t('quizStudent.allItemsPlaced')}
                </span>
              )}
              {bankItems.map((itemIndex) => {
                const selected =
                  selectedSource?.kind === 'bank' &&
                  selectedSource.itemIndex === itemIndex;
                return (
                  <span
                    key={itemIndex}
                    className={`inline-flex ${images?.[itemIndex] ? 'items-stretch' : 'items-center self-center'} gap-1 rounded-xl ${isHighlighted(items[itemIndex]) ? READ_ALOUD_HIGHLIGHT_CLASS : ''}`}
                  >
                    <DraggableChip
                      id={`bank-${itemIndex}`}
                      label={pictureName(itemIndex) ?? items[itemIndex]}
                      pictureOnly={!!pictureName(itemIndex)}
                      image={images?.[itemIndex]}
                      selected={selected}
                      disabled={disabled}
                      onTap={() => handleBankChipTap(itemIndex)}
                      ariaLabel={t('quizStudent.inWordBank', {
                        name: pictureName(itemIndex) ?? items[itemIndex],
                      })}
                      light={light}
                    />
                    {speaker(items[itemIndex])}
                  </span>
                );
              })}
            </div>
          </BankDropZone>
        </div>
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

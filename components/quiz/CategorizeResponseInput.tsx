import React from 'react';
import { flushSync } from 'react-dom';
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  pointerWithin,
  rectIntersection,
  useDroppable,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { QuizPublicQuestion } from '@/types';
import { useResetOnChange } from '@/hooks/useResetOnChange';
import {
  parseCategorizeAnswer,
  placedCategorizeAnswer,
} from '@/utils/quizCategorize';
import { seededBankOrder } from '@/utils/quizShuffle';
import { AnswerImageReloadArea } from './AnswerImage';
import { BANK_ID, BankDropZone, DraggableChip } from './answerTiles';
import { pictureOnlyName } from './pictureOnlyName';
import { ReadAloudButton } from './readAloud/ReadAloudButton';
import { READ_ALOUD_HIGHLIGHT_CLASS } from './readAloud/readAloudHighlight';
import type { ReadAloudItemControls } from './readAloud/useQuizReadAloud';
import { SIDE_BANK_WRAPPER, hasSideBank } from './structuredLayout';
import { tourAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

interface CategorizeResponseInputProps {
  question: QuizPublicQuestion;
  savedAnswer: string | null;
  onChange: (answer: string) => void;
  disabled?: boolean;
  light?: boolean;
  readAloud?: ReadAloudItemControls;
  sideBank?: boolean;
  shuffleSeed?: string;
}

type Placements = (number | null)[];

const EMPTY: string[] = [];
const ZONE_PREFIX = 'category-';
const CARD_PREFIX = 'card-';

function savedPlacements(
  cards: readonly string[],
  categories: readonly string[],
  savedAnswer: string | null
): Placements {
  const placements: Placements = cards.map(() => null);
  const used = new Set<number>();
  for (const { card, category } of parseCategorizeAnswer(savedAnswer ?? '')) {
    const target = categories.indexOf(category);
    const index = cards.findIndex((c, i) => c.trim() === card && !used.has(i));
    if (target < 0 || index < 0) continue;
    placements[index] = target;
    used.add(index);
  }
  return placements;
}

interface Layout {
  id: string;
  cards: readonly string[];
  categories: readonly string[];
}

function carriedIndices(
  before: readonly string[],
  after: readonly string[],
  fallback: boolean
): (number | null)[] {
  return before.map((text, i) => {
    const same = after.indexOf(text);
    if (same >= 0) return same;
    return fallback && i < after.length && !before.includes(after[i])
      ? i
      : null;
  });
}

function carryPlacements(
  placements: Placements,
  before: Layout,
  after: Layout
): Placements {
  const relabelled =
    before.cards.length === after.cards.length &&
    !before.cards.some((c) => after.cards.includes(c));
  const cardAt = carriedIndices(before.cards, after.cards, relabelled);
  const categoryAt = carriedIndices(before.categories, after.categories, true);
  const next: Placements = after.cards.map(() => null);
  placements.forEach((column, i) => {
    const card = cardAt[i];
    if (column === null || card === null || card === undefined) return;
    next[card] = categoryAt[column] ?? null;
  });
  return next;
}

const underPointerFirst: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : rectIntersection(args);
};

const CategoryColumn: React.FC<{
  id: string;
  label: string;
  onTap: () => void;
  armed: boolean;
  disabled?: boolean;
  light?: boolean;
  header: React.ReactNode;
  children: React.ReactNode;
}> = ({ id, label, onTap, armed, disabled, light, header, children }) => {
  const { isOver, setNodeRef } = useDroppable({ id, disabled });
  return (
    <div
      ref={setNodeRef}
      data-testid="categorize-column"
      className={`relative flex min-h-32 min-w-0 flex-col rounded-2xl border-2 p-2 transition-colors ${
        isOver
          ? light
            ? 'border-brand-blue-light bg-brand-blue-lighter'
            : 'border-brand-blue-lighter bg-brand-blue-light/40'
          : armed
            ? light
              ? 'border-brand-blue-light bg-white'
              : 'border-brand-blue-lighter bg-slate-800/40'
            : light
              ? 'border-slate-300 bg-white'
              : 'border-slate-600 bg-slate-800/40'
      }`}
    >
      <button
        {...tourAttr('student.quiz.categorize-slot')}
        type="button"
        onClick={(e) => {
          e.preventDefault();
          onTap();
        }}
        disabled={disabled}
        aria-label={label}
        className={`absolute inset-0 rounded-2xl ${armed ? 'cursor-pointer' : 'cursor-default'}`}
      />
      <div className="pointer-events-none relative flex flex-col gap-2">
        {header}
        {children}
      </div>
    </div>
  );
};

export const CategorizeResponseInput: React.FC<
  CategorizeResponseInputProps
> = ({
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
  const cards = question.categoryCards ?? EMPTY;
  const categories = question.categories ?? EMPTY;
  const images =
    question.categoryCardImages?.length === cards.length
      ? question.categoryCardImages
      : undefined;
  const cardPicture = (index: number) =>
    pictureOnlyName(t, question, cards[index], images?.[index], index + 1);
  const cardName = (index: number) => cardPicture(index) ?? cards[index];

  const [order, initial] = React.useMemo(
    () => [
      seededBankOrder(cards.length, `${shuffleSeed}:${question.id}`, false),
      savedPlacements(cards, categories, savedAnswer),
    ],
    [question.id, shuffleSeed, cards, categories, savedAnswer]
  );
  const [placements, setPlacements] = React.useState<Placements>(initial);
  const [selected, setSelected] = React.useState<number | null>(null);
  const [undo, setUndo] = React.useState<Placements | null>(null);

  const [layout, setLayout] = React.useState<Layout>({
    id: question.id,
    cards,
    categories,
  });
  useResetOnChange(JSON.stringify([question.id, cards, categories]), () => {
    const next = { id: question.id, cards, categories };
    setPlacements(
      layout.id === question.id
        ? carryPlacements(placements, layout, next)
        : initial
    );
    setLayout(next);
    setSelected(null);
    setUndo(null);
  });
  const root = React.useRef<HTMLDivElement>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: {
        start: ['Space'],
        cancel: ['Escape'],
        end: ['Space', 'Enter', 'Tab'],
      },
    })
  );

  const commit = (next: Placements) => {
    setPlacements(next);
    setSelected(null);
    onChange(
      placedCategorizeAnswer(
        cards.map((card, i) => {
          const target = next[i];
          return {
            card,
            category:
              target === null || target === undefined ? '' : categories[target],
          };
        })
      )
    );
  };

  const place = (card: number, target: number | null) => {
    if (disabled || (placements[card] ?? null) === target) {
      setSelected(null);
      return;
    }
    setUndo(null);
    commit(
      cards.map((_, i) => (i === card ? target : (placements[i] ?? null)))
    );
  };

  const reset = () => {
    if (placements.some((p) => p !== null)) setUndo(placements);
    commit(cards.map(() => null));
  };

  const undoReset = () => {
    if (!undo) return;
    commit(undo);
    setUndo(null);
  };

  const handleDragEnd = (e: DragEndEvent) => {
    if (disabled || !e.over) return;
    const activeId = String(e.active.id);
    const overId = String(e.over.id);
    const card = Number(activeId.slice(CARD_PREFIX.length));
    if (overId === BANK_ID) place(card, null);
    else if (overId.startsWith(ZONE_PREFIX))
      place(card, Number(overId.slice(ZONE_PREFIX.length)));
  };

  const returnToBank = (card: number) => {
    flushSync(() => place(card, null));
    root.current
      ?.querySelector<HTMLElement>(`[data-card="${card}"] button`)
      ?.focus();
  };

  const tapCard = (card: number) => {
    if (disabled) return;
    const column = placements[card] ?? null;
    const holdsAnother =
      selected !== null &&
      column !== null &&
      (placements[selected] ?? null) !== column;
    if (holdsAnother) place(selected, column);
    else if (selected !== card) setSelected(card);
    else if (column !== null) returnToBank(card);
    else setSelected(null);
  };

  const speaker = (kind: 'categoryName' | 'categoryCard', text: string) =>
    readAloud ? (
      <ReadAloudButton
        label={t('quizReadAloud.readItem', 'Read item aloud')}
        status={readAloud.status(kind, text)}
        onClick={() => readAloud.play(kind, text)}
        onStop={readAloud.stop}
      />
    ) : null;
  const highlight = (kind: 'categoryName' | 'categoryCard', text: string) =>
    readAloud?.highlighted(kind, text) ? READ_ALOUD_HIGHLIGHT_CLASS : '';

  const card = (index: number, category: string | null) => (
    <span
      key={index}
      data-card={index}
      className={`pointer-events-auto gap-1 rounded-xl ${
        category !== null
          ? 'flex items-center'
          : `inline-flex ${images?.[index] ? 'items-stretch' : 'items-center self-center'}`
      } ${highlight('categoryCard', cards[index])}`}
    >
      <DraggableChip
        id={`${CARD_PREFIX}${index}`}
        label={cardName(index)}
        pictureOnly={!!cardPicture(index)}
        image={images?.[index]}
        selected={selected === index}
        disabled={disabled}
        onTap={() => tapCard(index)}
        ariaLabel={
          category !== null
            ? t('quizStudent.inCategory', {
                name: cardName(index),
                category,
              })
            : t('quizStudent.inCardBank', { name: cardName(index) })
        }
        light={light}
        placed={category !== null}
        className={`relative z-10 wrap-break-word ${category !== null ? 'min-w-0 flex-1' : ''}`}
        anchor={tourAttr('student.quiz.categorize-card')}
      />
      {speaker('categoryCard', cards[index])}
    </span>
  );

  const zoneName = (id: string) =>
    categories[Number(id.slice(ZONE_PREFIX.length))] ?? '';
  const draggedName = (id: string) =>
    cardName(Number(id.slice(CARD_PREFIX.length)));
  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t('quizStudent.cardDrag.pickedUp', 'Picked up {{name}}', {
        name: draggedName(String(active.id)),
      }),
    onDragOver: ({ active, over }) => {
      if (!over) return undefined;
      const name = draggedName(String(active.id));
      return over.id === BANK_ID
        ? t('quizStudent.cardDrag.overBank', '{{name}} is over Cards.', {
            name,
          })
        : t('quizStudent.cardDrag.over', '{{name}} is over {{category}}', {
            name,
            category: zoneName(String(over.id)),
          });
    },
    onDragEnd: ({ active, over }) => {
      const name = draggedName(String(active.id));
      if (!over)
        return t('quizStudent.cardDrag.cancelled', '{{name}} was not moved.', {
          name,
        });
      return over.id === BANK_ID
        ? t('quizStudent.cardDrag.droppedBank', '{{name}} is now in Cards.', {
            name,
          })
        : t('quizStudent.cardDrag.dropped', '{{name}} is now in {{category}}', {
            name,
            category: zoneName(String(over.id)),
          });
    },
    onDragCancel: ({ active }) =>
      t('quizStudent.cardDrag.cancelled', '{{name}} was not moved.', {
        name: draggedName(String(active.id)),
      }),
  };

  const bankCards = order.filter((i) => (placements[i] ?? null) === null);
  const columns =
    categories.length === 3
      ? 'sm:grid-cols-3'
      : categories.length === 4 && !side
        ? 'sm:grid-cols-2 lg:grid-cols-4'
        : 'sm:grid-cols-2';
  const selectedIsPlaced =
    selected !== null && (placements[selected] ?? null) !== null;

  return (
    <AnswerImageReloadArea light={light === true}>
      <DndContext
        accessibility={{
          announcements,
          screenReaderInstructions: {
            draggable: t(
              'quizStudent.cardDrag.instructions',
              'Press Space to pick up a card. Use the arrow keys to move it. Press Space to drop it. Press Escape to cancel.'
            ),
          },
        }}
        sensors={sensors}
        collisionDetection={underPointerFirst}
        onDragEnd={handleDragEnd}
      >
        <div
          ref={root}
          className={`space-y-4 ${side ? SIDE_BANK_WRAPPER : ''}`}
        >
          <div className={`grid grid-cols-1 gap-3 ${columns}`}>
            {categories.map((category, column) => (
              <CategoryColumn
                key={`${column}:${category}`}
                id={`${ZONE_PREFIX}${column}`}
                label={t('quizStudent.putInCategory', { category })}
                onTap={() => {
                  if (selected !== null) place(selected, column);
                }}
                armed={selected !== null}
                disabled={disabled}
                light={light}
                header={
                  <div
                    className={`flex items-center justify-center gap-1 rounded-lg text-center text-sm font-black ${light ? 'text-slate-800' : 'text-slate-100'} ${highlight('categoryName', category)}`}
                  >
                    <span className="min-w-0 wrap-break-word py-1">
                      {category}
                    </span>
                    <span className="pointer-events-auto">
                      {speaker('categoryName', category)}
                    </span>
                  </div>
                }
              >
                {order
                  .filter((i) => placements[i] === column)
                  .map((i) => card(i, category))}
              </CategoryColumn>
            ))}
          </div>

          <BankDropZone light={light} side={side}>
            <div className="mb-2 flex items-center justify-between">
              <SectionLabel
                as="span"
                size="xs"
                tracking="wider"
                tone={light ? 'muted' : 'faint'}
                block={false}
              >
                {t('quizStudent.cardBank')}
              </SectionLabel>
              <button
                {...tourAttr('student.quiz.categorize-reset')}
                type="button"
                onClick={undo ? undoReset : reset}
                disabled={disabled}
                className={`flex min-h-[44px] items-center gap-1 rounded-lg px-3 text-xs font-bold transition-colors disabled:opacity-30 ${light ? 'text-slate-600 hover:bg-slate-100 hover:text-slate-700' : 'text-slate-400 hover:bg-slate-700 hover:text-white'}`}
                aria-label={
                  undo ? t('quizStudent.undoReset') : t('quizStudent.resetAll')
                }
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {undo ? t('quizSubmit.undo') : t('quizStudent.reset')}
              </button>
            </div>
            <p
              className={`mb-2 text-sm ${light ? 'text-slate-600' : 'text-slate-300'}`}
            >
              {t('quizStudent.unusedCards', 'Some cards might not be used.')}
            </p>
            <div className="flex min-h-[48px] flex-wrap gap-2">
              {bankCards.length === 0 && (
                <span className="px-2 py-1 text-xs italic text-slate-500">
                  {t('quizStudent.allCardsPlaced')}
                </span>
              )}
              {bankCards.map((i) => card(i, null))}
              {selectedIsPlaced && (
                <button
                  // no-tour-anchor: only shown while a card is selected
                  type="button"
                  onClick={() => returnToBank(selected)}
                  className={`min-h-[44px] rounded-xl border-2 border-dashed px-3 text-sm font-bold ${light ? 'border-brand-blue-light text-brand-blue-primary' : 'border-brand-blue-lighter text-white'}`}
                >
                  {t('quizStudent.returnToCards')}
                </button>
              )}
            </div>
          </BankDropZone>
        </div>
      </DndContext>
    </AnswerImageReloadArea>
  );
};

import React from 'react';
import { AlertCircle, Plus, Trash2 } from 'lucide-react';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { useResetOnChange } from '@/hooks/useResetOnChange';
import type { QuizQuestion } from '@/types';
import {
  MAX_CATEGORIES,
  MIN_CATEGORIES,
  categoriesOf,
  joinCategorizeAnswer,
  parseCategorizeAnswer,
} from '@/utils/quizCategorize';
import { answerImagesFromRows } from '@/utils/quizAnswerImages';
import { AnswerImageControl } from './AnswerImageControl';
import { CellDescription } from './AnswerCellDescription';
import {
  cellPlaceholder,
  cellTaken,
  imageOnlyFromCells,
  labelCells,
  newId,
  readCell,
  sanitizeDefinition,
  sanitizeTerm,
  savedText,
  type Cell,
} from './answerCells';
import {
  useAnswerImagePicker,
  type UploadAnswerImage,
} from './useAnswerImagePicker';

interface CardRow extends Cell {
  id: string;
}

interface CategoryRow {
  id: string;
  name: string;
  cards: CardRow[];
}

interface Board {
  categories: CategoryRow[];
  extras: CardRow[];
}

export type CategorizeFields = Pick<
  QuizQuestion,
  'categories' | 'correctAnswer' | 'answerImages' | 'imageOnlyAnswers'
>;

interface CategorizeEditorProps {
  question: CategorizeFields;
  onChange: (next: CategorizeFields) => void;
  onUploadImage?: UploadAnswerImage;
}

const freeName = (taken: readonly string[]) => {
  const used = new Set(taken.map((name) => name.trim().toLowerCase()));
  let n = 1;
  while (used.has(`category ${n}`)) n += 1;
  return `Category ${n}`;
};

const blankCard = (): CardRow => ({ id: newId(), text: '' });

function readBoard(question: CategorizeFields): Board {
  const listed = question.categories ?? [];
  const names = listed.length > 0 ? [...listed] : categoriesOf(question);
  while (names.length < MIN_CATEGORIES) names.push(freeName(names));
  const toCard = (text: string): CardRow => ({
    id: newId(),
    ...readCell(text, question.answerImages, question.imageOnlyAnswers),
  });
  const pairs = parseCategorizeAnswer(question.correctAnswer);
  const columnOf = (category: string) =>
    category ? names.findIndex((n) => n.trim() === category) : -1;
  const categories = names.map((name, column) => ({
    id: newId(),
    name,
    cards: pairs
      .filter((p) => columnOf(p.category) === column)
      .map((p) => toCard(p.card)),
  }));
  if (pairs.length === 0) categories.forEach((c) => c.cards.push(blankCard()));
  return {
    categories,
    extras: pairs
      .filter((p) => columnOf(p.category) < 0)
      .map((p) => toCard(p.card)),
  };
}

const allCards = (board: Board): CardRow[] => [
  ...board.categories.flatMap((c) => c.cards),
  ...board.extras,
];

function fieldsOf(board: Board): CategorizeFields {
  const placed = [
    ...board.categories.flatMap((c) =>
      c.cards.map((card) => ({
        card: savedText(card),
        category: c.name.trim(),
      }))
    ),
    ...board.extras.map((card) => ({ card: savedText(card), category: '' })),
  ].filter((p) => p.card.trim() !== '');
  const cards = allCards(board);
  return {
    categories: board.categories.map((c) => c.name),
    correctAnswer: joinCategorizeAnswer(placed),
    answerImages: answerImagesFromRows(
      cards.map((c) => ({ text: savedText(c), image: c.image }))
    ),
    imageOnlyAnswers: imageOnlyFromCells(cards),
  };
}

function labelBoard(board: Board): Board {
  const cards = allCards(board);
  if (cards.every((c) => !c.image || c.label)) return board;
  const labelled = labelCells(cards, cellTaken(cards));
  const byId = new Map(labelled.map((c) => [c.id, c]));
  const swap = (list: CardRow[]) => list.map((c) => byId.get(c.id) ?? c);
  return {
    categories: board.categories.map((c) => ({ ...c, cards: swap(c.cards) })),
    extras: swap(board.extras),
  };
}

const wireKey = (fields: CategorizeFields) =>
  JSON.stringify([
    fields.categories ?? [],
    fields.correctAnswer,
    fields.answerImages ?? [],
    fields.imageOnlyAnswers ?? [],
  ]);

const hasRepeat = (values: string[]) => {
  const used = values
    .map((v) => v.toLowerCase().replace(/\s+/g, ''))
    .filter(Boolean);
  return new Set(used).size !== used.length;
};

const INPUT =
  'min-w-0 flex-1 px-3 py-2 bg-white border-2 border-emerald-500/20 rounded-xl text-emerald-800 text-sm font-bold focus:outline-hidden focus:border-emerald-500 shadow-xs';
const ADD =
  'flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors';
const REMOVE =
  'flex w-9 shrink-0 items-center justify-center p-1.5 text-brand-red-primary hover:bg-brand-red-lighter rounded-lg transition-colors disabled:opacity-20 disabled:hover:bg-transparent';

const Warning: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div
    role="alert"
    className="p-2.5 bg-brand-red-lighter/40 border border-brand-red-primary/20 rounded-lg flex items-center gap-2 text-xs text-brand-red-dark font-bold"
  >
    <AlertCircle className="w-4 h-4 shrink-0" />
    {children}
  </div>
);

export const CategorizeEditor: React.FC<CategorizeEditorProps> = ({
  question,
  onChange,
  onUploadImage,
}) => {
  const [board, setBoard] = React.useState<Board>(() =>
    labelBoard(readBoard(question))
  );
  const propsKey = wireKey(question);
  useResetOnChange(propsKey, () => {
    if (wireKey(fieldsOf(board)) !== propsKey)
      setBoard(labelBoard(readBoard(question)));
  });
  const latest = React.useRef(board);
  React.useLayoutEffect(() => {
    latest.current = board;
  }, [board]);

  const apply = (next: Board, save = true) => {
    const labelled = labelBoard(next);
    latest.current = labelled;
    setBoard(labelled);
    if (save) onChange(fieldsOf(labelled));
  };

  const mapCards = (from: Board, map: (cards: CardRow[]) => CardRow[]) => ({
    categories: from.categories.map((c) => ({ ...c, cards: map(c.cards) })),
    extras: map(from.extras),
  });

  const patchCard = (id: string, patch: Partial<CardRow>) =>
    apply(
      mapCards(latest.current, (cards) =>
        cards.map((c) => (c.id === id ? { ...c, ...patch } : c))
      )
    );

  const images = useAnswerImagePicker(onUploadImage, (id, image) =>
    patchCard(id, { image })
  );

  const addCard = (categoryId: string | null) => {
    const card = blankCard();
    apply(
      categoryId === null
        ? { ...board, extras: [...board.extras, card] }
        : {
            ...board,
            categories: board.categories.map((c) =>
              c.id === categoryId ? { ...c, cards: [...c.cards, card] } : c
            ),
          },
      false
    );
  };

  const rename = (id: string, name: string) =>
    apply({
      ...board,
      categories: board.categories.map((c) =>
        c.id === id ? { ...c, name } : c
      ),
    });

  const addCategory = () =>
    apply({
      ...board,
      categories: [
        ...board.categories,
        {
          id: newId(),
          name: freeName(board.categories.map((c) => c.name)),
          cards: [blankCard()],
        },
      ],
    });

  const removeCategory = (id: string) => {
    const gone = board.categories.find((c) => c.id === id);
    if (!gone || board.categories.length <= MIN_CATEGORIES) return;
    apply({
      categories: board.categories.filter((c) => c.id !== id),
      extras: [...board.extras, ...gone.cards.filter((c) => savedText(c))],
    });
  };

  const positions = new Map(allCards(board).map((c, i) => [c.id, i + 1]));

  const cardRow = (card: CardRow) => {
    const n = positions.get(card.id) ?? 0;
    const name = `card ${n}`;
    const field = String(n);
    return (
      <div key={card.id} className="space-y-1">
        <div className="flex flex-wrap items-center justify-end gap-1 min-w-0">
          <input
            type="text"
            value={card.text}
            onPaste={images.pasteInto(card.id)}
            onChange={(e) =>
              patchCard(card.id, {
                text: sanitizeTerm(sanitizeDefinition(e.target.value)),
              })
            }
            placeholder={cellPlaceholder(card, 'Card')}
            aria-label={`Card ${n}`}
            {...tourFieldAttr('quiz-editor.category-card', 'quiz', field)}
            className={`${INPUT} basis-48`}
          />
          {(onUploadImage ?? card.image) && (
            <AnswerImageControl
              image={card.image}
              uploading={images.uploadingKey === card.id}
              disabled={images.uploadingKey !== null}
              onPick={() => images.pick(card.id)}
              upload={images.uploadFor?.(card.id)}
              onRemove={() => patchCard(card.id, { image: '' })}
              name={name}
              addAttrs={tourFieldAttr(
                'quiz-editor.category-card-image',
                'quiz',
                field
              )}
              removeAttrs={tourFieldAttr(
                'quiz-editor.category-card-image-remove',
                'quiz',
                field
              )}
            />
          )}
          <button
            type="button"
            onClick={() =>
              apply(
                mapCards(board, (cards) =>
                  cards.filter((c) => c.id !== card.id)
                )
              )
            }
            className={REMOVE}
            aria-label={`Remove card ${n}`}
            {...tourFieldAttr(
              'quiz-editor.category-card-remove',
              'quiz',
              field
            )}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
        <CellDescription
          cell={card}
          name={name}
          field={`card-${field}`}
          onChange={(alt) => patchCard(card.id, { alt })}
        />
      </div>
    );
  };

  const addCardButton = (categoryId: string | null, field: string) => (
    <button
      type="button"
      onClick={() => addCard(categoryId)}
      {...tourFieldAttr('quiz-editor.category-card-add', 'quiz', field)}
      className={ADD}
    >
      <Plus className="w-3.5 h-3.5" />
      Add card
    </button>
  );

  return (
    <div className="space-y-4">
      {images.fileInput}
      {board.categories.map((category, i) => {
        const fallback = freeName(
          board.categories.filter((c) => c !== category).map((c) => c.name)
        );
        return (
          <div
            key={category.id}
            role="group"
            aria-label={category.name || fallback}
            className="space-y-1.5"
          >
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={category.name}
                onChange={(e) =>
                  rename(category.id, sanitizeDefinition(e.target.value))
                }
                onFocus={(e) => {
                  if (/^Category \d+$/.test(category.name)) e.target.select();
                }}
                onBlur={() => {
                  if (!category.name.trim()) rename(category.id, fallback);
                }}
                placeholder={fallback}
                aria-label={`Category ${i + 1} name`}
                {...tourFieldAttr(
                  'quiz-editor.category-name',
                  'quiz',
                  String(i + 1)
                )}
                className="min-w-0 flex-1 border-0 border-b-2 border-emerald-500/30 bg-transparent px-1 py-1.5 text-sm font-black text-emerald-800 focus:border-emerald-500 focus:outline-hidden"
              />
              <button
                type="button"
                onClick={() => removeCategory(category.id)}
                disabled={board.categories.length <= MIN_CATEGORIES}
                className={REMOVE}
                aria-label={`Remove category ${i + 1}`}
                {...tourFieldAttr(
                  'quiz-editor.category-remove',
                  'quiz',
                  String(i + 1)
                )}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5 pl-4">
              {category.cards.map(cardRow)}
              {addCardButton(category.id, String(i + 1))}
            </div>
          </div>
        );
      })}
      {board.categories.length < MAX_CATEGORIES && (
        <button
          type="button"
          onClick={addCategory}
          {...tourTypeAttr('quiz-editor.category-add', 'quiz')}
          className={ADD}
        >
          <Plus className="w-3.5 h-3.5" />
          Add category
        </button>
      )}
      <div
        role="group"
        aria-label="Belongs to no category"
        className="space-y-1.5"
      >
        <p className="border-b-2 border-slate-200 px-1 py-1.5 text-sm font-black text-slate-600">
          Belongs to no category
        </p>
        <div className="space-y-1.5 pl-4">
          {board.extras.map(cardRow)}
          {addCardButton(null, 'none')}
        </div>
      </div>
      {hasRepeat(board.categories.map((c) => c.name)) && (
        <Warning>Two categories share a name.</Warning>
      )}
      {hasRepeat(allCards(board).map(savedText)) && (
        <Warning>Two cards are the same.</Warning>
      )}
    </div>
  );
};

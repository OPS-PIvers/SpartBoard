import type { FlashcardCard, FlashcardSide, FlashcardTestType } from '@/types';
import { getFlashcardSides } from './playerUtils';

export const MATCHING_MIN_PAIRS = 4;
export const MATCHING_MAX_PAIRS = 6;
export const CHOICE_MIN_CARDS = 4;

export interface TestQuestion {
  id: string;
  card: FlashcardCard;
  type: FlashcardTestType;
  options: string[];
  blockId?: string;
}

const hash = (value: string): number => {
  let result = 0;
  for (const character of value) {
    result = Math.imul(result ^ (character.codePointAt(0) ?? 0), 16777619);
  }
  return result >>> 0;
};

export const stableShuffle = <T>(items: T[], seed: string): T[] =>
  [...items].sort(
    (left, right) =>
      hash(`${seed}:${JSON.stringify(left)}`) -
      hash(`${seed}:${JSON.stringify(right)}`)
  );

const UNSPLITTABLE_PAIRS = MATCHING_MAX_PAIRS + 1;

export const matchingBlockSizes = (pairs: number): number[] => {
  if (pairs < MATCHING_MIN_PAIRS) return [];
  const usable = pairs === UNSPLITTABLE_PAIRS ? MATCHING_MAX_PAIRS : pairs;
  const blocks = Math.ceil(usable / MATCHING_MAX_PAIRS);
  const base = Math.floor(usable / blocks);
  const extra = usable % blocks;
  return Array.from(
    { length: blocks },
    (_, index) => base + (index < extra ? 1 : 0)
  );
};

export const matchingPairCount = (
  count: number,
  types: readonly FlashcardTestType[]
): number => {
  if (!types.includes('matching') || count < MATCHING_MIN_PAIRS) return 0;
  const share =
    types.length === 1
      ? count
      : Math.min(
          count,
          Math.max(MATCHING_MIN_PAIRS, Math.round(count / types.length))
        );
  return matchingBlockSizes(share).reduce((sum, size) => sum + size, 0);
};

export const testTypeLabelKey = (type: FlashcardTestType): string =>
  type === 'mc'
    ? 'flashcards.settings.multipleChoice'
    : type === 'matching'
      ? 'flashcards.settings.matching'
      : 'flashcards.settings.fillBlank';

const matchingBlocks = (
  cards: FlashcardCard[],
  showFirst: FlashcardSide,
  seed: string
): TestQuestion[] => {
  const blocks: TestQuestion[] = [];
  let start = 0;
  for (const size of matchingBlockSizes(cards.length)) {
    const blockCards = cards.slice(start, start + size);
    start += size;
    const blockId = `matching:${blockCards[0]?.id ?? start}`;
    const options = stableShuffle(
      blockCards.map((card) => getFlashcardSides(card, showFirst).answer),
      `${seed}:${blockId}:options`
    );
    blocks.push(
      ...blockCards.map((card) => ({
        id: `${card.id}:matching`,
        card,
        type: 'matching' as const,
        options,
        blockId,
      }))
    );
  }
  return blocks;
};

export const buildQuestions = (
  cards: FlashcardCard[],
  showFirst: FlashcardSide,
  testTypes: FlashcardTestType[],
  testCount: number | 'all',
  seed: string,
  choices = 4,
  choicePool: FlashcardCard[] = cards
): TestQuestion[] => {
  const enabled =
    choicePool.length < CHOICE_MIN_CARDS
      ? testTypes.filter((type) => type !== 'mc')
      : testTypes;
  const usableTypes: FlashcardTestType[] =
    enabled.length > 0 ? enabled : ['fib'];
  const count =
    testCount === 'all' ? cards.length : Math.min(testCount, cards.length);
  const selected = stableShuffle(
    cards.map((card) => card.id),
    `${seed}:cards`
  )
    .slice(0, count)
    .flatMap((id) => cards.filter((card) => card.id === id).slice(0, 1));
  const pairs = matchingPairCount(selected.length, usableTypes);
  const otherTypes = usableTypes.filter((type) => type !== 'matching');
  const singleTypes: FlashcardTestType[] =
    otherTypes.length > 0 ? otherTypes : ['fib'];
  const singles = selected.slice(0, selected.length - pairs);
  const singleQuestions = singles.map((card, index): TestQuestion => {
    const type = singleTypes[index % singleTypes.length] ?? 'fib';
    const answer = getFlashcardSides(card, showFirst).answer;
    const distractors = stableShuffle(
      [
        ...new Set(
          choicePool
            .filter((candidate) => candidate.id !== card.id)
            .map((candidate) => getFlashcardSides(candidate, showFirst).answer)
            .filter((candidate) => candidate !== answer)
        ),
      ],
      `${seed}:${card.id}:distractors`
    ).slice(0, Math.max(1, choices - 1));
    return {
      id: `${card.id}:${type}`,
      card,
      type,
      options:
        type === 'mc'
          ? stableShuffle(
              [answer, ...distractors],
              `${seed}:${card.id}:options`
            )
          : [],
    };
  });
  return [
    ...singleQuestions,
    ...matchingBlocks(selected.slice(singles.length), showFirst, seed),
  ];
};

export interface QuestionSpan {
  start: number;
  end: number;
}

export const questionSpan = (
  questions: readonly TestQuestion[],
  index: number
): QuestionSpan => {
  const blockId = questions[index]?.blockId;
  if (!blockId) return { start: index, end: index + 1 };
  let start = index;
  while (start > 0 && questions[start - 1]?.blockId === blockId) start -= 1;
  let end = index + 1;
  while (end < questions.length && questions[end]?.blockId === blockId)
    end += 1;
  return { start, end };
};

export const optionOwners = (
  options: readonly string[],
  questions: readonly TestQuestion[],
  responseFor: (question: TestQuestion) => string
): Array<string | null> => {
  const claimed = new Set<string>();
  return options.map((text) => {
    const owner = questions.find(
      (question) => !claimed.has(question.id) && responseFor(question) === text
    );
    if (!owner) return null;
    claimed.add(owner.id);
    return owner.id;
  });
};

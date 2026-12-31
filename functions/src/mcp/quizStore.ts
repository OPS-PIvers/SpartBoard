import type * as admin from '../firebaseAdmin';
import {
  MAX_CATEGORIES,
  MIN_CATEGORIES,
  categoriesOf,
  joinCategorizeAnswer,
  parseCategorizeAnswer,
} from '../shared/quizCategorize';
import { hashQuestionForTranslation } from '../quizTranslationHash';
import { ToolError } from './activity';
import { standardCodes, type TargetTag } from './standards';
import { learningTargetLabels } from './targets';

type Firestore = admin.firestore.Firestore;

export type StoredQuestionType =
  | 'MC'
  | 'FIB'
  | 'Matching'
  | 'Ordering'
  | 'MA'
  | 'Categorize'
  | 'free-response';

export interface StoredQuestionFields {
  id: string;
  timeLimit: number;
  text: string;
  correctAnswer: string;
  incorrectAnswers: string[];
  alternateAnswers?: string[];
  blankAlternates?: { answers: string[] }[];
  optionOrder?: number[];
  paperOwnTest?: boolean;
  needsKey?: boolean;
  points?: number;
  matchingDistractors?: string[];
  allowPartialCredit?: boolean;
  placeholder?: string;
  minWords?: number;
  maxWords?: number;
  targets?: TargetTag[];
  [extra: string]: unknown;
}

export interface StoredQuestion extends StoredQuestionFields {
  type: StoredQuestionType;
}

export interface QuizContent {
  id: string;
  title: string;
  questions: StoredQuestion[];
  createdAt: number;
  updatedAt: number;
  language?: string;
  targets?: { id: string }[];
  [extra: string]: unknown;
}

export type QuizKind = 'quiz' | 'bank';

export const KIND = {
  quiz: {
    collection: 'quizzes',
    folderCollection: 'quiz_folders',
    itemType: 'quiz',
    label: 'quiz',
    plural: 'quizzes',
  },
  bank: {
    collection: 'question_banks',
    folderCollection: 'question_bank_folders',
    itemType: 'question_bank',
    label: 'question bank',
    plural: 'question banks',
  },
} as const;

export const MAX_QUESTIONS = 200;
export const MC_MAX_WRONG = 4;
export const LIST_MAX = 12;
export const MA_MAX_OPTIONS = 6;
export const CATEGORIZE_MAX_CARDS = 24;

export type FriendlyType =
  | 'multiple_choice'
  | 'choose_all'
  | 'fill_in_blank'
  | 'matching'
  | 'ordering'
  | 'categorize'
  | 'free_response';

export interface FriendlyQuestion {
  id?: string;
  type: FriendlyType;
  text: string;
  correct_answer?: string;
  incorrect_answers?: string[];
  correct_answers?: string[];
  accepted_alternates?: string[];
  blanks?: { answer: string; accepted_alternates?: string[] }[];
  pairs?: { term: string; match: string }[];
  extra_matches?: string[];
  items_in_order?: string[];
  categories?: { name: string; cards: string[] }[];
  extra_cards?: string[];
  points?: number;
  time_limit_seconds?: number;
  partial_credit?: boolean;
  placeholder?: string;
  min_words?: number;
  max_words?: number;
  standards?: string[];
  learning_targets?: string[];
  dok?: 1 | 2 | 3 | 4 | null;
  explanation?: string | null;
  option_explanations?: { option: string; explanation: string }[] | null;
  rubric_id?: string | null;
  keep_choice_order?: boolean;
  choices_in_order?: string[];
  modified_text?: string | null;
  level2_text?: string | null;
  add_picture?: string;
  picture_placement?: 'beside' | 'in_question';
  picture_description?: string;
}

const TO_STORED: Record<FriendlyType, StoredQuestionType> = {
  multiple_choice: 'MC',
  choose_all: 'MA',
  fill_in_blank: 'FIB',
  matching: 'Matching',
  ordering: 'Ordering',
  categorize: 'Categorize',
  free_response: 'free-response',
};
const TO_FRIENDLY: Record<StoredQuestionType, FriendlyType> = {
  MC: 'multiple_choice',
  MA: 'choose_all',
  FIB: 'fill_in_blank',
  Matching: 'matching',
  Ordering: 'ordering',
  Categorize: 'categorize',
  'free-response': 'free_response',
};

const KEY_FIELDS = [
  'correctAnswer',
  'incorrectAnswers',
  'alternateAnswers',
  'blankAlternates',
  'optionOrder',
  'matchingDistractors',
  'categories',
  'orderingImages',
  'allowPartialCredit',
  'placeholder',
  'minWords',
  'maxWords',
  'needsKey',
] as const;
const TYPE_BOUND_EXTRAS = [
  'answerImages',
  'matchingTermImages',
  'imageOnlyAnswers',
  'recording',
  'rubricId',
  'rubricSnapshot',
  'rubricVisibleToStudents',
  'modifiedRubricId',
  'modifiedRubricSnapshot',
  'enforceWordLimit',
  'noSpellCheck',
  'answerKeyboard',
  'calc',
  'paperBoxSize',
  'paperBoxStyle',
  'paperBoxImage',
  'paperOwnTest',
  'orderingCredit',
  'selectCount',
  'teacherScored',
] as const;

const FIB_BLANK_SEP = '\u001F';

const wasKeyless = (
  existing: StoredQuestion | undefined,
  type: StoredQuestionType
): boolean =>
  existing?.type === type && !existing.needsKey && isMissingKey(existing);

const stripSep = (value: string): string => value.split(FIB_BLANK_SEP).join('');

const clean = (values: string[] | undefined): string[] =>
  (values ?? []).map((v) => v.trim()).filter(Boolean);

function assertNoPipe(n: number, values: string[], what: string): void {
  if (values.some((v) => v.includes('|'))) {
    throw new ToolError(
      `Question ${n}: ${what} can't contain the "|" character.`
    );
  }
}

function printedOptions(q: StoredQuestion): string[] {
  const rows = [
    ...(q.correctAnswer.trim() ? [q.correctAnswer] : []),
    ...q.incorrectAnswers,
  ];
  const order = q.optionOrder ?? [];
  const valid =
    order.length === rows.length &&
    new Set(order).size === rows.length &&
    order.every((i) => Number.isInteger(i) && i >= 0 && i < rows.length);
  return valid ? order.map((i) => rows[i]) : rows;
}

function keepPrintedOrder(next: StoredQuestion, existing: StoredQuestion) {
  const printed = printedOptions(existing);
  const rows = [next.correctAnswer, ...next.incorrectAnswers];
  const sameSet =
    rows.length === printed.length &&
    [...rows].sort().join('\u0000') === [...printed].sort().join('\u0000');
  if (!sameSet) {
    delete next.paperOwnTest;
    return;
  }
  const order = printed.map((text) => rows.indexOf(text));
  if (order.some((v, i) => v !== i)) next.optionOrder = order;
}

function storedChoiceRows(q: StoredQuestion): string[] {
  const right =
    q.type === 'MA' ? q.correctAnswer.split('|') : [q.correctAnswer];
  return [...right.filter((s) => s.trim() !== ''), ...q.incorrectAnswers];
}

function orderFor(rows: string[], wanted: string[]): number[] | null {
  if (wanted.length !== rows.length) return null;
  const used = new Set<number>();
  const order: number[] = [];
  for (const text of wanted) {
    const i = rows.findIndex((r, j) => !used.has(j) && r === text);
    if (i < 0) return null;
    used.add(i);
    order.push(i);
  }
  return order;
}

function applyChoiceOrder(
  base: StoredQuestion,
  input: FriendlyQuestion,
  existing: StoredQuestion | undefined,
  n: number
): void {
  if (base.type !== 'MC' && base.type !== 'MA') {
    delete base.keepOptionOrder;
    return;
  }
  if (input.keep_choice_order === true) base.keepOptionOrder = true;
  else if (input.keep_choice_order === false) delete base.keepOptionOrder;
  const rows = storedChoiceRows(base);
  let order: number[] | null = null;
  if (input.choices_in_order !== undefined) {
    if (base.paperOwnTest) {
      throw new ToolError(
        `Question ${n}: its choices follow the teacher's printed test, so choices_in_order can't change them.`
      );
    }
    order = orderFor(
      rows,
      input.choices_in_order.map((c) => c.trim())
    );
    if (!order) {
      throw new ToolError(
        `Question ${n}: choices_in_order must list every choice exactly once.`
      );
    }
  } else if (base.optionOrder === undefined && existing) {
    const before = existing.optionOrder ?? [];
    const old = storedChoiceRows(existing);
    if (
      existing.type === base.type &&
      before.length === old.length &&
      new Set(before).size === old.length &&
      before.every((i) => Number.isInteger(i) && i >= 0 && i < old.length)
    ) {
      order = orderFor(
        rows,
        before.map((i) => old[i])
      );
    }
  }
  if (
    !order &&
    base.keepOptionOrder === true &&
    (!existing || existing.keepOptionOrder)
  ) {
    const same = existing ? orderFor(storedChoiceRows(existing), rows) : null;
    if (!same) {
      throw new ToolError(
        `Question ${n}: its choices keep their order, so send choices_in_order with the new choices.`
      );
    }
  }
  if (order) {
    if (order.some((v, i) => v !== i)) base.optionOrder = order;
    else delete base.optionOrder;
  }
}

function explainableOptions(q: StoredQuestion): string[] {
  if (q.type !== 'MC' && q.type !== 'MA') return [];
  const right =
    q.type === 'MC' ? [q.correctAnswer] : q.correctAnswer.split('|');
  const all = [...right, ...q.incorrectAnswers].filter((o) => o.trim() !== '');
  return [...new Set(all)];
}

function applyExplanations(
  base: StoredQuestion,
  input: FriendlyQuestion,
  n: number
): void {
  if (input.explanation === null) delete base.explanation;
  else if (input.explanation !== undefined) {
    const text = input.explanation.trim();
    if (text) base.explanation = text;
    else delete base.explanation;
  }
  const options = explainableOptions(base);
  const wanted = input.option_explanations;
  let next: Record<string, string> = {};
  if (wanted === undefined) {
    const kept = (base.optionExplanations ?? {}) as Record<string, unknown>;
    for (const option of options) {
      if (typeof kept[option] === 'string') next[option] = kept[option];
    }
  } else if (wanted !== null) {
    if (options.length === 0 && wanted.length > 0) {
      throw new ToolError(
        `Question ${n}: option_explanations only work on multiple_choice and choose_all.`
      );
    }
    next = {};
    for (const entry of wanted) {
      const option = entry.option.trim();
      if (!options.includes(option)) {
        throw new ToolError(
          `Question ${n}: option_explanations names "${option}", which is not one of its choices.`
        );
      }
      const text = entry.explanation.trim();
      if (text) next[option] = text;
    }
  }
  if (Object.keys(next).length > 0) base.optionExplanations = next;
  else delete base.optionExplanations;
}

export function toStoredQuestion(
  input: FriendlyQuestion,
  n: number,
  existing: StoredQuestion | undefined,
  newId: () => string
): StoredQuestion {
  const type = TO_STORED[input.type];
  const text = input.text.trim();
  if (!text && !existing?.promptAudio)
    throw new ToolError(`Question ${n}: text is required.`);
  const base: StoredQuestion = {
    id: existing?.id ?? newId(),
    timeLimit: input.time_limit_seconds ?? existing?.timeLimit ?? 0,
    text,
    type,
    correctAnswer: '',
    incorrectAnswers: [],
  };
  if (existing) {
    for (const [k, v] of Object.entries(existing)) {
      if (k in base || (KEY_FIELDS as readonly string[]).includes(k)) continue;
      if (
        existing.type !== type &&
        (TYPE_BOUND_EXTRAS as readonly string[]).includes(k)
      )
        continue;
      base[k] = v;
    }
    if (existing.text !== text || existing.type !== type) {
      delete base.modifiedText;
      delete base.modifiedPromptAudio;
      const level2 = existing.modifiedLevel2;
      if (level2 && typeof level2 === 'object' && !Array.isArray(level2)) {
        const kept: Record<string, unknown> = { ...level2 };
        delete kept.text;
        delete kept.promptAudio;
        delete kept.answer;
        if (existing.type !== type) {
          delete kept.rubricSnapshot;
          delete kept.rubricId;
        }
        if (Object.keys(kept).length > 0) base.modifiedLevel2 = kept;
        else delete base.modifiedLevel2;
      }
    }
  }
  if (input.points !== undefined) base.points = input.points;
  if (input.dok === null) delete base.dok;
  else if (input.dok !== undefined) base.dok = input.dok;

  switch (type) {
    case 'MC': {
      const correct = input.correct_answer?.trim() ?? '';
      const wrong = clean(input.incorrect_answers);
      if (!correct && !wasKeyless(existing, type))
        throw new ToolError(
          `Question ${n}: multiple_choice needs correct_answer.`
        );
      if (wrong.length < 1 || wrong.length > MC_MAX_WRONG + (correct ? 0 : 1)) {
        throw new ToolError(
          `Question ${n}: multiple_choice needs 1 to ${MC_MAX_WRONG} incorrect_answers.`
        );
      }
      base.correctAnswer = correct;
      base.incorrectAnswers = wrong;
      if (existing?.paperOwnTest) keepPrintedOrder(base, existing);
      break;
    }
    case 'MA': {
      const right = clean(input.correct_answers);
      const wrong = clean(input.incorrect_answers);
      if (
        (right.length < 1 && !wasKeyless(existing, type)) ||
        right.length > MA_MAX_OPTIONS ||
        wrong.length > MA_MAX_OPTIONS
      ) {
        throw new ToolError(
          `Question ${n}: choose_all needs 1 to ${MA_MAX_OPTIONS} correct_answers and at most ${MA_MAX_OPTIONS} incorrect_answers.`
        );
      }
      assertNoPipe(n, [...right, ...wrong], 'choices');
      base.correctAnswer = right.join('|');
      base.incorrectAnswers = wrong;
      if (input.partial_credit !== undefined)
        base.allowPartialCredit = input.partial_credit;
      break;
    }
    case 'FIB': {
      if ((input.blanks?.length ?? 0) >= 2) {
        const blanks = (input.blanks ?? []).map((b) => ({
          answer: stripSep(b.answer).trim(),
          alternates: clean(b.accepted_alternates).map(stripSep),
        }));
        if (blanks.some((b) => !b.answer))
          throw new ToolError(
            `Question ${n}: every fill_in_blank blank needs an answer.`
          );
        base.correctAnswer = blanks.map((b) => b.answer).join(FIB_BLANK_SEP);
        if (blanks.some((b) => b.alternates.length > 0))
          base.blankAlternates = blanks.map((b) => ({ answers: b.alternates }));
        if (input.partial_credit !== undefined)
          base.allowPartialCredit = input.partial_credit;
        break;
      }
      const correct = stripSep(input.correct_answer ?? '').trim();
      if (!correct && !wasKeyless(existing, type))
        throw new ToolError(
          `Question ${n}: fill_in_blank needs correct_answer.`
        );
      base.correctAnswer = correct;
      const alternates = clean(input.accepted_alternates);
      if (alternates.length > 0) base.alternateAnswers = alternates;
      break;
    }
    case 'Matching': {
      const pairs = (input.pairs ?? [])
        .map((p) => ({ term: p.term.trim(), match: p.match.trim() }))
        .filter((p) => p.term && p.match);
      if (pairs.length < 2 || pairs.length > LIST_MAX) {
        throw new ToolError(
          `Question ${n}: matching needs 2 to ${LIST_MAX} pairs.`
        );
      }
      if (pairs.some((p) => p.term.includes(':'))) {
        throw new ToolError(`Question ${n}: matching terms can't contain ":".`);
      }
      const extras = clean(input.extra_matches);
      assertNoPipe(
        n,
        [...pairs.flatMap((p) => [p.term, p.match]), ...extras],
        'matching items'
      );
      base.correctAnswer = pairs.map((p) => `${p.term}:${p.match}`).join('|');
      if (extras.length > 0) base.matchingDistractors = extras;
      if (input.partial_credit !== undefined)
        base.allowPartialCredit = input.partial_credit;
      break;
    }
    case 'Ordering': {
      const items = clean(input.items_in_order);
      if (items.length < 2 || items.length > LIST_MAX) {
        throw new ToolError(
          `Question ${n}: ordering needs 2 to ${LIST_MAX} items_in_order.`
        );
      }
      assertNoPipe(n, items, 'items');
      base.correctAnswer = items.join('|');
      if (
        existing?.type === 'Ordering' &&
        Array.isArray(existing.orderingImages)
      ) {
        const before = String(existing.correctAnswer ?? '').split('|');
        const oldImages = existing.orderingImages as unknown[];
        const images = items.map((item) => {
          const url = oldImages[before.indexOf(item)];
          return typeof url === 'string' ? url : '';
        });
        if (images.some(Boolean)) base.orderingImages = images;
      }
      if (input.partial_credit !== undefined)
        base.allowPartialCredit = input.partial_credit;
      break;
    }
    case 'Categorize': {
      const categories = (input.categories ?? []).map((c) => ({
        name: c.name.trim(),
        cards: clean(c.cards),
      }));
      if (
        categories.length < MIN_CATEGORIES ||
        categories.length > MAX_CATEGORIES ||
        categories.some((c) => !c.name)
      ) {
        throw new ToolError(
          `Question ${n}: categorize needs ${MIN_CATEGORIES} to ${MAX_CATEGORIES} named categories.`
        );
      }
      const names = categories.map((c) => c.name);
      if (new Set(names.map((v) => v.toLowerCase())).size !== names.length) {
        throw new ToolError(`Question ${n}: category names must be different.`);
      }
      const extras = clean(input.extra_cards);
      const placed = categories.flatMap((c) =>
        c.cards.map((card) => ({ card, category: c.name }))
      );
      const cards = [...placed.map((p) => p.card), ...extras];
      if (placed.length === 0 || cards.length > CATEGORIZE_MAX_CARDS) {
        throw new ToolError(
          `Question ${n}: categorize needs 1 to ${CATEGORIZE_MAX_CARDS} cards, with at least one in a category.`
        );
      }
      if (new Set(cards.map((v) => v.toLowerCase())).size !== cards.length) {
        throw new ToolError(`Question ${n}: cards must be different.`);
      }
      assertNoPipe(n, [...names, ...cards], 'categories and cards');
      if (cards.some((card) => card.includes(':'))) {
        throw new ToolError(`Question ${n}: cards can't contain ":".`);
      }
      base.categories = names;
      base.correctAnswer = joinCategorizeAnswer([
        ...placed,
        ...extras.map((card) => ({ card, category: '' })),
      ]);
      if (input.partial_credit !== undefined)
        base.allowPartialCredit = input.partial_credit;
      else if (existing?.allowPartialCredit !== undefined)
        base.allowPartialCredit = existing.allowPartialCredit;
      break;
    }
    case 'free-response': {
      if (input.placeholder?.trim())
        base.placeholder = input.placeholder.trim();
      if (input.min_words !== undefined) base.minWords = input.min_words;
      if (input.max_words !== undefined) base.maxWords = input.max_words;
      break;
    }
  }
  applyChoiceOrder(base, input, existing, n);
  applyExplanations(base, input, n);
  applyModifiedWording(base, input, n, existing);
  return base;
}

function applyModifiedWording(
  base: StoredQuestion,
  input: FriendlyQuestion,
  n: number,
  existing: StoredQuestion | undefined
): void {
  const reworded =
    !!existing && (existing.text !== base.text || existing.type !== base.type);
  const oldL2 = (existing?.modifiedLevel2 as { text?: unknown } | undefined)
    ?.text;
  const l1 =
    reworded && input.modified_text === existing.modifiedText
      ? undefined
      : input.modified_text;
  const l2 =
    reworded && input.level2_text === oldL2 ? undefined : input.level2_text;
  if (l1 === undefined && l2 === undefined) return;
  if (base.calc && (l1 || l2)) {
    throw new ToolError(
      `Question ${n}: random-number questions get modified wording in Spartboard, where the typed answer is set.`
    );
  }
  if (l1 !== undefined) {
    const text = l1?.trim() ?? '';
    if (text) base.modifiedText = text;
    else delete base.modifiedText;
  }
  if (l2 !== undefined) {
    const text = l2?.trim() ?? '';
    const prev = base.modifiedLevel2;
    const level2: Record<string, unknown> =
      prev && typeof prev === 'object' && !Array.isArray(prev)
        ? { ...(prev as Record<string, unknown>) }
        : {};
    delete level2.text;
    if (text) level2.text = text;
    if (Object.keys(level2).length > 0) base.modifiedLevel2 = level2;
    else delete base.modifiedLevel2;
  }
}

export function toFriendlyQuestion(q: StoredQuestion): FriendlyQuestion & {
  needs_answer_key?: boolean;
  attached_media?: number;
  recorded_prompt?: boolean;
} {
  const out: FriendlyQuestion & {
    needs_answer_key?: boolean;
    attached_media?: number;
    recorded_prompt?: boolean;
  } = {
    id: q.id,
    type: TO_FRIENDLY[q.type] ?? 'free_response',
    text: q.text,
  };
  if (q.promptAudio) out.recorded_prompt = true;
  if (Array.isArray(q.stimulusIds) && q.stimulusIds.length > 0)
    out.attached_media = q.stimulusIds.length;
  if (q.points !== undefined) out.points = q.points;
  if (q.timeLimit) out.time_limit_seconds = q.timeLimit;
  const standards = standardCodes(q.targets);
  if (standards.length > 0) out.standards = standards;
  const learningTargets = learningTargetLabels(q.targets);
  if (learningTargets.length > 0) out.learning_targets = learningTargets;
  if (q.dok === 1 || q.dok === 2 || q.dok === 3 || q.dok === 4) out.dok = q.dok;
  if (typeof q.explanation === 'string' && q.explanation.trim())
    out.explanation = q.explanation;
  const optionMap = (q.optionExplanations ?? {}) as Record<string, unknown>;
  const optionExplanations = explainableOptions(q).flatMap((option) => {
    const text = optionMap[option];
    return typeof text === 'string' && text.trim()
      ? [{ option, explanation: text }]
      : [];
  });
  if (optionExplanations.length > 0)
    out.option_explanations = optionExplanations;
  const split = (s: string) => (s ?? '').split('|').filter((v) => v.length > 0);
  if ((q.type === 'MC' || q.type === 'MA') && q.keepOptionOrder === true) {
    out.keep_choice_order = true;
    const rows = storedChoiceRows(q);
    const order = q.optionOrder ?? [];
    out.choices_in_order =
      order.length === rows.length &&
      new Set(order).size === rows.length &&
      order.every((i) => Number.isInteger(i) && i >= 0 && i < rows.length)
        ? order.map((i) => rows[i])
        : rows;
  }
  switch (q.type) {
    case 'MC':
      out.correct_answer = q.correctAnswer;
      out.incorrect_answers = q.incorrectAnswers ?? [];
      break;
    case 'MA':
      out.correct_answers = split(q.correctAnswer);
      out.incorrect_answers = q.incorrectAnswers ?? [];
      if (q.allowPartialCredit !== undefined)
        out.partial_credit = q.allowPartialCredit;
      break;
    case 'FIB':
      if (q.correctAnswer.includes(FIB_BLANK_SEP)) {
        out.blanks = q.correctAnswer.split(FIB_BLANK_SEP).map((answer, i) => {
          const alts = q.blankAlternates?.[i]?.answers ?? [];
          return alts.length
            ? { answer, accepted_alternates: alts }
            : { answer };
        });
        if (q.allowPartialCredit !== undefined)
          out.partial_credit = q.allowPartialCredit;
        break;
      }
      out.correct_answer = q.correctAnswer;
      if (q.alternateAnswers?.length)
        out.accepted_alternates = q.alternateAnswers;
      break;
    case 'Matching':
      out.pairs = split(q.correctAnswer).map((pair) => {
        const i = pair.indexOf(':');
        return i === -1
          ? { term: pair, match: '' }
          : { term: pair.slice(0, i), match: pair.slice(i + 1) };
      });
      if (q.matchingDistractors?.length)
        out.extra_matches = q.matchingDistractors;
      if (q.allowPartialCredit !== undefined)
        out.partial_credit = q.allowPartialCredit;
      break;
    case 'Ordering':
      out.items_in_order = split(q.correctAnswer);
      if (q.allowPartialCredit !== undefined)
        out.partial_credit = q.allowPartialCredit;
      break;
    case 'Categorize': {
      const pairs = parseCategorizeAnswer(q.correctAnswer);
      out.categories = categoriesOf(q).map((name) => ({
        name,
        cards: pairs
          .filter((p) => p.category === name.trim())
          .map((p) => p.card),
      }));
      const extras = pairs.filter((p) => !p.category).map((p) => p.card);
      if (extras.length > 0) out.extra_cards = extras;
      if (q.allowPartialCredit !== undefined)
        out.partial_credit = q.allowPartialCredit;
      break;
    }
    default:
      if (q.placeholder) out.placeholder = q.placeholder;
      if (q.minWords !== undefined) out.min_words = q.minWords;
      if (q.maxWords !== undefined) out.max_words = q.maxWords;
      if (typeof q.rubricId === 'string' && q.rubricSnapshot)
        out.rubric_id = q.rubricId;
  }
  if (typeof q.modifiedText === 'string' && q.modifiedText.trim())
    out.modified_text = q.modifiedText;
  const level2 = q.modifiedLevel2 as { text?: unknown } | undefined;
  if (typeof level2?.text === 'string' && level2.text.trim())
    out.level2_text = level2.text;
  if (questionNeedsKey(q)) out.needs_answer_key = true;
  return out;
}

export function buildSearchText(questions: StoredQuestion[]): string {
  return questions
    .map((q) => q.text)
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 2000);
}

const PART_A_GATED_TYPES: ReadonlySet<string> = new Set([
  'MC',
  'MA',
  'Matching',
  'Ordering',
  'Categorize',
  'FIB',
]);

export function tidyStructuredFields(
  questions: StoredQuestion[]
): StoredQuestion[] {
  const members = new Map<unknown, number>();
  for (const q of questions)
    if (q.partGroup)
      members.set(q.partGroup, (members.get(q.partGroup) ?? 0) + 1);
  return questions.map((q) => {
    const out = { ...q };
    if (q.partGroup && members.get(q.partGroup) === 1) {
      delete out.partGroup;
      delete out.needsPartA;
    } else if (q.needsPartA && !PART_A_GATED_TYPES.has(q.type)) {
      delete out.needsPartA;
    }
    if (typeof q.selectCount === 'number') {
      const right = (q.correctAnswer ?? '')
        .split('|')
        .filter((s) => s.trim()).length;
      const options =
        right + (q.incorrectAnswers ?? []).filter((s) => s.trim()).length;
      if (q.type !== 'MA' || q.selectCount > options || q.selectCount < right)
        delete out.selectCount;
    }
    return out;
  });
}

export function reconcileQuestionOrder(
  order: unknown,
  questions: StoredQuestion[]
): unknown {
  if (!Array.isArray(order)) return order;
  const ids = new Set(questions.map((q) => q.id));
  const seen = new Set<string>();
  const out: unknown[] = [];
  for (const entry of order as { kind?: unknown; id?: unknown }[]) {
    if (entry?.kind === 'question') {
      const id = String(entry.id);
      if (!ids.has(id) || seen.has(id)) continue;
      seen.add(id);
    }
    out.push(entry);
  }
  for (const q of questions) {
    if (!seen.has(q.id)) out.push({ kind: 'question', id: q.id });
  }
  return out;
}

function isMissingKey(q: StoredQuestion): boolean {
  if (q.type === 'free-response') return false;
  if (q.type === 'MA') {
    return (
      (q.correctAnswer ?? '').split('|').filter((s) => s.trim()).length === 0
    );
  }
  if (q.type === 'Categorize')
    return parseCategorizeAnswer(q.correctAnswer).every((p) => !p.category);
  if (q.type === 'FIB' && (q.correctAnswer ?? '').includes(FIB_BLANK_SEP))
    return q.correctAnswer.split(FIB_BLANK_SEP).some((a) => !a.trim());
  return !q.correctAnswer?.trim();
}

export const questionNeedsKey = (q: StoredQuestion): boolean =>
  !!q.needsKey && isMissingKey(q);

export function notScoredQuestionIds(
  content: Pick<QuizContent, 'questions'> & Record<string, unknown>
): Set<string> {
  const records = (value: unknown): Record<string, unknown>[] =>
    Array.isArray(value)
      ? value.filter(
          (v): v is Record<string, unknown> =>
            typeof v === 'object' && v !== null
        )
      : [];
  const notScored = new Set(
    records(content.sections)
      .filter((s) => s.notScored === true)
      .map((s) => s.id)
  );
  const out = new Set<string>();
  let inside = false;
  for (const entry of records(content.order)) {
    if (entry.kind === 'section') inside = notScored.has(entry.id);
    else if (
      entry.kind === 'question' &&
      inside &&
      typeof entry.id === 'string'
    )
      out.add(entry.id);
  }
  return out;
}

export function quizNeedsKeyTotal(content: QuizContent): number {
  const unscored = notScoredQuestionIds(content);
  return content.questions.filter(
    (q) => questionNeedsKey(q) && !unscored.has(q.id)
  ).length;
}

export function clearSatisfiedNeedsKey(
  questions: StoredQuestion[]
): StoredQuestion[] {
  return questions.map((q) => {
    if (!q.needsKey || questionNeedsKey(q)) return q;
    const rest: StoredQuestion = { ...q };
    delete rest.needsKey;
    return rest;
  });
}

interface TranslationIndexEntry {
  sourceHashes?: Record<string, string>;
  [k: string]: unknown;
}

export function recomputeTranslationIndex(
  existing: Record<string, TranslationIndexEntry> | undefined,
  questions: StoredQuestion[]
): Record<string, TranslationIndexEntry> | undefined {
  if (!existing || Object.keys(existing).length === 0) return undefined;
  const hashes = new Map(
    questions.map((q) => [q.id, hashQuestionForTranslation(q)])
  );
  const next: Record<string, TranslationIndexEntry> = {};
  for (const [locale, entry] of Object.entries(existing)) {
    const source = entry.sourceHashes ?? {};
    let stale = 0;
    for (const [id, hash] of hashes) if (source[id] !== hash) stale += 1;
    next[locale] = {
      ...entry,
      questionCount: questions.length,
      staleCount: stale,
    };
  }
  return next;
}

export function bankTargetIndex(
  bank: Pick<QuizContent, 'questions' | 'targets'>
): {
  targetIds: string[];
  targetCounts: Record<string, number>;
} {
  const counts: Record<string, number> = {};
  for (const q of bank.questions) {
    const seen = new Set<string>();
    for (const tag of [...(q.targets ?? []), ...(bank.targets ?? [])]) {
      if (seen.has(tag.id)) continue;
      seen.add(tag.id);
      counts[tag.id] = (counts[tag.id] ?? 0) + 1;
    }
  }
  return { targetIds: Object.keys(counts).sort(), targetCounts: counts };
}

export const stripUndefined = <T extends Record<string, unknown>>(
  value: T
): T =>
  Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined)
  ) as T;

const markOf = (v: unknown): string | null => {
  const id = (v as { districtItemId?: unknown } | null)?.districtItemId;
  return typeof id === 'string' && id !== '' ? id : null;
};

export function districtOriginFor(
  content: QuizContent,
  existing: Record<string, unknown> | null
): string[] | undefined {
  const ids = new Set<string>();
  const prior = existing?.districtOrigin;
  if (Array.isArray(prior)) {
    for (const id of prior) if (typeof id === 'string' && id) ids.add(id);
  }
  for (const q of content.questions) {
    const id = markOf(q);
    if (id) ids.add(id);
  }
  const slots = Array.isArray(content.bankSlots) ? content.bankSlots : [];
  for (const slot of slots) {
    const id = markOf(slot);
    if (id) ids.add(id);
  }
  return ids.size > 0 ? [...ids].sort() : undefined;
}

export function buildMetadata(
  kind: QuizKind,
  content: QuizContent,
  driveFileId: string,
  existing: Record<string, unknown> | null,
  claude: {
    claudeCreatedAt?: number;
    claudeEditedAt?: number;
    claudeReviewPendingAt?: number;
  }
): Record<string, unknown> {
  const preserved = {
    folderId: existing?.folderId,
    order: existing?.order,
    sync: existing?.sync,
    claudeCreatedAt: existing?.claudeCreatedAt,
    sourceKey: existing?.sourceKey,
    ...claude,
  };
  if (kind === 'bank') {
    return stripUndefined({
      id: content.id,
      title: content.title,
      driveFileId,
      questionCount: content.questions.length,
      searchText: buildSearchText(content.questions),
      ...bankTargetIndex(content),
      createdAt: content.createdAt,
      updatedAt: content.updatedAt,
      libraryFolderId: existing?.libraryFolderId,
      ...preserved,
    });
  }
  return stripUndefined({
    id: content.id,
    title: content.title,
    driveFileId,
    questionCount: content.questions.length,
    searchText: buildSearchText(content.questions),
    needsKeyCount: quizNeedsKeyTotal(content),
    createdAt: content.createdAt,
    updatedAt: content.updatedAt,
    behavior: existing?.behavior,
    translations: recomputeTranslationIndex(
      existing?.translations as
        Record<string, TranslationIndexEntry> | undefined,
      content.questions
    ),
    language: content.language,
    districtOrigin: districtOriginFor(content, existing),
    districtLinkedItemId: existing?.districtLinkedItemId,
    ...preserved,
  });
}

export const metaPath = (kind: QuizKind, uid: string, id: string) =>
  `users/${uid}/${KIND[kind].collection}/${id}`;

export async function readMetadata(
  db: Firestore,
  kind: QuizKind,
  uid: string,
  id: string
): Promise<Record<string, unknown> | null> {
  const snap = await db.doc(metaPath(kind, uid, id)).get();
  return snap.exists ? (snap.data() as Record<string, unknown>) : null;
}

export function normalizeContent(raw: unknown, id: string): QuizContent {
  const data = (raw ?? {}) as Partial<QuizContent>;
  const questions = (Array.isArray(data.questions) ? data.questions : []).map(
    (q) => {
      const t = q.type as string;
      return t === 'short' || t === 'essay'
        ? { ...q, type: 'free-response' as const }
        : q;
    }
  );
  return {
    ...data,
    id: data.id ?? id,
    title: data.title ?? '',
    questions,
    createdAt: data.createdAt ?? Date.now(),
    updatedAt: data.updatedAt ?? Date.now(),
  };
}

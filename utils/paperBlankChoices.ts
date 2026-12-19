import type { QuizPublicQuestion, QuizQuestion, QuizStimulus } from '@/types';
import { blankTypeOf, dropdownChoices, wordBankWords } from './quizBlankTypes';
import { printsBlankBubbles, seededRandom } from './paperSheetPlan';
import type { PaperTestStimulus } from './paperTestStimuli';
import type { PaperPrintWords } from './paperPrintWords';

type BlankFields = Pick<
  QuizQuestion,
  | 'id'
  | 'type'
  | 'correctAnswer'
  | 'blankType'
  | 'blankChoices'
  | 'wordBank'
  | 'wordBankReuse'
>;

export interface PaperBlankBank {
  title: string;
  words: string[];
}

const blankLetter = (i: number): string => String.fromCharCode(97 + i);

function steadyShuffle(words: readonly string[]): string[] {
  const sorted = [...words].sort();
  const rand = seededRandom(`bank\u0001${sorted.join('\u0001')}`);
  const out = [...sorted];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function banksOf(
  lists: readonly (readonly string[])[] | null,
  bank: readonly string[] | null,
  words: PaperPrintWords
): PaperBlankBank[] {
  if (lists) {
    if (lists.length === 0 || lists.some((l) => l.length === 0)) return [];
    return lists.map((choices, i) => ({
      title: words.blankChoices(lists.length > 1 ? blankLetter(i) : undefined),
      words: [...choices],
    }));
  }
  return bank?.length ? [{ title: words.wordBank, words: [...bank] }] : [];
}

export function paperBlankBanks(
  q: Omit<BlankFields, 'id'>,
  words: PaperPrintWords
): PaperBlankBank[] {
  const type = blankTypeOf(q);
  if (type === 'dropdown') return banksOf(dropdownChoices(q), null, words);
  if (type === 'drag')
    return banksOf(null, steadyShuffle(wordBankWords(q)), words);
  return [];
}

export function publicPaperBlankBanks(
  q: Pick<
    QuizPublicQuestion,
    'type' | 'blankType' | 'blankChoices' | 'wordBank'
  >,
  words: PaperPrintWords
): PaperBlankBank[] {
  if (q.type !== 'FIB') return [];
  if (q.blankType === 'dropdown')
    return banksOf(
      (q.blankChoices ?? []).map((b) => b.choices ?? []),
      null,
      words
    );
  if (q.blankType === 'drag') return banksOf(null, q.wordBank ?? [], words);
  return [];
}

const columnsFor = (n: number): 1 | 2 | 3 => (n >= 3 ? 3 : n === 2 ? 2 : 1);

export function paperBlankTestStimuli(
  banks: readonly PaperBlankBank[]
): PaperTestStimulus[] {
  return banks.map((b) => ({
    kind: 'word-bank',
    title: b.title,
    groups: [b.words],
    columns: columnsFor(b.words.length),
  }));
}

const BANK_ID_PREFIX = 'paper-blank:';

export const paperBlankStimulusId = (questionId: string, i: number): string =>
  `${BANK_ID_PREFIX}${questionId}:${i}`;

export const isPaperBlankStimulus = (s: Pick<QuizStimulus, 'id'>): boolean =>
  s.id.startsWith(BANK_ID_PREFIX);

export function withPaperBlankStimuli<
  T extends { questions: readonly QuizQuestion[]; stimuli?: QuizStimulus[] },
>(quiz: T, words: PaperPrintWords, options: { bubbles?: boolean } = {}): T {
  const added: QuizStimulus[] = [];
  const isBankId = (id: string) => id.startsWith(BANK_ID_PREFIX);
  const hadBanks = (quiz.stimuli ?? []).some(isPaperBlankStimulus);
  const questions = quiz.questions.map((raw) => {
    const q = hadBanks
      ? {
          ...raw,
          ...(raw.stimulusIds
            ? { stimulusIds: raw.stimulusIds.filter((id) => !isBankId(id)) }
            : {}),
          ...(raw.modifiedStimulusIds
            ? {
                modifiedStimulusIds: raw.modifiedStimulusIds.filter(
                  (id) => !isBankId(id)
                ),
              }
            : {}),
          ...(raw.modifiedLevel2?.stimulusIds
            ? {
                modifiedLevel2: {
                  ...raw.modifiedLevel2,
                  stimulusIds: raw.modifiedLevel2.stimulusIds.filter(
                    (id) => !isBankId(id)
                  ),
                },
              }
            : {}),
        }
      : raw;
    if (q.type !== 'FIB') return q;
    if (options.bubbles && printsBlankBubbles(q)) return q;
    const banks = paperBlankBanks(q, words);
    if (banks.length === 0) return q;
    const ids = banks.map((b, i) => {
      const id = paperBlankStimulusId(q.id, i);
      added.push({
        id,
        type: 'word-bank',
        url: '',
        label: b.title,
        tabLabel: b.title,
        text: b.words.map((w) => w.replace(/\s*\n\s*/g, ' ')).join('\n'),
        wordBankColumns: columnsFor(b.words.length),
        paperPlacement: 'question',
      });
      return id;
    });
    return {
      ...q,
      stimulusIds: [...(q.stimulusIds ?? []), ...ids],
      ...(q.modifiedStimulusIds
        ? { modifiedStimulusIds: [...q.modifiedStimulusIds, ...ids] }
        : {}),
      ...(q.modifiedLevel2?.stimulusIds
        ? {
            modifiedLevel2: {
              ...q.modifiedLevel2,
              stimulusIds: [...q.modifiedLevel2.stimulusIds, ...ids],
            },
          }
        : {}),
    };
  });
  if (added.length === 0 && !hadBanks) return quiz;
  return {
    ...quiz,
    questions,
    stimuli: [
      ...(quiz.stimuli ?? []).filter((s) => !isPaperBlankStimulus(s)),
      ...added,
    ],
  };
}

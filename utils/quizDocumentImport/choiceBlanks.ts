// Dropdown and drag blanks an import read, checked the same way the quiz editor checks them.
import { blankTypeProblem } from '@/utils/quizBlankTypes';
import { joinBlanks } from '@/utils/quizFibBlanks';
import type { ExtractedQuestion } from './types';

export type ChoiceBlankFields = Pick<
  ExtractedQuestion,
  'blankType' | 'blankChoices' | 'wordBank' | 'wordBankReuse'
>;

export const DROPDOWN_FALLBACK =
  'The dropdown choices could not be read. Students type the answers instead.';
export const WORD_BANK_FALLBACK =
  'The word bank could not be read. Students type the answers instead.';

// The Schoology inbox refuses longer lists, so these fall back to typed blanks instead.
const MAX_CHOICES = 50;
const MAX_BANK_WORDS = 200;
const MAX_WORD_CHARS = 500;
const tooLong = (words: readonly string[], max: number) =>
  words.length > max || words.some((w) => w.length > MAX_WORD_CHARS);

type Mapped = { fields: ChoiceBlankFields } | { warning: string };

/** Each blank's dropdown choices, or the typed-blank note when they can't grade the key. */
export function importedDropdown(
  answers: readonly string[],
  lists: readonly (readonly string[])[]
): Mapped {
  const blankChoices = answers.map((_, i) => ({
    choices: (lists[i] ?? []).map((c) => c.trim()),
  }));
  const problem = blankTypeProblem({
    type: 'FIB',
    correctAnswer: joinBlanks(answers),
    blankType: 'dropdown',
    blankChoices,
  });
  return problem ||
    blankChoices.length > MAX_CHOICES ||
    blankChoices.some(
      (b) => b.choices.some((c) => !c) || tooLong(b.choices, MAX_CHOICES)
    )
    ? { warning: DROPDOWN_FALLBACK }
    : { fields: { blankType: 'dropdown', blankChoices } };
}

/** The drag word bank, or the typed-blank note when it can't grade the key. */
export function importedWordBank(
  answers: readonly string[],
  bank: readonly string[],
  reuse: boolean
): Mapped {
  const wordBank = bank.map((w) => w.trim());
  const problem = blankTypeProblem({
    type: 'FIB',
    correctAnswer: joinBlanks(answers),
    blankType: 'drag',
    wordBank,
    wordBankReuse: reuse,
  });
  return problem ||
    wordBank.some((w) => !w) ||
    tooLong(wordBank, MAX_BANK_WORDS)
    ? { warning: WORD_BANK_FALLBACK }
    : {
        fields: {
          blankType: 'drag',
          wordBank,
          ...(reuse ? { wordBankReuse: true } : {}),
        },
      };
}

/** The editor's blank fields for an imported FIB question; typed blanks carry none. */
export function choiceBlankFields(q: ExtractedQuestion): ChoiceBlankFields {
  if (q.type !== 'FIB') return {};
  if (q.blankType === 'dropdown' && q.blankChoices?.length)
    return {
      blankType: 'dropdown',
      blankChoices: q.blankChoices.map((b) => ({ choices: [...b.choices] })),
    };
  if (q.blankType === 'drag' && q.wordBank?.length)
    return {
      blankType: 'drag',
      wordBank: [...q.wordBank],
      ...(q.wordBankReuse ? { wordBankReuse: true } : {}),
    };
  return {};
}

import type { QuizQuestion } from '@/types';
import {
  fibExtrasParts,
  fibLenientAccepts,
  type FibExtras,
} from '@/functions/src/shared/quizFibMatch';

export const FIB_BLANK_SEP = '\u001F';

const ACCEPTED_SEP = '\n';

type FibKey = Pick<QuizQuestion, 'type' | 'correctAnswer' | 'blankAlternates'>;

const FIB_BLANK_RE = /_{2,}/g;

export function countTextBlanks(text: string): number {
  return (text ?? '').match(FIB_BLANK_RE)?.length ?? 0;
}

export function isMultiBlank(q: Pick<QuizQuestion, 'type' | 'correctAnswer'>) {
  return q.type === 'FIB' && (q.correctAnswer ?? '').includes(FIB_BLANK_SEP);
}

export function splitBlanks(value: string): string[] {
  return (value ?? '').split(FIB_BLANK_SEP);
}

export function joinBlanks(parts: readonly string[]): string {
  return parts.map((p) => p.split(FIB_BLANK_SEP).join('')).join(FIB_BLANK_SEP);
}

export function fibBlankCount(q: Pick<QuizQuestion, 'type' | 'correctAnswer'>) {
  return isMultiBlank(q) ? splitBlanks(q.correctAnswer).length : 1;
}

export function fibBlankAccepted(q: FibKey): string[][] {
  const mains = splitBlanks(q.correctAnswer);
  return mains.map((main, i) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of [main, ...(q.blankAlternates?.[i]?.answers ?? [])]) {
      const a = raw.trim();
      if (!a || seen.has(a.toLowerCase())) continue;
      seen.add(a.toLowerCase());
      out.push(a);
    }
    return out;
  });
}

export function reshapeFibBlanks(
  q: Pick<
    QuizQuestion,
    'correctAnswer' | 'alternateAnswers' | 'blankAlternates'
  >,
  count: number
): Pick<
  QuizQuestion,
  'correctAnswer' | 'alternateAnswers' | 'blankAlternates'
> {
  const multi = q.correctAnswer.includes(FIB_BLANK_SEP);
  const mains = splitBlanks(q.correctAnswer);
  const alts = multi
    ? (q.blankAlternates ?? []).map((b) => b.answers)
    : [q.alternateAnswers ?? []];
  if (count < 2) {
    const first = alts[0] ?? [];
    return {
      correctAnswer: mains[0],
      alternateAnswers: first.length > 0 ? first : undefined,
      blankAlternates: undefined,
    };
  }
  const blankAlternates = Array.from({ length: count }, (_, i) => ({
    answers: alts[i] ?? [],
  }));
  return {
    correctAnswer: joinBlanks(
      Array.from({ length: count }, (_, i) => mains[i] ?? '')
    ),
    alternateAnswers: undefined,
    blankAlternates: blankAlternates.some((b) => b.answers.length > 0)
      ? blankAlternates
      : undefined,
  };
}

export function scoreFibBlanks(
  q: FibKey,
  given: string,
  normalize: (s: string) => string,
  extra: FibExtras = []
): { correct: number; total: number } {
  const accepted = fibBlankAccepted(q);
  const typed = splitBlanks(given);
  const parts = fibExtrasParts(extra);
  const blank = (list: readonly string[], i: number) =>
    list.map((e) => splitBlanks(e)[i] ?? '');
  let correct = 0;
  accepted.forEach((answers, i) => {
    const raw = typed[i] ?? '';
    const t = normalize(raw);
    if (t === '') return;
    const translated = blank(parts.answers, i);
    const exact = blank(parts.exact, i);
    const ok = parts.lenientLocale
      ? fibLenientAccepts(
          raw,
          answers,
          { ...parts, answers: translated, exact },
          normalize
        )
      : [...answers, ...translated, ...exact].some(
          (a) => a.trim() !== '' && normalize(a) === t
        );
    if (ok) correct++;
  });
  return { correct, total: accepted.length };
}

export function revealMultiBlank(q: FibKey): string {
  return fibBlankAccepted(q)
    .map((answers) => answers.join(ACCEPTED_SEP))
    .join(FIB_BLANK_SEP);
}

export function revealedBlanksMatch(
  revealed: string,
  given: string,
  normalize: (s: string) => string
): boolean {
  const keys = splitBlanks(revealed);
  const typed = splitBlanks(given);
  return keys.every((k, i) => {
    const t = normalize(typed[i] ?? '');
    return t !== '' && k.split(ACCEPTED_SEP).some((a) => normalize(a) === t);
  });
}

export function formatBlanks(
  value: string,
  formatOne: (part: string) => string = (p) => p
): string {
  return splitBlanks(value)
    .map((p) => (p.trim() ? formatOne(p) : '—'))
    .join(' · ');
}

export function cleanBlankAnswer(value: string): string {
  if (!value.includes(FIB_BLANK_SEP)) return value.trim();
  const parts = splitBlanks(value).map((p) => p.trim());
  return parts.some(Boolean) ? parts.join(FIB_BLANK_SEP) : '';
}

export function displayFibAnswer(raw: string): string {
  return raw.includes(FIB_BLANK_SEP) ? formatBlanks(raw) : raw;
}

export function fibKeyFromSheetCell(text: string, cell: string): string {
  const parts = cell.split('|').map((p) => p.trim());
  const blanks = countTextBlanks(text);
  return blanks >= 2 && parts.length === blanks && parts.every(Boolean)
    ? joinBlanks(parts)
    : cell;
}

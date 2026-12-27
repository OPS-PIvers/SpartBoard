import { matchQuestionOpening } from '@/utils/questionNumbering';
import { lineSegments, type DocLine, type SectionBreak } from '../types';

export const tidy = (s: string): string => s.replace(/\s+/g, ' ').trim();

export const comparable = (text: string): string =>
  text
    .toLowerCase()
    .replace(/(^|\s)[-−–](?=\.?\d)/g, '$1neg')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export const wordCount = (text: string): number =>
  text.split(' ').filter(Boolean).length;

export const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

export function numberOf(raw: string): number {
  return NUMBER_WORDS[raw.toLowerCase()] ?? Number(raw);
}

const ROMAN: Record<string, number> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
};

const SECTION_NAME =
  /^section (\d{1,2}|[ivx]{1,4})(?: ?([|:.\-–—]) ?(\S.{0,80}))?$/i;
const PART_NAME = /^part (\d{1,2}|[ivx]{1,4}) ?([|:.\-–—]) ?(\S.{0,80})$/i;
const REFLECTION = /\bself[ -]?(?:reflection|assessment)\b|\breflection\b/i;

export function sectionTitleOf(line: string): SectionBreak | null {
  const text = tidy(line);
  const m = SECTION_NAME.exec(text) ?? PART_NAME.exec(text);
  if (!m) return null;
  const title = m[3] ?? '';
  if (wordCount(title) > 10) return null;
  if (m[2] !== '|' && /[.?!;,]$/.test(title)) return null;
  const printed = /^\d/.test(m[1]) ? Number(m[1]) : ROMAN[m[1].toLowerCase()];
  if (!printed) return null;
  return { name: text, printed, ungraded: REFLECTION.test(title) };
}

const PLAIN_TITLE = /^[A-Z][^.?!:;,_]{2,60}$/;

export const isShortTitle = (line: DocLine | undefined): boolean => {
  const text = tidy(line?.text ?? '');
  return (
    PLAIN_TITLE.test(text) &&
    wordCount(text) <= 8 &&
    !matchQuestionOpening(text) &&
    !isOption(text) &&
    !partOpening(text)
  );
};

export const isReflection = (text: string): boolean => REFLECTION.test(text);

const DIRECTIONS = /^(?:directions|instructions) ?(?::|$) ?(.*)$/i;

export const directionsOf = (line: string): string | null =>
  DIRECTIONS.exec(tidy(line))?.[1] ?? null;

const STOP_WORD = /^STOP ?[.!]?$/;
const STOP_AND =
  /^stop(?: here)? ?[.!:,;–—-]? ?(?:and |please )?(?:wait|check in|raise your hand|do not (?:go on|continue|turn)|don[’']t (?:go on|continue|turn))\b[^?]{0,80}$/i;
const WAIT =
  /^(?:please )?wait (?:for|until) (?:your|the) teacher\b[^?]{0,80}$/i;

export const isStopLine = (line: string): boolean => {
  const text = tidy(line);
  return STOP_WORD.test(text) || STOP_AND.test(text) || WAIT.test(text);
};

const PART_OPENING = /^part ([a-d])(?: ?[:.)–—-] ?(.*))?$/i;

export function partOpening(
  line: string
): { letter: string; text: string } | null {
  const m = PART_OPENING.exec(tidy(line));
  return m ? { letter: m[1].toUpperCase(), text: m[2] ?? '' } : null;
}

const OPTION = /^\*? ?(?:\([a-h]\)|[a-h][.)])(?: |$)/i;

export const isOption = (line: string): boolean => OPTION.test(tidy(line));

const MARKED_ITEM =
  /^(?:_{1,40}|[•●▪■◦‣∙·*–—-]|[☐□❑❏◻▢○◯]|\(?[a-tA-T][.)]) ?(\S.*)$/;
const BLANK_ITEM = /^_{1,40} ?(\S.*)$/;

export const markedItem = (line: string): string | null =>
  MARKED_ITEM.exec(tidy(line))?.[1] ?? null;

export const blankItem = (line: string): string | null =>
  BLANK_ITEM.exec(tidy(line))?.[1] ?? null;

export const cellsOf = (line: DocLine): string[] =>
  lineSegments(line)
    .flatMap((s) => s.text.split(/\s{2,}|\|/))
    .map(tidy)
    .filter(Boolean);

const SELECT_COUNT =
  /\b(?:choose|select|pick|circle|mark|check) (?:the |any |exactly |only )?(two|three|four|five|[2-5]) (?:\([2-5]\) )?(?:correct |best |right )?(?:answers?|answer choices|choices|options|responses)\b/i;

export function selectCountOf(text: string): number | undefined {
  const m = SELECT_COUNT.exec(tidy(text));
  return m ? numberOf(m[1]) : undefined;
}

const READ_ALOUD =
  /(?:^|[.!:] )(?:please )?re-?read\b|(?:^|[.!:] )(?:please )?read\b/i;
const TO_TEACHER =
  /\b(?:aloud|out loud|fluently|orally|with fluency)\b[^.?!]{0,40}\b(?:to|for|with) (?:your|the) teacher\b|\b(?:to|for|with) (?:your|the) teacher\b[^.?!]{0,40}\b(?:aloud|out loud|fluently|orally|with fluency)\b/i;

export function isReadAloud(text: string): boolean {
  if (text.includes('?')) return false;
  return tidy(text)
    .split(/(?<=[.!:]) /)
    .some((s) => READ_ALOUD.test(s) && TO_TEACHER.test(s));
}

const GATE_NEED = /\b(?:must|need to|needs to|have to|only if|unless)\b/i;
const GATE_WAIVED =
  /\b(?:not|never|don[’']t|doesn[’']t|needn[’']t) (?:need|have|necessarily|required)\b|\bneedn[’']t\b|\bneed not\b|\bregardless\b|\beven (?:if|when)\b|\bwhether or not\b/i;
const GATE_CREDIT = /\b(?:credit|points?|score)\b/i;

export function isPartAGate(sentence: string): boolean {
  return (
    /\bpart a\b/i.test(sentence) &&
    /\bcorrect(?:ly)?\b/i.test(sentence) &&
    GATE_NEED.test(sentence) &&
    !GATE_WAIVED.test(sentence) &&
    GATE_CREDIT.test(sentence)
  );
}

export const sentencesOf = (text: string): string[] =>
  tidy(text)
    .split(/(?<=[.?!]) /)
    .filter(Boolean);

export function lastIndexWhere<T>(
  items: readonly T[],
  test: (item: T) => boolean
): number {
  for (let i = items.length - 1; i >= 0; i -= 1) if (test(items[i])) return i;
  return -1;
}

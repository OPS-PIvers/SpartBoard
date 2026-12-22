import type { QuizPassageBlock } from '@/types';
import { matchQuestionOpening } from '@/utils/questionNumbering';
import type { DocLine } from '../types';
import {
  directionsOf,
  isOption,
  isStopLine,
  partOpening,
  sectionTitleOf,
  tidy,
  wordCount,
} from './patterns';

export type FoundBlock = Extract<
  QuizPassageBlock,
  { kind: 'heading' | 'paragraph' }
>;

export interface FoundPassage {
  title?: string;
  byline?: string;
  blocks: FoundBlock[];
  start: number;
  end: number;
  range?: [number, number];
  cue?: string;
  imageIds: string[];
  uncertain?: boolean;
}

type Style = 'bare' | 'bracket' | 'dotted';

const STYLES: Record<Style, RegExp> = {
  bare: /^(\d{1,3}) ((?:[“"‘'¿¡(]|\*{1,3})?\p{Lu}.*)$/u,
  bracket: /^[[(](\d{1,3})[\])] ?(\S.*)$/,
  dotted: /^(\d{1,3})[.)] (\S.*)$/,
};
const ALONE = /^\d{1,3}$/;

const CUE =
  /\b(?:re-?)?read\b[^.?!]{0,80}\b(?:passage|poem|story|article|excerpt|text|paragraphs?|selection|letter|speech)\b/i;
const PARAGRAPH_MENTION = /\bparagraphs? \d{1,3}\b/i;
const READ_PARAGRAPH_LINE =
  /^(?:re-?)?read (?:again )?(?:the )?paragraphs? \d/i;
const TASK =
  /^(?:explain|describe|write|draw|compare|list|name|identify|circle|underline|solve|find|calculate|use|tell|give|define|choose|select|answer)\b/i;
const BYLINE = /^by [\p{L}“"].{0,60}$/iu;
const ENDS_SENTENCE = /[.!?…]["”’')\]]*$/;
const HAS_SENTENCE = /[.!?…]["”’')\]]*(?: |$)/;
const QUESTION_RANGE =
  /\b(?:questions?|items?|numbers?) (\d{1,3}) ?(?:-|–|—|to|through|and) ?(\d{1,3})\b/i;

const MIN_PARAGRAPHS = 3;
const MIN_LENGTH: Record<Style, number> = {
  bare: 60,
  bracket: 60,
  dotted: 120,
};
const CUE_REACH = 6;
const LINE_GAP = 1.7;
const MAX_LOOSE = 12;
const AFTER_PASSAGE =
  /^(?:now |then |next )?(?:answer|use|choose|select|circle|read|look|respond|write|complete|turn)\b|\bquestions?\b/i;

export const rangeIn = (text: string): [number, number] | undefined => {
  const m = QUESTION_RANGE.exec(tidy(text));
  return m && Number(m[2]) > Number(m[1])
    ? [Number(m[1]), Number(m[2])]
    : undefined;
};

const isHeadingText = (text: string): boolean =>
  /^["“‘']?[\p{Lu}\d]/u.test(text) &&
  wordCount(text) <= 10 &&
  text.length <= 80 &&
  !/[.,;:]["”’']?$/.test(text) &&
  !/_{2,}|:/.test(text);

const endsPassage = (text: string): boolean =>
  isStopLine(text) ||
  sectionTitleOf(text) !== null ||
  directionsOf(text) !== null ||
  partOpening(text) !== null ||
  isOption(text) ||
  READ_PARAGRAPH_LINE.test(text);

const gapBetween = (a: DocLine, b: DocLine): number | null =>
  a.page !== undefined &&
  a.page === b.page &&
  a.y !== undefined &&
  b.y !== undefined
    ? a.y - b.y
    : null;

interface Collected {
  blocks: FoundBlock[];
  end: number;
  imageIds: string[];
  count: number;
}

function collect(
  lines: readonly DocLine[],
  start: number,
  style: Style,
  newId: () => string
): Collected | null {
  const pattern = STYLES[style];
  const blocks: FoundBlock[] = [];
  const imageIds: string[] = [];
  let count = 0;
  let end = start;
  let previous: DocLine | null = null;
  let pitch = Infinity;
  let loose: { line: DocLine; at: number; text: string }[] = [];

  const append = (text: string): void => {
    const last = blocks[blocks.length - 1];
    last.text = tidy(`${last.text} ${text}`);
  };
  const settle = (nextIsParagraph: boolean): void => {
    loose.forEach(({ line, at, text }, i) => {
      const last = blocks[blocks.length - 1];
      const heading =
        nextIsParagraph &&
        i === loose.length - 1 &&
        isHeadingText(text) &&
        ENDS_SENTENCE.test(last.text);
      if (heading) blocks.push({ id: newId(), kind: 'heading', text });
      else append(text);
      end = at + 1;
      previous = line;
    });
    loose = [];
  };

  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    const text = tidy(line.text);
    if (!text) {
      if (line.imageIds) imageIds.push(...line.imageIds);
      continue;
    }
    const alone = ALONE.test(text) ? Number(text) : null;
    const m = pattern.exec(text);
    const n = alone ?? (m ? Number(m[1]) : null);
    if (n === count + 1 && (alone === null || style === 'bare')) {
      if (count > 0) settle(true);
      const follows =
        alone === null ? (m?.[2] ?? '') : tidy(lines[i + 1]?.text ?? '');
      if (!follows || (alone !== null && endsPassage(follows))) break;
      count += 1;
      blocks.push({ id: newId(), kind: 'paragraph', text: follows });
      if (alone !== null) i += 1;
      end = i + 1;
      previous = lines[i];
      if (line.imageIds) imageIds.push(...line.imageIds);
      continue;
    }
    if (count === 0) return null;
    if (alone !== null && line.page !== undefined) continue;
    if (endsPassage(text) || matchQuestionOpening(text)) break;
    if (line.page === undefined) {
      loose.push({ line, at: i, text });
      if (loose.length > MAX_LOOSE) break;
      continue;
    }
    const before = loose.at(-1)?.line ?? previous;
    const gap: number | null = before ? gapBetween(before, line) : null;
    if (gap !== null && gap > 0) {
      if (gap > pitch * LINE_GAP) {
        loose.push({ line, at: i, text });
        if (loose.length > MAX_LOOSE) break;
        continue;
      }
      pitch = Math.min(pitch, gap);
    }
    loose.push({ line, at: i, text });
    const lastText = blocks[blocks.length - 1].text;
    if (!(isHeadingText(text) && ENDS_SENTENCE.test(lastText))) settle(false);
  }
  if (loose.length > 0 && loose.length <= MAX_LOOSE) {
    const after = lines
      .slice(loose[loose.length - 1].at + 1)
      .find((l) => l.text.trim());
    const stop = loose.findIndex((l) => AFTER_PASSAGE.test(l.text));
    const next = after ? tidy(after.text) : '';
    if (matchQuestionOpening(next) || isStopLine(next)) {
      loose = stop === -1 ? loose : loose.slice(0, stop);
      settle(false);
    }
  }
  return { blocks, end, imageIds, count };
}

function isProse(
  found: Collected,
  style: Style,
  lines: readonly DocLine[],
  start: number
): boolean {
  const paragraphs = found.blocks.filter((b) => b.kind === 'paragraph');
  if (paragraphs.length < MIN_PARAGRAPHS) return false;
  const average =
    paragraphs.reduce((sum, p) => sum + p.text.length, 0) / paragraphs.length;
  if (average < MIN_LENGTH[style]) return false;
  if (
    paragraphs.some((p) => /_{3,}/.test(p.text)) ||
    paragraphs.filter((p) => HAS_SENTENCE.test(p.text)).length <
      paragraphs.length * 0.7
  ) {
    return false;
  }
  if (!couldBeQuestions(style, lines[start])) return true;
  if (paragraphs.some((p) => TASK.test(p.text) || p.text.endsWith('?'))) {
    return false;
  }
  const next = lines.slice(found.end).find((l) => l.text.trim());
  if (next && isOption(next.text)) return false;
  for (const line of lines.slice(found.end)) {
    if (sectionTitleOf(line.text)) return false;
    const opening = matchQuestionOpening(line.text);
    if (opening) return opening.number === 1;
  }
  return false;
}

const couldBeQuestions = (style: Style, first: DocLine): boolean =>
  style === 'dotted' || tidy(first.text).startsWith('(');

function headingAbove(
  lines: readonly DocLine[],
  start: number,
  floor: number
): { title?: string; byline?: string; heading?: string; start: number } {
  const above: { text: string; at: number }[] = [];
  for (let i = start - 1; i >= floor && above.length < 3; i -= 1) {
    const text = tidy(lines[i].text);
    if (!text) continue;
    if (endsPassage(text) || matchQuestionOpening(text) || CUE.test(text))
      break;
    if (!isHeadingText(text) && !BYLINE.test(text)) break;
    above.unshift({ text, at: i });
  }
  const by = above.findIndex((a) => BYLINE.test(a.text));
  if (by === -1) {
    const [title, heading] = above.slice(-2);
    return {
      ...(title ? { title: title.text } : {}),
      ...(heading ? { heading: heading.text } : {}),
      start: title?.at ?? start,
    };
  }
  const title = by > 0 ? above[by - 1] : undefined;
  const heading = above[by + 1];
  return {
    ...(title ? { title: title.text } : {}),
    byline: above[by].text,
    ...(heading ? { heading: heading.text } : {}),
    start: (title ?? above[by]).at,
  };
}

function cueAbove(
  lines: readonly DocLine[],
  start: number,
  floor: number
): { at: number; text: string; removable: boolean } | null {
  let seen = 0;
  for (let i = start - 1; i >= floor && seen < CUE_REACH; i -= 1) {
    const text = tidy(lines[i].text);
    if (!text) continue;
    if (CUE.test(text)) {
      return {
        at: i,
        text,
        removable:
          seen === 0 &&
          text.length <= 200 &&
          directionsOf(text) === null &&
          !matchQuestionOpening(text) &&
          !isOption(text) &&
          !sectionTitleOf(text),
      };
    }
    seen += 1;
  }
  return null;
}

export function findPassages(
  lines: readonly DocLine[],
  newId: () => string = () => crypto.randomUUID()
): FoundPassage[] {
  const out: FoundPassage[] = [];
  const mentioned = lines.some((l) => PARAGRAPH_MENTION.test(tidy(l.text)));
  let floor = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const text = tidy(lines[i].text);
    if (!text) continue;
    if (sectionTitleOf(text)) {
      floor = i;
      continue;
    }
    if (text !== '1' && !/^[[(]?1\b/.test(text)) continue;
    const style = (Object.keys(STYLES) as Style[]).find(
      (s) => STYLES[s].exec(text)?.[1] === '1' || (s === 'bare' && text === '1')
    );
    if (!style) continue;
    const found = collect(lines, i, style, newId);
    if (!found || !isProse(found, style, lines, i)) continue;
    const above = headingAbove(lines, i, floor);
    const cue = cueAbove(lines, above.start, floor);
    if (!cue && (style === 'dotted' || !mentioned)) continue;
    const range = cue ? rangeIn(cue.text) : undefined;
    out.push({
      ...(above.title ? { title: above.title } : {}),
      ...(above.byline ? { byline: above.byline } : {}),
      blocks: [
        ...(above.heading
          ? [
              {
                id: newId(),
                kind: 'heading' as const,
                text: above.heading,
              },
            ]
          : []),
        ...found.blocks,
      ],
      start: cue?.removable ? cue.at : above.start,
      end: found.end,
      ...(range ? { range } : {}),
      ...(cue?.removable ? { cue: cue.text } : {}),
      imageIds: found.imageIds,
      ...(couldBeQuestions(style, lines[i]) ? { uncertain: true } : {}),
    });
    floor = found.end;
    i = found.end - 1;
  }
  return out;
}

export const paragraphsOf = (passage: FoundPassage): string[] =>
  passage.blocks.filter((b) => b.kind === 'paragraph').map((b) => b.text);

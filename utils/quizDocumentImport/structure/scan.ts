import { matchQuestionOpening } from '@/utils/questionNumbering';
import type { DocLine, SectionBreak, TextMark } from '../types';
import { itemListIn, type ItemList } from './itemLists';
import {
  quotedCopyEnd,
  readParagraphIn,
  type ReadParagraph,
} from './paragraphRefs';
import {
  findPassages,
  paragraphsOf,
  rangeIn,
  type FoundPassage,
} from './passages';
import {
  directionsOf,
  isOption,
  isPartAGate,
  isReadAloud,
  isReflection,
  isShortTitle,
  isStopLine,
  lastIndexWhere,
  partOpening,
  sectionTitleOf,
  sentencesOf,
  tidy,
} from './patterns';

export interface ScannedSection {
  heading: SectionBreak;
  start: number;
  end: number;
  directions?: string;
  stopAfter?: boolean;
}

export interface ParagraphSpan {
  passage: number;
  from: number;
  to: number;
}

export interface ItemHint {
  item: number;
  section: number;
  passage?: number;
  list?: ItemList;
  readAloud?: string;
  parts: string[];
  needsPartA?: boolean;
  spans: Map<string, ParagraphSpan>;
  prefix?: string;
  marks: TextMark[];
  imageIds: string[];
}

export interface ReadAloudSection {
  section: number;
  text: string;
}

export interface ScannedTest {
  lines: DocLine[];
  sections: ScannedSection[];
  passages: FoundPassage[];
  hints: Map<number, ItemHint>;
  readAloudSections: ReadAloudSection[];
}

const DIRECTION_SENTENCE =
  /^(?:read|answer|choose|select|write|use|then|listen|complete|follow|look|circle|you will|for each|after)\b/i;
const DIRECTION_LINE_GAP = 22;
const TITLE_ONLY = /^(?:fluency|show what you know|grow what you know)\b/i;

const wrapsFrom = (previous: DocLine, line: DocLine): boolean =>
  line.page !== undefined &&
  line.page === previous.page &&
  previous.y !== undefined &&
  line.y !== undefined &&
  previous.y - line.y > 0 &&
  previous.y - line.y <= DIRECTION_LINE_GAP;

const nextFilled = (lines: readonly DocLine[], from: number): number => {
  for (let i = from; i < lines.length; i += 1) {
    if (lines[i].text.trim()) return i;
  }
  return lines.length;
};

function findSections(lines: readonly DocLine[]): {
  sections: ScannedSection[];
  repeats: number[];
} {
  const sections: ScannedSection[] = [];
  const repeats: number[] = [];
  let questions = 0;
  lines.forEach((line, i) => {
    const text = tidy(line.text);
    if (!text || repeats.includes(i)) return;
    const titled = sectionTitleOf(text);
    if (titled) {
      const open = sections.at(-1)?.heading;
      if (
        open?.printed === titled.printed &&
        open?.name.split(' ')[0].toLowerCase() ===
          titled.name.split(' ')[0].toLowerCase()
      ) {
        repeats.push(i);
        return;
      }
      const at = nextFilled(lines, i + 1);
      const subtitle = tidy(lines[at]?.text ?? '');
      const bare = /^\S+ \S+$/.test(titled.name);
      const split =
        bare &&
        isShortTitle(lines[at]) &&
        directionsOf(lines[nextFilled(lines, at + 1)]?.text ?? '') !== null;
      if (split) repeats.push(at);
      sections.push({
        heading: split
          ? {
              ...titled,
              name: `${titled.name}: ${subtitle}`,
              ungraded: isReflection(subtitle),
            }
          : titled,
        start: i,
        end: lines.length,
      });
      return;
    }
    if (matchQuestionOpening(text)) {
      questions += 1;
      return;
    }
    const next = lines[nextFilled(lines, i + 1)];
    if (
      isShortTitle(line) &&
      next &&
      directionsOf(next.text) !== null &&
      (sections.length > 0 || questions > 0 || TITLE_ONLY.test(text))
    ) {
      sections.push({
        heading: { name: text, ungraded: isReflection(text) },
        start: i,
        end: lines.length,
      });
    }
  });
  sections.forEach((s, i) => {
    s.end = sections[i + 1]?.start ?? lines.length;
  });
  return { sections, repeats };
}

function readDirections(
  lines: readonly DocLine[],
  section: ScannedSection,
  removed: Set<number>
): void {
  const parts: string[] = [];
  let open = false;
  let previous: DocLine | null = null;
  for (let i = section.start + 1; i < section.end; i += 1) {
    if (removed.has(i)) {
      if (parts.length > 0) break;
      continue;
    }
    const line = lines[i];
    const text = tidy(line.text);
    if (!text) continue;
    if (matchQuestionOpening(text) || isOption(text) || isStopLine(text)) break;
    const labelled = directionsOf(text);
    if (labelled !== null) {
      if (labelled) parts.push(labelled);
      open = true;
    } else if (!open) {
      break;
    } else if (isReadAloudOver(parts)) {
      break;
    } else if (parts.length === 0 || (previous && wrapsFrom(previous, line))) {
      parts.push(text);
    } else if (
      DIRECTION_SENTENCE.test(text) &&
      !readParagraphIn(text) &&
      !rangeIn(text)
    ) {
      parts.push(text);
    } else break;
    removed.add(i);
    previous = line;
  }
  const directions = tidy(parts.join(' '));
  if (directions) section.directions = directions;
}

function isReadAloudOnly(
  lines: readonly DocLine[],
  section: ScannedSection,
  passage: FoundPassage
): boolean {
  const outside = lines
    .slice(section.start + 1, section.end)
    .filter((_, i) => {
      const at = section.start + 1 + i;
      return at < passage.start || at >= passage.end;
    })
    .map((l) => l.text);
  return (
    !outside.some((t) => matchQuestionOpening(t)) &&
    isReadAloud([...outside, passage.cue ?? ''].join(' '))
  );
}

const isReadAloudOver = (parts: readonly string[]): boolean =>
  parts.length > 0 &&
  /[.!:]$/.test(parts[parts.length - 1]) &&
  isReadAloud(parts.join(' '));

function readStop(
  lines: readonly DocLine[],
  section: ScannedSection,
  hasNext: boolean,
  removed: Set<number>
): void {
  let found = false;
  for (let i = section.end - 1; i > section.start; i -= 1) {
    if (removed.has(i) || !lines[i].text.trim()) continue;
    if (!isStopLine(lines[i].text)) break;
    removed.add(i);
    found = true;
  }
  if (found && hasNext) section.stopAfter = true;
}

interface Block {
  open: number;
  end: number;
  section: number;
  item: number;
  text: string;
}

function findBlocks(
  lines: readonly DocLine[],
  sections: readonly ScannedSection[],
  removed: ReadonlySet<number>
): Block[] {
  const blocks: Block[] = [];
  let last = 0;
  let section = -1;
  const close = (at: number): void => {
    const open = blocks.at(-1);
    if (open && open.end > at) open.end = at;
  };
  const headings = new Map(sections.map((s, i) => [s.start, i]));
  lines.forEach((line, i) => {
    const heading = headings.get(i);
    if (heading !== undefined) {
      close(i);
      section = heading;
      last = 0;
      return;
    }
    if (removed.has(i)) return;
    const opening = matchQuestionOpening(line.text);
    if (!opening) return;
    if (opening.number <= last && opening.number !== 1) return;
    close(i);
    last = opening.number;
    blocks.push({
      open: i,
      end: lines.length,
      section,
      item: opening.number,
      text: opening.text,
    });
  });
  return blocks;
}

export function scanTest(
  source: readonly DocLine[],
  keyedCategories: ReadonlySet<string> = new Set(),
  newId?: () => string
): ScannedTest {
  const { sections, repeats } = findSections(source);
  const removed = new Set<number>(repeats);
  const passages = findPassages(source, newId).filter((p) => {
    const section =
      sections[lastIndexWhere(sections, (s) => s.start < p.start)];
    const end = section?.end ?? source.length;
    if (section && isReadAloudOnly(source, section, p)) return false;
    return (
      section === undefined ||
      sections.at(-1) !== section ||
      source
        .slice(p.end, end)
        .some((l) => matchQuestionOpening(l.text) !== null)
    );
  });
  passages.forEach((p) => {
    for (let i = p.start; i < p.end; i += 1) removed.add(i);
  });
  sections.forEach((s, i) => {
    readDirections(source, s, removed);
    readStop(source, s, i < sections.length - 1, removed);
  });
  for (const p of passages) {
    const section =
      sections[lastIndexWhere(sections, (s) => s.start < p.start)];
    if (p.cue && section && !section.directions) section.directions = p.cue;
  }

  const texts = new Map<number, string>();
  const textOf = (i: number): string => texts.get(i) ?? tidy(source[i].text);
  const blocks = findBlocks(source, sections, removed);
  const hints = new Map<number, ItemHint>(
    blocks.map((b) => [
      b.open,
      {
        item: b.item,
        section: b.section,
        parts: [],
        spans: new Map(),
        marks: [],
        imageIds: [],
      },
    ])
  );
  const hintOf = (block: Block): ItemHint => hints.get(block.open) as ItemHint;

  linkPassages(passages, blocks, sections, hintOf);

  const spanFor = (at: number, read: ReadParagraph): ParagraphSpan | null => {
    for (let i = passages.length - 1; i >= 0; i -= 1) {
      if (
        passages[i].start < at &&
        paragraphsOf(passages[i]).length >= read.to
      ) {
        return { passage: i, from: read.from, to: read.to };
      }
    }
    return null;
  };

  const dropQuotedCopy = (
    at: number,
    afterReference: number,
    end: number,
    span: ParagraphSpan
  ): void => {
    const kept: number[] = [];
    for (let i = at; i < end; i += 1) if (!removed.has(i)) kept.push(i);
    const printed = kept.map(textOf);
    const copyAfter = (start: number) =>
      quotedCopyEnd(passages[span.passage], span.from, span.to, printed, start);
    const inline = copyAfter(afterReference);
    const offset = inline ? afterReference : printed[0].length;
    const copy = inline ?? copyAfter(offset);
    if (!copy) return;
    const tail = printed[copy.line].slice(copy.at);
    if (copy.line === 0) {
      texts.set(at, tidy(`${printed[0].slice(0, offset)} ${tail}`));
      return;
    }
    texts.set(at, tidy(printed[0].slice(0, offset)));
    for (let n = 1; n <= copy.line; n += 1) {
      if (n === copy.line && tail.trim()) texts.set(kept[n], tidy(tail));
      else removed.add(kept[n]);
    }
  };

  const readSpans = (): void => {
    const blockAt = (i: number): number =>
      lastIndexWhere(blocks, (b) => b.open <= i && i < b.end);
    for (let i = 0; i < source.length; i += 1) {
      if (removed.has(i)) continue;
      const read = readParagraphIn(textOf(i));
      const span = read && spanFor(i, read);
      if (!read || !span) continue;
      const own = blockAt(i);
      const block = blocks[own];
      const end =
        block?.end ?? blocks.find((b) => b.open > i)?.open ?? source.length;
      dropQuotedCopy(i, read.end, end, span);
      let after = i + 1;
      while (after < end && (removed.has(after) || !source[after].text.trim()))
        after += 1;
      const standsAlone =
        read.start === 0 && block?.open !== i && !partOpening(textOf(i));
      const following = blocks[own + 1];
      if (
        standsAlone &&
        following &&
        following.section === (block?.section ?? following.section) &&
        after >= following.open
      ) {
        const range = rangeIn(textOf(i));
        for (const b of blocks.slice(own + 1)) {
          if (b.section !== following.section) break;
          if (range ? b.item < range[0] || b.item > range[1] : b !== following)
            continue;
          const hint = hintOf(b);
          hint.spans.set('', span);
          hint.prefix = tidy(textOf(i).slice(0, read.end));
        }
        removed.add(i);
        if (block) block.end = Math.min(block.end, i);
        continue;
      }
      if (!block) continue;
      let part = '';
      for (let n = block.open; n <= i; n += 1) {
        const opening = matchQuestionOpening(source[n].text);
        const letter = partOpening(
          n === block.open ? (opening?.text ?? '') : source[n].text
        )?.letter;
        if (letter) part = letter;
      }
      hintOf(block).spans.set(part, span);
    }
  };
  readSpans();

  const replaceBody = (block: Block, stem: string): void => {
    texts.set(block.open, `${block.item}. ${stem}`);
    for (let i = block.open + 1; i < block.end; i += 1) removed.add(i);
  };

  for (const block of blocks) {
    const hint = hintOf(block);
    const opened = matchQuestionOpening(textOf(block.open))?.text ?? block.text;
    const body: number[] = [];
    for (let i = block.open + 1; i < block.end; i += 1) {
      if (!removed.has(i)) body.push(i);
    }
    const bodyLines = body.map((i) => ({
      ...source[i],
      ...(texts.has(i) ? { text: textOf(i), segments: undefined } : {}),
    }));
    for (const text of [opened, ...bodyLines.map((l) => l.text)]) {
      const letter = partOpening(text)?.letter;
      if (letter && !hint.parts.includes(letter)) hint.parts.push(letter);
    }
    const stem = [source[block.open], ...body.map((i) => source[i])];
    const firstOption = stem.findIndex((l) => isOption(l.text));
    hint.marks = stem
      .slice(0, firstOption === -1 ? undefined : firstOption)
      .flatMap((l) => l.marks ?? []);
    if (hint.parts.length > 1) {
      hint.marks = stem
        .filter((l) => !isOption(l.text))
        .flatMap((l) => l.marks ?? []);
      hint.needsPartA = sentencesOf(
        [opened, ...bodyLines.map((l) => l.text)].join(' ')
      ).some(isPartAGate);
      continue;
    }
    const list = itemListIn(opened, bodyLines, keyedCategories);
    if (list) {
      hint.list = list;
      hint.imageIds.push(...bodyLines.flatMap((l) => l.imageIds ?? []));
      replaceBody(block, list.stem);
      continue;
    }
    const instructions = tidy([opened, bodyLines[0]?.text ?? ''].join(' '));
    if (
      isReadAloud(instructions) &&
      !bodyLines.some(
        (l) => isOption(l.text) || l.text.includes('?') || l.tableRow
      )
    ) {
      hint.readAloud = paragraphText([
        { ...source[block.open], text: opened },
        ...bodyLines,
      ]);
      hint.imageIds.push(...bodyLines.flatMap((l) => l.imageIds ?? []));
      replaceBody(block, tidy(opened));
    }
  }

  const readAloudSections = readAloudIn(source, sections, blocks, removed);

  const lines: DocLine[] = [];
  const headings = new Map(sections.map((s) => [s.start, s.heading]));
  source.forEach((line, i) => {
    const heading = headings.get(i);
    if (heading) {
      lines.push({ text: '', sectionBreak: heading });
      if (line.imageIds) lines.push({ text: '', imageIds: line.imageIds });
      return;
    }
    if (removed.has(i)) {
      const inPassage = passages.some((p) => i >= p.start && i < p.end);
      const inItem = blocks.some(
        (b) =>
          i > b.open &&
          i < b.end &&
          (hintOf(b).list !== undefined || hintOf(b).readAloud !== undefined)
      );
      if (line.imageIds && !inPassage && !inItem) {
        lines.push({ text: '', imageIds: line.imageIds });
      }
      return;
    }
    const { segments, ...rest } = line;
    lines.push({
      ...rest,
      ...(texts.has(i) ? { text: textOf(i) } : segments ? { segments } : {}),
      ...(hints.has(i) ? { anchor: i } : {}),
    });
  });
  return { lines, sections, passages, hints, readAloudSections };
}

function paragraphText(lines: readonly DocLine[]): string {
  const out: string[] = [];
  lines.forEach((line, i) => {
    const text = tidy(line.text);
    if (!text) return;
    const before = lines[i - 1];
    if (out.length > 0 && before && wrapsFrom(before, line)) {
      out[out.length - 1] = `${out[out.length - 1]} ${text}`;
    } else out.push(text);
  });
  return out.join('\n\n');
}

function linkPassages(
  passages: readonly FoundPassage[],
  blocks: readonly Block[],
  sections: readonly ScannedSection[],
  hintOf: (block: Block) => ItemHint
): void {
  passages.forEach((passage, n) => {
    const home = lastIndexWhere(sections, (s) => s.start < passage.start);
    const until = passages[n + 1]?.start ?? Infinity;
    const later = blocks.filter((b) => b.open >= passage.end && b.open < until);
    const own = later.filter((b) => b.section === home);
    const pool =
      own.length > 0
        ? own
        : later.filter((b) => b.section === later[0]?.section);
    const range = passage.range;
    const ranged = range
      ? pool.filter((b) => b.item >= range[0] && b.item <= range[1])
      : pool;
    for (const block of ranged.length > 0 ? ranged : pool) {
      hintOf(block).passage = n;
    }
  });
}

function readAloudIn(
  lines: readonly DocLine[],
  sections: ScannedSection[],
  blocks: readonly Block[],
  removed: Set<number>
): ReadAloudSection[] {
  return sections.flatMap((section, index) => {
    if (blocks.some((b) => b.section === index)) return [];
    const rest: number[] = [];
    for (let i = section.start + 1; i < section.end; i += 1) {
      if (!removed.has(i)) rest.push(i);
    }
    const first = lines[rest[0]];
    const instructions = section.directions ?? (first ? tidy(first.text) : '');
    if (!isReadAloud(instructions)) return [];
    const body = paragraphText(rest.map((i) => lines[i]));
    rest.forEach((i) => removed.add(i));
    const text = section.directions
      ? [section.directions, body].filter(Boolean).join('\n\n')
      : body;
    delete section.directions;
    return [{ section: index, text }];
  });
}

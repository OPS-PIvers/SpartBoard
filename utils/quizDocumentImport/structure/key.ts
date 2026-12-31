import {
  joinCategorizeAnswer,
  parseCategorizeAnswer,
} from '@/functions/src/shared/quizCategorize';
import { matchQuestionOpening } from '@/utils/questionNumbering';
import { MAX_SECTION_AWARD } from '@/utils/quizSectionScoring';
import { isHeading, type KeySource } from '../answerKey';
import { matchItemOrder, numberedItems } from '../itemOrder';
import { readKeyItems } from '../keyForms';
import { mergeAnswerKey } from '../mergeKey';
import { linkParts } from './apply';
import type {
  DocLine,
  ExtractedQuestion,
  ExtractedQuiz,
  ReaderOptions,
} from '../types';
import {
  comparable,
  isOption,
  isPartAGate,
  numberOf,
  partOpening,
  sectionTitleOf,
  sentencesOf,
  tidy,
  wordCount,
} from './patterns';

const GUIDE_HEADING =
  /^(?:.{0,60} )?(?:answer key|scoring guide|assessment guide)(?: .{0,40})?$/i;
const POINTS = /\b(\d{1,2}) ?(?:points?|pts?)\b/i;
const POINTS_ALONE = /^(?:worth )?(\d{1,2}) ?(?:points?|pts?)( each)?\.?$/i;
const POINTS_BRACKETED =
  /[([](?:worth )?(\d{1,2}) ?(?:points?|pts?)( each)?[)\]]/i;
const POINTS_AFTER_LETTERS =
  /^((?:part [a-d] ?[:.)–—-] ?)?\(?[a-f](?: ?(?:,|;|&|and) ?(?:and )?[a-f]\b)*[.):]?[,;:–—-]?) ?(\d{1,2}) ?(?:points?|pts?)( each)?\b\.?/i;
const POINTS_LAST = /(?:[;:–—|]|\s-) ?(\d{1,2}) ?(?:points?|pts?)( each)?\.?$/i;
const POINT_MARK = /\uE000(\d{1,3})\uE001/;
const ASKS_ABOUT_POINTS = /\b(?:points?|pts)\b/i;
const NO_CHOICES = /^No answer choices were found/;
const LADDER = /award points as follows ?:?/i;
const RUNG =
  /\b(\d{1,2}) ?(?:\/|of|out of) ?(\d{1,2})(?: correct)? ?(?:=|:|–|—|-) ?(\d{1,2})\b(?: ?(?:points?|pts?)\b)?(?! ?\/)/gi;
const AWARD_ALL =
  /\baward (?:all students )?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten) points?(?: (?:to|for) (?:all|every|each) students?)?\b(?! (?:who|that|whose|with|if))/i;
const TO_ALL = /\ball students\b|\b(?:every|each) student\b/i;
const TOTAL =
  /^(.{0,50}?)\btotal(?: points?)?(?: possible)? ?[:=]? ?(\d{1,3})(?: ?(?:points?|pts?))?$/i;
const OVERALL = /^(?:(?:assessment|test|quiz|overall|grand) ?)?$/i;
const LETTERS =
  /^\(?([a-f](?: ?(?:,|;|&|and) ?(?:and )?[a-f]\b)*)\)?(?=$|[.):]|[,;] ?[^a-f\s]| \(| [A-Z]+\.\d)/i;
const LABEL = /^(?:correct )?answers? ?[:=] ?/i;
const VARIES = /\banswers? (?:will|may|can) vary\b/i;
const NAMED_LIST = /(?:^|[.;] ?|\s)([\p{Lu}][\p{L}’' -]{1,40}): ?\S/gu;

const note = (q: ExtractedQuestion, text: string): ExtractedQuestion => ({
  ...q,
  warnings: [...q.warnings, text],
});

const cap = (text: string): string => text.toUpperCase();

interface KeyEntry {
  section: number;
  item: number;
  part?: string;
  text: string;
}

interface KeySection {
  printed?: number;
  name: string;
  text: string[];
}

export interface PrintedKey {
  sections: KeySection[];
  entries: KeyEntry[];
  overall?: { points: number; section: number };
}

export function splitKeyLines(
  lines: readonly DocLine[]
): { test: DocLine[]; key: DocLine[] } | null {
  const isTitle = (line: DocLine): boolean => {
    const text = tidy(line.text);
    return (
      !matchQuestionOpening(text) &&
      !text.endsWith('?') &&
      wordCount(text) <= 10 &&
      (isHeading(text) || GUIDE_HEADING.test(text))
    );
  };
  const at = lines.findIndex(
    (l, i) =>
      isTitle(l) &&
      lines.slice(0, i).some((b) => matchQuestionOpening(b.text) !== null)
  );
  if (at === -1) return null;
  const key = lines.slice(at + 1);
  return printsOptions(key) ? null : { test: lines.slice(0, at), key };
}

function printsOptions(key: readonly DocLine[]): boolean {
  let run = 0;
  return key.some((line) => {
    run = isOption(line.text) ? run + 1 : 0;
    return run >= 3;
  });
}

export function hasPrintedRules(key: readonly DocLine[]): boolean {
  if (printsOptions(key)) return false;
  const texts = key.map((l) => tidy(l.text));
  return (
    texts.some((t) => /\b\d{1,2} ?points?\b/i.test(t) || LADDER.test(t)) ||
    sentencesOf(texts.join(' ')).some(isPartAGate)
  );
}

export const hasPartAnswers = (key: readonly DocLine[]): boolean =>
  key.some((l) => {
    const text = tidy(l.text);
    return partOpening(itemOf(text)?.rest ?? text) !== null;
  });

export function keyedCategoryNames(key: readonly DocLine[]): Set<string> {
  const names = new Set<string>();
  for (const m of tidy(key.map((l) => l.text).join(' ')).matchAll(NAMED_LIST)) {
    names.add(comparable(m[1]));
  }
  return names;
}

const itemOf = (text: string): { item: number; rest: string } | null => {
  const named = /^item (\d{1,3})\b ?[:.)]? ?(.*)$/i.exec(text);
  if (named) return { item: Number(named[1]), rest: named[2] };
  const opening = matchQuestionOpening(text);
  return opening ? { item: opening.number, rest: opening.text } : null;
};

export function readPrintedKey(
  key: readonly DocLine[],
  quiz: ExtractedQuiz
): PrintedKey {
  const out: PrintedKey = {
    sections: [{ name: '', text: [] }],
    entries: [],
  };
  const names = new Map(
    quiz.questions.flatMap((q) => {
      const name = q.ref?.sectionName;
      return name ? [[comparable(name), q.ref?.sectionNumber] as const] : [];
    })
  );
  let last = 0;
  let open: KeyEntry | null = null;
  const orders = (item: number): string[] => {
    const at = questionsAt(quiz.questions, out, {
      section: out.sections.length - 1,
      item,
      text: '',
    });
    const q = quiz.questions[at[0]];
    return q?.type === 'Ordering'
      ? q.options.map((o) => comparable(o.text))
      : [];
  };
  for (const line of key) {
    const text = tidy(line.text);
    if (!text) continue;
    const titled = sectionTitleOf(text);
    if (titled || names.has(comparable(text))) {
      out.sections.push({
        name: titled?.name ?? text,
        ...(titled?.printed ? { printed: titled.printed } : {}),
        text: [],
      });
      open = null;
      last = 0;
      continue;
    }
    const opening = itemOf(text);
    const opensItem =
      opening !== null &&
      opening.item > last &&
      quiz.questions.some((q) => q.ref?.item === opening.item);
    const total = opensItem ? null : TOTAL.exec(text);
    if (total) {
      const label = tidy(total[1]);
      if (OVERALL.test(label)) {
        out.overall = {
          points: Number(total[2]),
          section: out.sections.length - 1,
        };
      }
      out.sections[out.sections.length - 1].text.push(text);
      continue;
    }
    if (opening) {
      const inOrder: boolean =
        open !== null &&
        orders(open.item).some(
          (o) => o && comparable(opening.rest).startsWith(o)
        );
      if (!inOrder && opensItem) {
        last = opening.item;
        open = {
          section: out.sections.length - 1,
          item: opening.item,
          text: opening.rest,
        };
        out.entries.push(open);
        continue;
      }
    }
    if (open) open.text = `${open.text}\n${text}`;
    else out.sections[out.sections.length - 1].text.push(text);
  }
  return out;
}

function questionsAt(
  questions: readonly ExtractedQuestion[],
  key: Pick<PrintedKey, 'sections'>,
  entry: KeyEntry
): number[] {
  const section = key.sections[entry.section];
  const matches = (ref: ExtractedQuestion['ref']): boolean =>
    ref?.item === entry.item && (!entry.part || ref.part === entry.part);
  const inSection = questions.flatMap((q, i) =>
    matches(q.ref) && sameSection(q, section) ? [i] : []
  );
  if (inSection.length > 0) return inSection;
  const anywhere = questions.flatMap((q, i) => (matches(q.ref) ? [i] : []));
  const sections = new Set(anywhere.map((i) => questions[i].ref?.section));
  return sections.size === 1 ? anywhere : [];
}

const sameSection = (q: ExtractedQuestion, section: KeySection): boolean =>
  section.printed !== undefined
    ? q.ref?.sectionNumber === section.printed
    : section.name !== '' &&
      comparable(q.ref?.sectionName ?? '') === comparable(section.name);

export function withMatchingCount(q: ExtractedQuestion): ExtractedQuestion {
  if (q.selectCount === undefined) return q;
  const right = q.correctAnswer.split('|').filter((a) => a.trim()).length;
  if (right === 0 || right === q.selectCount) return q;
  const { selectCount, ...rest } = q;
  return note(
    rest,
    `The question asks for ${selectCount} answers, but the key gives ${right}.`
  );
}

interface Rung {
  right: number;
  of: number;
  points: number;
}

function ladderIn(text: string): Rung[] {
  const rungs = [...text.matchAll(RUNG)].map((m) => ({
    right: Number(m[1]),
    of: Number(m[2]),
    points: Number(m[3]),
  }));
  const same = rungs.every((r) => r.of === rungs[0].of && r.right <= r.of);
  return same &&
    (rungs.length >= 2 || (rungs.length === 1 && LADDER.test(text)))
    ? rungs
    : [];
}

const isEven = (rungs: readonly Rung[]): boolean => {
  const top = rungs.find((r) => r.right === r.of)?.points;
  return (
    top !== undefined &&
    rungs.every((r) => Math.abs((r.right / r.of) * top - r.points) < 0.01)
  );
};

const escaped = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function categoryStarts(
  categories: readonly string[],
  text: string
): { name: string; at: number; end: number }[] {
  let left = text;
  return [...categories]
    .sort((a, b) => b.length - a.length)
    .map((name) => {
      const found = new RegExp(
        `(?<![\\p{L}\\p{N}])${escaped(name)} ?:`,
        'iu'
      ).exec(left);
      if (!found) return { name, at: -1, end: -1 };
      const end = found.index + found[0].length;
      left = `${left.slice(0, found.index)}${' '.repeat(found[0].length)}${left.slice(end)}`;
      return { name, at: found.index, end };
    })
    .sort((a, b) => a.at - b.at);
}

export const hasKeyedAnswer = (q: ExtractedQuestion): boolean =>
  q.type === 'Categorize'
    ? parseCategorizeAnswer(q.correctAnswer).some((p) => p.category)
    : q.correctAnswer.trim() !== '';

function fillCategories(
  q: ExtractedQuestion,
  text: string
): ExtractedQuestion | null {
  const categories = q.categories ?? [];
  const starts = categoryStarts(categories, text);
  if (starts.length === 0 || starts.some((s) => s.at === -1)) return null;
  const cards = parseCategorizeAnswer(q.correctAnswer).map((p) => p.card);
  const lists = starts.map((s, i) => {
    const list = tidy(text.slice(s.end, starts[i + 1]?.at ?? text.length));
    const letters = /^[A-T](?: ?(?:,|and|&) ?[A-T]){0,20}\.?$/.test(list)
      ? new Set(
          (list.match(/\b[A-T]\b/g) ?? []).map((l) => l.charCodeAt(0) - 65)
        )
      : null;
    return { name: s.name, letters, words: ` ${comparable(list)} ` };
  });
  const byLength = cards
    .map((card, index) => ({ card, index }))
    .sort((a, b) => b.card.length - a.card.length);
  const placed = new Map<string, string>();
  for (const { card, index } of byLength) {
    const words = ` ${comparable(card)} `;
    const homes = lists.filter(
      (l) => l.letters?.has(index) ?? l.words.includes(words)
    );
    if (homes.length !== 1) continue;
    placed.set(card, homes[0].name);
    if (!homes[0].letters) homes[0].words = homes[0].words.replace(words, ' ');
  }
  if (placed.size === 0) return null;
  const missing = cards.filter((c) => !placed.has(c));
  const filled = {
    ...q,
    correctAnswer: joinCategorizeAnswer(
      cards.map((card) => ({ card, category: placed.get(card) ?? '' }))
    ),
  };
  return missing.length === 0
    ? filled
    : note(
        filled,
        `The answer key doesn’t place ${missing.length === 1 ? 'this card' : 'these cards'}: ${missing.join(', ')}.`
      );
}

function orderFrom(q: ExtractedQuestion, text: string): string | null {
  const items = q.options.map((o) => o.text);
  const numbers = /^\d{1,2}(?:(?:, ?| )\d{1,2})+\.?$/.test(tidy(text))
    ? (text.match(/\d{1,2}/g) ?? []).map(Number)
    : null;
  if (numbers) {
    const isWhole =
      numbers.length === items.length &&
      new Set(numbers).size === items.length &&
      numbers.every((n) => n >= 1 && n <= items.length);
    if (!isWhole) return null;
    return items
      .map((item, i) => ({ item, n: numbers[i] }))
      .sort((a, b) => a.n - b.n)
      .map((e) => e.item)
      .join('|');
  }
  if (items.some((item) => !comparable(item))) return null;
  const numbered = numberedItems(tidy(text));
  const ordered = numbered && matchItemOrder(items, numbered);
  if (ordered) return ordered.join('|');
  let words = ` ${comparable(text)} `;
  const found: { item: string; at: number }[] = [];
  const longestFirst = items
    .map((item) => ({ item, want: ` ${comparable(item)} ` }))
    .sort((a, b) => b.want.length - a.want.length);
  for (const { item, want } of longestFirst) {
    const at = words.indexOf(want);
    if (at === -1) return null;
    found.push({ item, at });
    words = words.replace(want, ` ${'_'.repeat(want.length - 2)} `);
  }
  return found.length > 0
    ? found
        .sort((a, b) => a.at - b.at)
        .map((f) => f.item)
        .join('|')
    : null;
}

function answerQuestion(
  q: ExtractedQuestion,
  text: string,
  source: KeySource,
  options: ReaderOptions
): { question: ExtractedQuestion; answered: boolean; conflict: boolean } {
  const same = { question: q, answered: false, conflict: false };
  const answer = tidy(text.replace(LADDER, ' ')).replace(LABEL, '');
  if (!answer) return same;
  if (q.type === 'Categorize') {
    const filled = fillCategories(q, answer);
    return filled
      ? { question: filled, answered: true, conflict: false }
      : same;
  }
  if (q.type === 'Ordering') {
    const order = orderFrom(q, answer.replace(/^[:;,.] ?/, ''));
    return order
      ? {
          question: { ...q, correctAnswer: order },
          answered: true,
          conflict: Boolean(q.correctAnswer) && q.correctAnswer !== order,
        }
      : same;
  }
  if (q.teacherScored) return same;
  const letters = LETTERS.exec(answer);
  const plain = letters
    ? (letters[1].match(/\b[a-f]\b/gi) ?? []).map(cap).join(', ')
    : answer;
  if (!letters && VARIES.test(answer)) return same;
  const before = q.correctAnswer.trim();
  const open =
    source === 'document' && q.type === 'free-response'
      ? { ...q, warnings: q.warnings.filter((w) => !NO_CHOICES.test(w)) }
      : q;
  const merged = mergeAnswerKey(
    { title: '', questions: [open], images: [], warnings: [] },
    [
      {
        item: q.ref?.item ?? q.number,
        ...(q.ref?.part ? { part: q.ref.part } : {}),
        answer: plain,
        written: q.type === 'free-response' && !letters,
      },
    ],
    source,
    options
  ).questions[0];
  const question =
    open !== q && merged.type === 'free-response'
      ? {
          ...merged,
          warnings: [
            ...q.warnings,
            ...merged.warnings.slice(open.warnings.length),
          ],
        }
      : merged;
  return {
    question,
    answered: hasKeyedAnswer(question),
    conflict: Boolean(before) && question.correctAnswer.trim() !== before,
  };
}

function withLadder(
  q: ExtractedQuestion,
  rungs: readonly Rung[]
): ExtractedQuestion {
  if (rungs.length === 0) return q;
  if (!isEven(rungs)) {
    return note(
      q,
      'The answer key’s partial points aren’t even, so partial credit is off for this question.'
    );
  }
  if (q.type === 'Ordering') {
    return { ...q, allowPartialCredit: true, orderingCredit: 'position' };
  }
  return q.type === 'MA' || q.type === 'Categorize' || q.type === 'Matching'
    ? { ...q, allowPartialCredit: true }
    : q;
}

function splitParts(text: string): { part?: string; text: string }[] {
  const pieces: { part?: string; text: string }[] = [{ text: '' }];
  const lines = text.replace(/(\S) (?=Part [A-D] ?:)/g, '$1\n').split('\n');
  for (const line of lines) {
    const part = partOpening(line);
    if (part) pieces.push({ part: part.letter, text: part.text });
    else {
      const last = pieces[pieces.length - 1];
      last.text = tidy(`${last.text} ${line}`);
    }
  }
  return pieces;
}

const GATE_START =
  /\b(?:the )?(?:students?|you)\b[^.]{0,30}\b(?:must|need|have)\b/i;

const GATE_WORD = /\b(?:must|only if|unless)\b/i;

function withoutGate(text: string): string {
  const chunks = text
    .split('\n')
    .flatMap((l) => l.split(/(?<=[.?!]) /).map((s, i) => (i ? ` ${s}` : s)));
  const out: string[] = [];
  for (let i = 0; i < chunks.length; i += 1) {
    let end = i;
    while (end < chunks.length - 1 && end < i + 3 && !/[.!]$/.test(chunks[end]))
      end += 1;
    const sentence = tidy(chunks.slice(i, end + 1).join(' '));
    const chunk = chunks[i];
    const start = GATE_START.exec(chunk);
    if (isPartAGate(sentence) && (start || GATE_WORD.test(chunk))) {
      const before = start ? tidy(chunk.slice(0, start.index)) : '';
      if (partOpening(before) || LETTERS.test(before)) out.push(before);
      i = end;
    } else out.push(chunks[i]);
  }
  return out.join('\n');
}

const pointsIn = (text: string): number | undefined => {
  const m = POINT_MARK.exec(text);
  return m ? Number(m[1]) : undefined;
};

const lettersIn = (text: string): number => {
  const answer = LETTERS.exec(
    tidy(text.replace(/^part [a-d] ?[:.)–—-]? ?/i, '')).replace(LABEL, '')
  );
  return answer ? (answer[1].match(/\b[a-f]\b/gi) ?? []).length : 1;
};

function markPoints(text: string, asksAboutPoints: boolean): string {
  const lines = text.split('\n');
  const mark = (line: string, points: string, each?: string): string =>
    `\uE000${Number(points) * (each ? Math.max(1, lettersIn(line)) : 1)}\uE001`;
  return lines
    .map((raw) => {
      const line = tidy(raw);
      const alone = POINTS_ALONE.exec(line);
      if (alone) {
        const isAnswer = asksAboutPoints && lines.length === 1;
        return isAnswer ? line : mark(lines[0], alone[1], alone[2]);
      }
      const lettered = POINTS_AFTER_LETTERS.exec(line);
      if (lettered) {
        return `${lettered[1]} ${mark(line, lettered[2], lettered[3])}${line.slice(lettered[0].length)}`;
      }
      const other = POINTS_BRACKETED.exec(line) ?? POINTS_LAST.exec(line);
      if (!other) return line;
      return `${line.slice(0, other.index)} ${mark(line, other[1], other[2])} ${line.slice(other.index + other[0].length)}`;
    })
    .join('\n');
}

const withoutPoints = (text: string): string =>
  tidy(
    text.replace(RUNG, ' ').replace(new RegExp(POINT_MARK, 'g'), ' ')
  ).replace(/[ ,;:]{1,40}$/, '');

const rulesOf = (q: ExtractedQuestion): Partial<ExtractedQuestion> => ({
  ...(q.points === undefined ? {} : { points: q.points }),
  ...(q.allowPartialCredit === undefined
    ? {}
    : { allowPartialCredit: q.allowPartialCredit }),
  ...(q.orderingCredit === undefined
    ? {}
    : { orderingCredit: q.orderingCredit }),
});

export function applyPrintedKey(
  quiz: ExtractedQuiz,
  lines: readonly DocLine[],
  source: KeySource,
  options: ReaderOptions
): ExtractedQuiz | null {
  const key = readPrintedKey(lines, quiz);
  const listed = mergeAnswerKey(
    { ...quiz, warnings: [] },
    readKeyItems(lines, options),
    source,
    options
  ).questions;
  let questions = [...quiz.questions];
  const answered = new Set<number>();
  const settled = new Set<number>();
  const unmatched: string[] = [];
  const gatedGroups = new Set<string>();
  const warnings = [...quiz.warnings];
  let overall = key.overall;
  let conflicts = 0;
  let entries = 0;

  for (const entry of key.entries) {
    const targets = questionsAt(questions, key, entry);
    if (targets.length === 0) {
      unmatched.push(String(entry.item));
      entries += 1;
      continue;
    }
    targets.forEach((t) => settled.add(t));
    const asksAboutPoints = targets.some((t) =>
      ASKS_ABOUT_POINTS.test(questions[t].text.replace(/\([^)]*\)/g, ' '))
    );
    const text = markPoints(entry.text, asksAboutPoints);
    const joined = tidy(text);
    if (sentencesOf(joined).some(isPartAGate)) {
      const group = questions[targets[0]].partGroup;
      if (group) gatedGroups.add(group);
    }
    const pieces = splitParts(withoutGate(text));
    const parted = pieces.some((p) => p.part);
    const ladder = ladderIn(joined);
    const shared = pointsIn(tidy(pieces[0].text.replace(RUNG, ' ')));
    const top = ladder.find((r) => r.right === r.of)?.points;

    for (const t of targets) {
      let q = questions[t];
      const own = parted
        ? pieces.find((p) => p.part === q.ref?.part)
        : targets.length === 1
          ? pieces[0]
          : undefined;
      if (own) {
        const result = answerQuestion(
          q,
          withoutPoints(own.text),
          source,
          options
        );
        q = result.question;
        if (result.answered) {
          answered.add(t);
          entries += 1;
        }
        if (result.conflict) conflicts += 1;
      }
      const partPoints =
        parted && own ? pointsIn(tidy(own.text.replace(RUNG, ' '))) : undefined;
      const points = partPoints ?? shared ?? (parted ? undefined : top);
      if (points !== undefined && points > 0) {
        const shares = partPoints === undefined ? targets.length : 1;
        q =
          shares > 1
            ? note(
                { ...q, points: Math.round((points / shares) * 100) / 100 },
                `The key gives ${points} points for this item, split evenly between its ${shares} parts.`
              )
            : { ...q, points };
      }
      if (!parted) q = withLadder(q, ladder);
      else if (own) q = withLadder(q, ladderIn(own.text));
      questions[t] = q;
    }
  }

  key.sections.forEach((section, at) => {
    const members = questions.flatMap((q, i) =>
      sameSection(q, section) ? [i] : []
    );
    if (members.length === 0) return;
    const text = tidy(section.text.join(' '));
    const inEntries = key.entries
      .filter((e) => e.section === at)
      .map((e) => e.text)
      .join(' ');
    const award = AWARD_ALL.exec(text) ?? AWARD_ALL.exec(tidy(inEntries));
    const awarded = award ? numberOf(award[1]) : 0;
    if (
      award &&
      TO_ALL.test(award[0]) &&
      awarded > 0 &&
      awarded <= MAX_SECTION_AWARD &&
      !members.some((i) => answered.has(i))
    ) {
      members.forEach((i) => {
        const { suggestUntick: _kept, ...q } = quiz.questions[i];
        questions[i] = {
          ...q,
          ref: {
            ...(q.ref as NonNullable<typeof q.ref>),
            sectionNotScored: true,
            sectionAward: awarded,
          },
        };
        settled.add(i);
      });
      return;
    }
    const total = section.text
      .map((t) => TOTAL.exec(t))
      .find((m) => m !== null);
    const reader = members.length === 1 ? questions[members[0]] : undefined;
    const points = total
      ? Number(total[2])
      : Number(POINTS.exec(text)?.[1] ?? 0);
    if (reader?.teacherScored && points && reader.points === undefined) {
      questions[members[0]] = { ...reader, points };
      if (overall?.section === at && overall.points === points) {
        overall = undefined;
      }
      settled.add(members[0]);
    }
  });

  if (settled.size === 0) return null;
  questions = questions.map((q, i) => {
    const today = listed[i];
    const answer = today.correctAnswer.trim();
    if (
      hasKeyedAnswer(q) ||
      q.teacherScored ||
      q.ref?.sectionNotScored ||
      !hasKeyedAnswer(today) ||
      VARIES.test(answer) ||
      POINTS_ALONE.test(answer)
    ) {
      return q;
    }
    answered.add(i);
    entries += 1;
    const { points: _printed, ...rest } = today;
    return { ...rest, ...rulesOf(q) };
  });
  questions = linkParts(questions, (group) => gatedGroups.has(group)).map(
    withMatchingCount
  );

  if (unmatched.length > 0) {
    warnings.push(
      `The answer key has answers for items that aren’t in this test: ${unmatched.join(', ')}.`
    );
  }
  const total = printedTotal(questions);
  if (overall !== undefined && overall.points !== total) {
    warnings.push(
      `The answer key’s total is ${overall.points} points. These questions add up to ${total}.`
    );
  }
  return {
    ...quiz,
    questions,
    warnings,
    keySummary: {
      source,
      entries,
      matched: answered.size,
      unmatchedLabels: unmatched,
      conflicts,
    },
  };
}

function printedTotal(questions: readonly ExtractedQuestion[]): number {
  const awards = new Map<number, number>();
  let sum = 0;
  for (const q of questions) {
    if (q.ref?.sectionNotScored) {
      awards.set(q.ref.section, q.ref.sectionAward ?? 0);
    } else if (!q.suggestUntick) sum += q.points ?? 1;
  }
  for (const award of awards.values()) sum += award;
  return Math.round(sum * 100) / 100;
}

import { flattenPassage } from '@/utils/quizPassage';
import { joinCategorizeAnswer } from '@/functions/src/shared/quizCategorize';
import { canGateLaterParts, canNeedPartA } from '@/utils/quizPartGroups';
import type { QuizPassage } from '@/types';
import type {
  DocLine,
  ExtractedQuestion,
  ExtractedText,
  QuestionRef,
} from '../types';
import { withMarks } from './marks';
import type { FoundPassage } from './passages';
import { lastIndexWhere, selectCountOf } from './patterns';
import type { ItemHint, ScannedSection, ScannedTest } from './scan';

const NO_CHOICES = /^No answer choices were found/;
const PART_NOTE = /^Part [B-D] credit doesn’t depend on Part A here\.$/;
const SORT_NOTE = /^This is a sorting question\./;
const MULTI_NOTE = /so this came in as choose all that apply\.$/;

const passageId = (index: number): string => `passage-${index + 1}`;

const without = (
  q: ExtractedQuestion,
  ...patterns: RegExp[]
): ExtractedQuestion => ({
  ...q,
  warnings: q.warnings.filter((w) => !patterns.some((p) => p.test(w))),
});

function passageText(
  found: FoundPassage,
  index: number,
  lines: readonly DocLine[]
): ExtractedText {
  const marks = lines
    .slice(found.start, found.end)
    .flatMap((l) => l.marks ?? []);
  const passage: QuizPassage = {
    ...(found.title ? { title: found.title } : {}),
    ...(found.byline ? { byline: found.byline } : {}),
    numbered: true,
    blocks: found.blocks.map((b) =>
      b.kind === 'paragraph' ? { ...b, text: withMarks(b.text, marks) } : b
    ),
  };
  return {
    id: passageId(index),
    text: flattenPassage(passage),
    label: found.title ?? `Passage ${index + 1}`,
    passage,
  };
}

const letterFor = (i: number): string => String.fromCharCode(65 + i);

function withList(q: ExtractedQuestion, hint: ItemHint): ExtractedQuestion {
  const list = hint.list;
  if (!list) return q;
  const plain = without(q, NO_CHOICES, SORT_NOTE);
  if (list.kind === 'categorize') {
    return {
      ...plain,
      type: 'Categorize',
      options: [],
      categories: [...list.categories],
      correctAnswer: joinCategorizeAnswer(
        list.cards.map((card) => ({ card, category: '' }))
      ),
    };
  }
  return {
    ...plain,
    type: 'Ordering',
    options: list.items.map((text, i) => ({ letter: letterFor(i), text })),
    correctAnswer: '',
  };
}

function withSelectCount(q: ExtractedQuestion): ExtractedQuestion {
  const count = selectCountOf(q.text);
  if (!count || (q.type !== 'MC' && q.type !== 'MA')) return q;
  if (q.options.length <= count) return q;
  const right = q.correctAnswer.split('|').filter((a) => a.trim());
  if (q.type === 'MC' && right.length > 0) return q;
  if (right.length > 0 && right.length !== count) return q;
  return { ...without(q, MULTI_NOTE), type: 'MA', selectCount: count };
}

function sectionRef(
  ref: QuestionRef,
  ordinal: number,
  section: ScannedSection | undefined
): QuestionRef {
  const directions = section?.directions ?? ref.sectionDirections;
  return {
    ...ref,
    section: ordinal,
    ...(directions ? { sectionDirections: directions } : {}),
    ...(section?.stopAfter ? { sectionStop: true } : {}),
  };
}

export function linkParts(
  questions: readonly ExtractedQuestion[],
  gated: (group: string) => boolean
): ExtractedQuestion[] {
  return questions.map((q) => {
    if (!q.partGroup) return q;
    const first = questions.find((o) => o.partGroup === q.partGroup);
    if (!first || first === q) return q;
    return gated(q.partGroup) && canGateLaterParts(first) && canNeedPartA(q)
      ? { ...q, needsPartA: true }
      : q;
  });
}

export function applyStructure(
  scan: ScannedTest,
  source: readonly DocLine[],
  read: { questions: ExtractedQuestion[]; texts: ExtractedText[] }
): { questions: ExtractedQuestion[]; texts: ExtractedText[] } {
  const passages = scan.passages.map((p, i) => passageText(p, i, source));
  const anchorOf = new Map<string, number>();
  const withAnchors = read.questions.map((q) => {
    const key = `${q.ref?.section}:${q.ref?.item}`;
    if (q.anchor !== undefined) anchorOf.set(key, q.anchor);
    return { ...q, anchor: q.anchor ?? anchorOf.get(key) };
  });
  const lettersRead = new Map<number, Set<string>>();
  for (const q of withAnchors) {
    if (q.anchor === undefined || !q.ref?.part) continue;
    const letters = lettersRead.get(q.anchor) ?? new Set<string>();
    letters.add(q.ref.part);
    lettersRead.set(q.anchor, letters);
  }

  const pictured = new Set<number>();
  const listed = new Set<number>();
  const shaped = withAnchors.map((raw): ExtractedQuestion => {
    const { anchor, ...q } = raw;
    const hint = anchor === undefined ? undefined : scan.hints.get(anchor);
    if (anchor === undefined || !hint) return withSelectCount(q);
    let next: ExtractedQuestion = q;
    if (hint.readAloud !== undefined && q.options.length === 0) {
      next = {
        ...without(next, NO_CHOICES),
        type: 'free-response',
        teacherScored: true,
        text: hint.readAloud,
      };
    }
    next = withSelectCount(withList(next, hint));
    if (hint.prefix) next = { ...next, text: `${hint.prefix} ${next.text}` };
    next = { ...next, text: withMarks(next.text, hint.marks) };

    const letters = lettersRead.get(anchor);
    const explicit =
      letters !== undefined &&
      letters.size > 1 &&
      [...letters].every((l) => hint.parts.includes(l));
    if (explicit) {
      next = { ...without(next, PART_NOTE), partGroup: `item-${anchor}` };
    }

    const span = hint.spans.get(q.ref?.part ?? '') ?? hint.spans.get('');
    const passage = span?.passage ?? hint.passage;
    if (passage !== undefined && (!next.sharedTextId || span)) {
      next = { ...next, sharedTextId: passageId(passage) };
    }
    if (span) {
      next = {
        ...next,
        passageRef: {
          textId: passageId(span.passage),
          from: span.from,
          to: span.to,
        },
      };
    }
    const extra = listed.has(anchor) ? [] : [...hint.imageIds];
    listed.add(anchor);
    if (passage !== undefined && !pictured.has(passage)) {
      pictured.add(passage);
      extra.push(...scan.passages[passage].imageIds);
    }
    if (extra.length > 0) {
      next = { ...next, imageIds: [...new Set([...next.imageIds, ...extra])] };
    }
    return next;
  });

  const placed = withReadAloudSections(shaped, withAnchors, scan);
  const linked = linkParts(placed, (group) =>
    Boolean(scan.hints.get(Number(group.slice('item-'.length)))?.needsPartA)
  );
  const texts = [...passages, ...read.texts];
  const used = new Set(linked.map((q) => q.sharedTextId));
  return { questions: linked, texts: texts.filter((t) => used.has(t.id)) };
}

function withReadAloudSections(
  questions: readonly ExtractedQuestion[],
  anchored: readonly ExtractedQuestion[],
  scan: ScannedTest
): ExtractedQuestion[] {
  const sectionOf = (i: number): number => {
    const anchor = anchored[i].anchor;
    return anchor === undefined
      ? -1
      : lastIndexWhere(scan.sections, (s) => s.start < anchor);
  };
  const out: { q: ExtractedQuestion; key: string; section: number }[] =
    questions.map((q, i) => ({
      q,
      key: `${sectionOf(i)}:${q.ref?.section ?? ''}`,
      section: sectionOf(i),
    }));
  for (const { section, text } of scan.readAloudSections) {
    const heading = scan.sections[section].heading;
    const at = out.findIndex((o) => o.section > section);
    out.splice(at === -1 ? out.length : at, 0, {
      key: `read:${section}`,
      section,
      q: {
        number: 0,
        ref: {
          section: 0,
          sectionName: heading.name,
          ...(heading.printed ? { sectionNumber: heading.printed } : {}),
          item: 1,
        },
        text,
        type: 'free-response',
        teacherScored: true,
        options: [],
        correctAnswer: '',
        imageIds: [],
        warnings: [],
      },
    });
  }
  const inserted = scan.readAloudSections.length > 0;
  let ordinal = 0;
  let key: string | undefined;
  return out.map((entry, i) => {
    if (entry.key !== key) {
      ordinal += 1;
      key = entry.key;
    }
    const q = entry.q;
    const made = q.number === 0;
    const printed = made ? 'Read' : (q.sourceLabel ?? String(q.number));
    return {
      ...q,
      number: i + 1,
      ...(inserted ? { sourceLabel: printed } : {}),
      ...(q.ref
        ? {
            ref: sectionRef(q.ref, ordinal, scan.sections[entry.section]),
          }
        : {}),
    };
  });
}

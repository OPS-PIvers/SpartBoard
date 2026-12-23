import type {
  QuizPassage,
  QuizPassageBlock,
  QuizPassageRef,
  QuizStimulus,
} from '@/types';
import { stripPromptFormat } from '@/utils/promptFormat';

export interface PassageRow {
  block: QuizPassageBlock;
  number: number | null;
}

const hasContent = (b: QuizPassageBlock): boolean =>
  b.kind === 'image' ? !!(b.driveFileId ?? b.url) : !!b.text.trim();

export function passageRows(passage: QuizPassage): PassageRow[] {
  let n = 0;
  return passage.blocks.filter(hasContent).map((block) => ({
    block,
    number: block.kind === 'paragraph' ? ++n : null,
  }));
}

export const isNumberedPassage = (passage: QuizPassage): boolean =>
  passage.numbered !== false;

export const paragraphCount = (passage: QuizPassage): number =>
  passageRows(passage).filter((r) => r.number !== null).length;

export function flattenPassage(passage: QuizPassage): string {
  return [
    passage.title,
    passage.byline,
    ...passage.blocks.map((b) => (b.kind === 'image' ? '' : b.text)),
  ]
    .map((part) => stripPromptFormat(part ?? '').trim())
    .filter(Boolean)
    .join('\n\n');
}

export function passageFromText(
  text: string,
  newId: () => string = () => crypto.randomUUID()
): QuizPassage {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return {
    numbered: true,
    blocks: (paragraphs.length ? paragraphs : ['']).map((p) => ({
      id: newId(),
      kind: 'paragraph',
      text: p,
    })),
  };
}

export function splitPastedParagraphs(text: string): string[] {
  const clean = text.replace(/\r\n?/g, '\n').trim();
  if (!clean) return [];
  const blocks = clean
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (blocks.length > 1) return blocks.map((p) => p.replace(/\s*\n\s*/g, ' '));
  const lines = clean
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const paragraphPerLine =
    lines.length > 1 && lines.every((l) => /[.!?]["'”’)]*$/.test(l));
  return paragraphPerLine ? lines : [clean];
}

export function clampPassageRef(
  passage: QuizPassage,
  ref: Pick<QuizPassageRef, 'from' | 'to'>
): { from: number; to: number } | null {
  const count = paragraphCount(passage);
  if (count === 0) return null;
  const inRange = (n: number, min: number) =>
    Math.min(count, Math.max(min, Math.round(n) || min));
  const from = inRange(ref.from, 1);
  return { from, to: inRange(ref.to, from) };
}

export function passageExcerpt(
  passage: QuizPassage,
  ref: Pick<QuizPassageRef, 'from' | 'to'>
): PassageRow[] {
  const range = clampPassageRef(passage, ref);
  if (!range) return [];
  const rows = passageRows(passage);
  const start = rows.findIndex((r) => r.number === range.from);
  const end = rows.findIndex((r) => r.number === range.to);
  return rows.slice(start, end + 1);
}

export interface QuestionExcerpt {
  stimulus: QuizStimulus;
  passage: QuizPassage;
  from: number;
  to: number;
  rows: PassageRow[];
}

export function questionExcerpt(
  ref: QuizPassageRef | undefined,
  stimuli: readonly QuizStimulus[] | undefined
): QuestionExcerpt | null {
  if (!ref) return null;
  const stimulus = stimuli?.find((s) => s.id === ref.stimulusId);
  const passage = stimulus?.passage;
  if (!stimulus || !passage) return null;
  const range = clampPassageRef(passage, ref);
  if (!range) return null;
  return {
    stimulus,
    passage,
    ...range,
    rows: passageExcerpt(passage, range),
  };
}

export const passageUpdates = (
  passage: QuizPassage
): Pick<QuizStimulus, 'passage' | 'text'> => ({
  passage,
  text: flattenPassage(passage),
});

export interface QuotedMemory {
  key: string;
  ids: string[];
}

const quoteKey = (ref: QuizPassageRef): string =>
  `${ref.stimulusId}:${ref.from}:${ref.to}`;

const quotedIds = (passage: QuizPassage, ref: QuizPassageRef): string[] =>
  passageExcerpt(passage, ref).flatMap((row) =>
    row.number === null ? [] : [row.block.id]
  );

export const withoutPassageRef = <Q extends { passageRef?: QuizPassageRef }>(
  question: Q,
  stimulusId: string
): Q => {
  if (question.passageRef?.stimulusId !== stimulusId) return question;
  const { passageRef: _quote, ...rest } = question;
  return rest as Q;
};

export function followPassageRefs<
  Q extends { id: string; passageRef?: QuizPassageRef },
>(
  questions: readonly Q[],
  stimulusId: string,
  before: QuizPassage,
  after: QuizPassage | undefined,
  memory: Map<string, QuotedMemory>
): Q[] {
  return questions.map((q) => {
    const ref = q.passageRef;
    if (ref?.stimulusId !== stimulusId) return q;
    if (!after) return withoutPassageRef(q, stimulusId);
    const held = memory.get(q.id);
    const ids = held?.key === quoteKey(ref) ? held.ids : quotedIds(before, ref);
    if (ids.length === 0) return q;
    const kept = ids.filter((id) =>
      after.blocks.some((b) => b.id === id && b.kind === 'paragraph')
    );
    if (kept.length === 0) return withoutPassageRef(q, stimulusId);
    const numbers = passageRows(after).flatMap((row) =>
      row.number !== null && kept.includes(row.block.id) ? [row.number] : []
    );
    const next = numbers.length
      ? { ...ref, from: Math.min(...numbers), to: Math.max(...numbers) }
      : ref;
    memory.set(q.id, { key: quoteKey(next), ids: kept });
    return next.from === ref.from && next.to === ref.to
      ? q
      : { ...q, passageRef: next };
  });
}

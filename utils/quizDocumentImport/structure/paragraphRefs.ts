import { paragraphsOf, type FoundPassage } from './passages';

const READ_PARAGRAPH =
  /(?:^|[.!:] )(?:re-?)?read (?:again )?(?:the )?paragraphs? (\d{1,3})(?: ?(and|through|to|&|[-–—]) ?(?:paragraph )?(\d{1,3}))?\b([^.?!:]{0,100}(?:[.!:]["”’]?|$))/i;

const MAX_MISSED = 0.1;
const LOOKAHEAD = 3;

export interface ReadParagraph {
  from: number;
  to: number;
  start: number;
  end: number;
}

export function readParagraphIn(text: string): ReadParagraph | null {
  const m = READ_PARAGRAPH.exec(text);
  if (!m) return null;
  const from = Number(m[1]);
  const to = m[3] ? Number(m[3]) : from;
  const joinedOnly = m[2] === '&' || m[2]?.toLowerCase() === 'and';
  if (from < 1 || to < from || (joinedOnly && to !== from + 1)) return null;
  return { from, to, start: m.index, end: m.index + m[0].length };
}

interface Token {
  word: string;
  line: number;
  end: number;
}

const tokensIn = (text: string, line = 0, from = 0): Token[] =>
  [...text.slice(from).matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({
    word: m[0].toLowerCase(),
    line,
    end: from + m.index + m[0].length,
  }));

export function quotedCopyEnd(
  passage: FoundPassage,
  from: number,
  to: number,
  texts: readonly string[],
  offset: number
): { line: number; at: number } | null {
  const wanted = paragraphsOf(passage)
    .slice(from - 1, to)
    .flatMap((p) => tokensIn(p).map((t) => t.word));
  const printed = texts.flatMap((t, i) => tokensIn(t, i, i === 0 ? offset : 0));
  const numbers = new Set(
    Array.from({ length: to - from + 1 }, (_, i) => String(from + i))
  );
  let i = 0;
  let j = 0;
  let missed = 0;
  const allowed = Math.floor(wanted.length * MAX_MISSED);
  let last: Token | null = null;
  while (i < wanted.length && j < printed.length && missed <= allowed) {
    if (wanted[i] === printed[j].word) {
      last = printed[j];
      i += 1;
      j += 1;
      continue;
    }
    if (numbers.has(printed[j].word)) {
      j += 1;
      continue;
    }
    let skipped = false;
    for (let step = 1; step <= LOOKAHEAD && !skipped; step += 1) {
      if (wanted[i + step] === printed[j].word) {
        i += step;
        missed += step;
        skipped = true;
      } else if (printed[j + step]?.word === wanted[i]) {
        j += step;
        missed += step;
        skipped = true;
      }
    }
    if (!skipped) {
      i += 1;
      j += 1;
      missed += 1;
    }
  }
  missed += wanted.length - i;
  if (!last || wanted.length < 5 || missed > allowed) return null;
  const rest = texts[last.line].slice(last.end);
  const tail = /^[^\p{L}\p{N}\s]*\s*/u.exec(rest)?.[0].length ?? 0;
  return { line: last.line, at: last.end + tail };
}

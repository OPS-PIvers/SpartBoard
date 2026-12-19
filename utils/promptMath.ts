import { promptFormatHtml, stripPromptFormat } from './promptFormat';

export const PROMPT_MATH_OPEN = '⟦';
export const PROMPT_MATH_CLOSE = '⟧';

const PROMPT_MATH_RE = /⟦([^⟦⟧]*)⟧/g;

export type PromptPart =
  | { kind: 'text'; text: string }
  | { kind: 'math'; math: string; start: number; end: number };

export const hasPromptMath = (text: string): boolean =>
  text.includes(PROMPT_MATH_OPEN) && /⟦[^⟦⟧]*⟧/.test(text);

export function splitPromptMath(text: string): PromptPart[] {
  const parts: PromptPart[] = [];
  let last = 0;
  for (const m of text.matchAll(PROMPT_MATH_RE)) {
    const start = m.index ?? 0;
    if (start > last)
      parts.push({ kind: 'text', text: text.slice(last, start) });
    const end = start + m[0].length;
    parts.push({ kind: 'math', math: m[1] ?? '', start, end });
    last = end;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  return parts;
}

export const plainMathText = (text: string): string =>
  text.replace(PROMPT_MATH_RE, '$1');

export const plainPromptText = (text: string): string =>
  stripPromptFormat(text).replace(PROMPT_MATH_RE, '$1');

export const wrapPromptMath = (math: string): string =>
  `${PROMPT_MATH_OPEN}${math.replace(/[⟦⟧]/g, '')}${PROMPT_MATH_CLOSE}`;

export const promptPrintHtml = (text: string): string =>
  promptFormatHtml(text, (run) => run.replace(PROMPT_MATH_RE, '$1'));

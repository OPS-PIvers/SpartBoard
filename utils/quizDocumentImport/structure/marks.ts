import { stripPromptFormat } from '@/utils/promptFormat';
import type { TextMark } from '../types';
import { tidy } from './patterns';

const wrap = (text: string, tags: TextMark['tags']): string => {
  const stars = `${tags.includes('b') ? '**' : ''}${tags.includes('i') ? '*' : ''}`;
  const lines = tags.includes('u') ? '++' : '';
  return `${lines}${stars}${text}${stars}${lines}`;
};

const isWordChar = (ch: string | undefined): boolean =>
  ch !== undefined && /[\p{L}\p{N}]/u.test(ch);

export function withMarks(text: string, marks: readonly TextMark[]): string {
  const plain = stripPromptFormat(text);
  let out = text;
  for (const mark of marks) {
    const phrase = tidy(mark.text);
    if (!phrase || /[*+|⟦⟧]/.test(phrase)) continue;
    const before = tidy(mark.before);
    const lead = mark.before && /\s$/.test(mark.before) ? ' ' : '';
    const anchored = before ? out.indexOf(`${before}${lead}${phrase}`) : -1;
    const first = out.indexOf(phrase);
    const at =
      anchored !== -1
        ? anchored + before.length + lead.length
        : first !== -1 && out.indexOf(phrase, first + 1) === -1
          ? first
          : -1;
    if (at === -1) continue;
    const end = at + phrase.length;
    if (isWordChar(out[at - 1]) || isWordChar(out[end])) continue;
    const next = `${out.slice(0, at)}${wrap(phrase, mark.tags)}${out.slice(end)}`;
    if (stripPromptFormat(next) === plain) out = next;
  }
  return out;
}

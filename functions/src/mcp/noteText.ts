import { AUTO_TEXT_SIZE, fitAutoTextSize } from '../shared/noteAutoText';
import { getFonts, measure, normalizeText } from './boardWireframe';
import { finiteOrZero, isRecord } from '../utils/guards';

export interface NoteLine {
  text: string;
  scale: number;
}

export interface NoteLayout {
  size: number;
  auto: boolean;
  lines: NoteLine[];
  height: number;
  padding: number;
}

const HEADING_SCALE: Readonly<Record<string, number>> = {
  h1: 2,
  h2: 1.5,
  h3: 1.17,
};
const PRESET_SCALE: Readonly<Record<string, number>> = {
  small: 0.85,
  medium: 1,
  large: 1.2,
  'x-large': 1.45,
};
const MAX_CONTENT = 20_000;
const LEXEND_WIDER = 1.08;

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  '#39': "'",
  nbsp: ' ',
};

const decoded = (text: string): string =>
  text
    .split(/<[^>]*>/)
    .join('')
    .replace(/&([a-z]+|#\d+);/gi, (all, name: string) => ENTITIES[name] ?? all);

const paragraphs = (html: string): NoteLine[] =>
  html
    .slice(0, MAX_CONTENT)
    .replace(/<(h[1-3])\b[^>]*>/gi, '\n{$1}')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<br\s*\/?>|<\/?(p|div|ul|ol|li|h[1-6])\b[^>]*>/gi, '\n')
    .split('\n')
    .flatMap((raw) => {
      const heading = /^\{(h[1-3])\}/i.exec(raw);
      const text = decoded(heading ? raw.slice(heading[0].length) : raw).trim();
      const scale = heading ? HEADING_SCALE[heading[1].toLowerCase()] : 1;
      return text ? [{ text, scale }] : [];
    });

const textWidth = (text: string, px: number): number => {
  const font = getFonts().title;
  const em = (font.ascent + font.descent) / 1.21;
  return (measure(normalizeText(text, font), font) / em) * px * LEXEND_WIDER;
};

const wrapped = (
  lines: readonly NoteLine[],
  px: number,
  width: number
): { lines: NoteLine[]; whole: boolean } => {
  let whole = true;
  const out: NoteLine[] = [];
  for (const { text, scale } of lines) {
    let current = '';
    for (const word of text.split(/\s+/)) {
      if (textWidth(word, px * scale) > width) whole = false;
      const next = current ? `${current} ${word}` : word;
      if (current && textWidth(next, px * scale) > width) {
        out.push({ text: current, scale });
        current = word;
      } else current = next;
    }
    out.push({ text: current, scale });
  }
  return { lines: out, whole };
};

export const layoutNote = (
  rawConfig: unknown,
  box: { w: number; h: number }
): NoteLayout | null => {
  const config = isRecord(rawConfig) ? rawConfig : {};
  const content = typeof config.content === 'string' ? config.content : '';
  const lines = paragraphs(content);
  if (lines.length === 0) return null;
  const short = Math.min(box.w, box.h);
  const auto = config.textSizePreset === AUTO_TEXT_SIZE;
  const padding = Math.min(auto ? 40 : 16, short * 0.035);
  const width = Math.max(1, box.w - padding * 2);
  const leading = auto ? 1.35 : 1.5;
  const at = (size: number) => {
    const fit = wrapped(lines, size, width);
    const height =
      padding * 2 +
      fit.lines.reduce((sum, line) => sum + size * line.scale * leading, 0);
    return { ...fit, height };
  };
  const preset = PRESET_SCALE[String(config.textSizePreset)] ?? 1;
  const picked = Math.round((finiteOrZero(config.fontSize) || 18) * preset);
  const size = auto
    ? fitAutoTextSize(box.w, box.h, (px) => {
        const fit = at(px);
        return { fitsHeight: fit.height <= box.h, keepsWordsWhole: fit.whole };
      })
    : Math.min(picked, (picked * 0.5 * short) / 100);
  const fit = at(size);
  return { size, auto, lines: fit.lines, height: fit.height, padding };
};

const MOSTLY_EMPTY = 0.35;
const READABLE_SHARE = 0.022;

export const noteProblem = (
  config: unknown,
  box: { w: number; h: number },
  screenH: number
): string | null => {
  const note = layoutNote(config, box);
  if (!note) return 'is an empty note.';
  if (note.height > box.h * 1.02)
    return 'has more text than fits, so students have to scroll. Shorten it or give it more room.';
  if (note.size < screenH * READABLE_SHARE)
    return `has text only ${Math.round(note.size)}px tall, hard to read from the back of the room. ${
      note.auto
        ? 'Shorten it or give it more room.'
        : 'Set textSizePreset to "auto" or pick a larger size.'
    }`;
  if (note.height < box.h * MOSTLY_EMPTY && !note.auto)
    return 'is mostly empty. Set textSizePreset to "auto" so the words fill it.';
  return null;
};

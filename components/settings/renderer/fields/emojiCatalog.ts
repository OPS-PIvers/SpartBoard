import { firstGraphemeOf } from '@/utils/graphemes';

export type EmojiGroup = { leaf: string; emoji: ReadonlyArray<string> };

export const CURATED_EMOJI_GROUPS: ReadonlyArray<EmojiGroup> = [
  {
    leaf: 'emojiFaces',
    emoji: [
      '😀',
      '😊',
      '😎',
      '🤔',
      '😴',
      '🤩',
      '😇',
      '🥳',
      '🙂',
      '😮',
      '🤓',
      '😌',
      '🤗',
      '🙃',
      '😋',
    ],
  },
  {
    leaf: 'emojiObjects',
    emoji: [
      '📚',
      '✏️',
      '📝',
      '🎒',
      '🧪',
      '🔬',
      '🎨',
      '🎵',
      '⏰',
      '💡',
      '🧩',
      '🏆',
      '🎯',
      '📐',
      '🖍️',
      '🧮',
      '🎓',
      '🍎',
    ],
  },
  {
    leaf: 'emojiNature',
    emoji: [
      '🌟',
      '🌈',
      '☀️',
      '🌙',
      '🌱',
      '🌻',
      '🍀',
      '🌊',
      '🔥',
      '❄️',
      '🐝',
      '🦋',
      '🐢',
      '🦉',
      '🐸',
    ],
  },
  {
    leaf: 'emojiSymbols',
    emoji: [
      '⭐',
      '❤️',
      '✅',
      '❌',
      '❓',
      '❗',
      '💯',
      '🔔',
      '🚀',
      '🎉',
      '👍',
      '👏',
      '🙌',
      '✨',
      '🔑',
    ],
  },
];

export function firstGrapheme(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, {
      granularity: 'grapheme',
    });
    const first = segmenter.segment(trimmed)[Symbol.iterator]().next();
    return first.done ? '' : first.value.segment;
  }
  return firstGraphemeOf(trimmed);
}

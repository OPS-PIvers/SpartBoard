const ZWJ = 0x200d;
const KEYCAP = 0x20e3;
const isVariationSelector = (cp: number) => cp === 0xfe0f || cp === 0xfe0e;
const isSkinTone = (cp: number) => cp >= 0x1f3fb && cp <= 0x1f3ff;
const isRegionalIndicator = (cp: number) => cp >= 0x1f1e6 && cp <= 0x1f1ff;
const isTagChar = (cp: number) => cp >= 0xe0020 && cp <= 0xe007f;

// Manual emoji cluster walk for engines without Intl.Segmenter: base + VS16/VS15 + skin tone + ZWJ joins + keycap + flag pairs + tag sequences.
function emojiClusterEnd(text: string, start: number): number {
  const at = (index: number): number | undefined => text.codePointAt(index);
  const width = (cp: number) => (cp > 0xffff ? 2 : 1);
  const first = at(start) ?? 0;
  let end = start + width(first);
  const second = at(end);
  if (
    isRegionalIndicator(first) &&
    second !== undefined &&
    isRegionalIndicator(second)
  ) {
    end += width(second);
  }
  for (;;) {
    const cp = at(end);
    if (cp === undefined) break;
    if (
      isVariationSelector(cp) ||
      isSkinTone(cp) ||
      cp === KEYCAP ||
      isTagChar(cp)
    ) {
      end += width(cp);
      continue;
    }
    if (cp === ZWJ) {
      const joined = at(end + 1);
      if (joined === undefined) break;
      end += 1 + width(joined);
      continue;
    }
    break;
  }
  return end;
}

/** Lazily yields grapheme clusters, with a manual emoji walk where Intl.Segmenter is missing. */
export function* iterateGraphemes(text: string): Generator<string> {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, {
      granularity: 'grapheme',
    });
    for (const part of segmenter.segment(text)) yield part.segment;
    return;
  }
  for (let at = 0; at < text.length;) {
    const end = emojiClusterEnd(text, at);
    yield text.slice(at, end);
    at = end;
  }
}

/** The first grapheme cluster of the text, or an empty string. */
export function firstGraphemeOf(text: string): string {
  for (const cluster of iterateGraphemes(text)) return cluster;
  return '';
}

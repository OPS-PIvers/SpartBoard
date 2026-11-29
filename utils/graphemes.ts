const ZWJ = 0x200d;
const KEYCAP = 0x20e3;
const isVariationSelector = (cp: number) => cp === 0xfe0f || cp === 0xfe0e;
const isSkinTone = (cp: number) => cp >= 0x1f3fb && cp <= 0x1f3ff;
const isRegionalIndicator = (cp: number) => cp >= 0x1f1e6 && cp <= 0x1f1ff;
const isTagChar = (cp: number) => cp >= 0xe0020 && cp <= 0xe007f;

// Manual emoji cluster walk for engines without Intl.Segmenter: base + VS16/VS15 + skin tone + ZWJ joins + keycap + flag pairs + tag sequences.
function walkEmojiCluster(codePoints: number[]): string {
  let end = 1;
  if (
    isRegionalIndicator(codePoints[0]) &&
    isRegionalIndicator(codePoints[1])
  ) {
    end = 2;
  }
  for (;;) {
    const cp = codePoints[end];
    if (cp === undefined) break;
    if (
      isVariationSelector(cp) ||
      isSkinTone(cp) ||
      cp === KEYCAP ||
      isTagChar(cp)
    ) {
      end += 1;
      continue;
    }
    if (cp === ZWJ && codePoints[end + 1] !== undefined) {
      end += 2;
      continue;
    }
    break;
  }
  return String.fromCodePoint(...codePoints.slice(0, end));
}

/** Splits text into grapheme clusters, with a manual emoji walk where Intl.Segmenter is missing. */
export function splitGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, {
      granularity: 'grapheme',
    });
    return Array.from(segmenter.segment(text), (part) => part.segment);
  }
  const codePoints = Array.from(text, (ch) => ch.codePointAt(0) ?? 0);
  const clusters: string[] = [];
  for (let at = 0; at < codePoints.length;) {
    const cluster = walkEmojiCluster(codePoints.slice(at));
    clusters.push(cluster);
    at += Array.from(cluster).length;
  }
  return clusters;
}

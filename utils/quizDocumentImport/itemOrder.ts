import { comparable } from './structure/patterns';

const NUMBERED = /(?:^|\s)(\d{1,2})[.)]?\s+(.+?)(?=\s+\d{1,2}[.)]?\s+|$)/g;

export function numberedItems(text: string): string[] | null {
  const found = [...text.matchAll(NUMBERED)];
  return found.length >= 2 && found.every((m, i) => Number(m[1]) === i + 1)
    ? found.map((m) => m[2].replace(/\s+/g, ' ').trim())
    : null;
}

export function matchItemOrder(
  items: readonly string[],
  ordering: readonly string[]
): string[] | null {
  if (items.length !== ordering.length) return null;
  const wanted = ordering.map(comparable);
  if (wanted.some((want) => !want)) return null;
  const left = items.map((text) => ({ text, have: comparable(text) }));
  const placed: (string | null)[] = wanted.map((want) => {
    const at = left.findIndex((item) => item.have === want);
    return at === -1 ? null : left.splice(at, 1)[0].text;
  });
  for (const [i, want] of wanted.entries()) {
    if (placed[i] !== null) continue;
    const close = left.filter(
      ({ have }) => have && (have.startsWith(want) || want.startsWith(have))
    );
    if (close.length !== 1) return null;
    placed[i] = close[0].text;
    left.splice(left.indexOf(close[0]), 1);
  }
  return placed.flatMap((text) => (text === null ? [] : [text]));
}

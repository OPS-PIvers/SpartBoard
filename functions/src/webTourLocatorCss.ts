export const MAX_LOCATOR_CSS = 500;
const MAX_PARTS = 8;
const MAX_CLASSES = 3;

const TOUR_ANCHOR_CSS = /^\[data-tour=["][A-Za-z0-9_.:#/-]{1,160}["]\]$/;
const NAME_CHAR = /[A-Za-z0-9_-]/;
const HEX = /[0-9A-Fa-f]/;
const NO_ESCAPE = /[\r\n\f]/;

const nameChar = (c: string) => NAME_CHAR.test(c) || c.charCodeAt(0) >= 0x80;

function readIdent(s: string, from: number): number {
  let i = from;
  while (i < s.length) {
    const c = s[i];
    if (nameChar(c)) {
      i++;
      continue;
    }
    if (c !== '\\') break;
    const next = s[i + 1];
    if (next === undefined || NO_ESCAPE.test(next)) return -1;
    if (!HEX.test(next)) {
      i += 2;
      continue;
    }
    let j = i + 1;
    while (j < s.length && j < i + 7 && HEX.test(s[j])) j++;
    if (s[j] === ' ' || s[j] === '\t') j++;
    i = j;
  }
  return i > from ? i : -1;
}

function readCompound(s: string, from: number): number {
  if (s[from] === '#') return readIdent(s, from + 1);
  if (!/[A-Za-z]/.test(s[from] ?? '')) return -1;
  let i = from + 1;
  while (i < s.length && nameChar(s[i])) i++;
  for (let n = 0; s[i] === '.'; n++) {
    if (n === MAX_CLASSES) return -1;
    i = readIdent(s, i + 1);
    if (i < 0) return -1;
  }
  const nth = /^:nth-of-type\(\d{1,4}\)/.exec(s.slice(i));
  return nth ? i + nth[0].length : i;
}

export function isAllowedLocatorCss(css: string): boolean {
  if (css.length === 0 || css.length > MAX_LOCATOR_CSS) return false;
  if (TOUR_ANCHOR_CSS.test(css)) return true;
  let i = readCompound(css, 0);
  for (let parts = 1; i >= 0 && i < css.length; parts++) {
    if (parts === MAX_PARTS) return false;
    while (css[i] === ' ') i++;
    if (css[i] !== '>') return false;
    i++;
    while (css[i] === ' ') i++;
    i = readCompound(css, i);
  }
  return i === css.length;
}

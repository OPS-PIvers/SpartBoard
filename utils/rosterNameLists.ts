const NAME_SUFFIXES = new Set([
  'jr',
  'jr.',
  'sr',
  'sr.',
  'ii',
  'iii',
  'iv',
  'v',
]);

export function splitNameLine(line: string): { first: string; last: string } {
  const trimmed = line.trim();
  if (!trimmed) return { first: '', last: '' };

  const inverted = /^([^,]+),\s+(.+)$/.exec(trimmed);
  if (inverted) {
    return { first: inverted[2].trim(), last: inverted[1].trim() };
  }

  const parts = trimmed.replace(/,/g, ' ').split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { first: parts[0] ?? '', last: '' };

  const suffix =
    parts.length > 2 &&
    NAME_SUFFIXES.has(parts[parts.length - 1].toLowerCase());
  const lastCount = suffix ? 2 : 1;
  return {
    first: parts.slice(0, parts.length - lastCount).join(' '),
    last: parts.slice(parts.length - lastCount).join(' '),
  };
}

export function combineRosterNames(
  firstNames: string,
  lastNames: string
): string[] {
  const firsts = firstNames.split('\n');
  const lasts = lastNames.split('\n');
  const count = Math.max(firsts.length, lasts.length);
  const combined: string[] = [];
  for (let i = 0; i < count; i++) {
    const name =
      `${(firsts[i] ?? '').trim()} ${(lasts[i] ?? '').trim()}`.trim();
    if (name) combined.push(name);
  }
  return combined;
}

export interface PastedNameSplit {
  pasted: string;
  value: string;
  lastNames: string;
  selectionStart: number;
  selectionEnd: number;
}

export function splitPastedNames(
  input: PastedNameSplit
): { firstNames: string; lastNames: string } | null {
  const pasted = input.pasted.replace(/\r\n?/g, '\n');
  const pastedLines = pasted.split('\n');
  if (!pastedLines.some((line) => splitNameLine(line).last)) return null;

  const before = input.value.slice(0, input.selectionStart);
  const after = input.value.slice(input.selectionEnd);
  const nextLines = (before + pasted + after).split('\n');
  const oldLines = input.value.split('\n');
  const oldLasts = input.lastNames.split('\n');

  const pasteStart = before.split('\n').length - 1;
  const pasteEnd = pasteStart + pastedLines.length - 1;
  const shift = nextLines.length - oldLines.length;

  const firsts: string[] = [];
  const lasts: string[] = [];
  nextLines.forEach((line, i) => {
    const oldIndex =
      i >= pasteEnd ? i - shift : i <= pasteStart ? i : undefined;
    const carried =
      oldIndex === undefined ? '' : (oldLasts[oldIndex] ?? '').trim();
    if (i < pasteStart || i > pasteEnd) {
      firsts.push(line);
      lasts.push(carried);
      return;
    }
    const { first, last } = splitNameLine(line);
    firsts.push(first);
    lasts.push(last || carried);
  });

  return { firstNames: firsts.join('\n'), lastNames: lasts.join('\n') };
}

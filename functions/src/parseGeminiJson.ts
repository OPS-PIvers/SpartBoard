function scanToClose(
  s: string,
  startPos: number,
  openCh: string,
  closeCh: string
): number {
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = startPos; i < s.length; i++) {
    const ch = s[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === openCh) depth++;
      else if (ch === closeCh) {
        depth--;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}

export const parseGeminiJson = <T>(raw: string): T => {
  const trimmed = (raw ?? '').trim();
  if (trimmed.length === 0) {
    throw new Error('Empty response from AI');
  }

  const fenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  let pos = 0;
  let scalarFallback: { value: unknown } | null = null;
  while (pos < fenced.length) {
    const rest = fenced.slice(pos);
    const m = /[[{]/.exec(rest);
    if (!m) break;
    const start = pos + m.index;
    const closeCh = fenced[start] === '[' ? ']' : '}';
    const end = scanToClose(fenced, start, fenced[start], closeCh);
    if (end === -1) {
      pos = start + 1;
      continue;
    }
    try {
      const value: unknown = JSON.parse(fenced.slice(start, end + 1));
      if (
        Array.isArray(value) &&
        start > 0 &&
        value.every((v) => v === null || typeof v !== 'object')
      ) {
        scalarFallback ??= { value };
        pos = end + 1;
        continue;
      }
      return value as T;
    } catch {
      pos = end + 1;
    }
  }

  if (scalarFallback) return scalarFallback.value as T;
  return JSON.parse(fenced) as T;
};

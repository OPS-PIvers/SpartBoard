const titleCaseHandle = (handle: string): string =>
  handle
    .replace(/[._-]+/g, ' ')
    .trim()
    .replace(/(?<![\p{L}\p{M}\p{N}])\p{L}/gu, (c) => c.toUpperCase());

export function personName(p: {
  displayName?: string;
  email?: string;
}): string {
  const name = p.displayName?.trim() ?? '';
  const handle = p.email?.split('@')[0]?.trim() ?? '';
  if (name && /\s/.test(name)) return name;
  const raw = name.includes('@') ? (name.split('@')[0] ?? '') : name;
  if (!raw) return handle ? titleCaseHandle(handle) : '';
  if (raw.toLowerCase() === handle.toLowerCase() || /[._]/.test(raw)) {
    return titleCaseHandle(raw);
  }
  return raw;
}

const SHEET_PATH =
  /^(?:\/a\/[^/]+)?\/spreadsheets(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]+)(?:\/.*)?$/;

export function extractGoogleSheetId(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'docs.google.com' ||
    parsed.port !== '' ||
    parsed.username !== '' ||
    parsed.password !== ''
  )
    return null;
  return SHEET_PATH.exec(parsed.pathname)?.[1] ?? null;
}

export function isGoogleSheetUrl(raw: unknown): raw is string {
  return typeof raw === 'string' && extractGoogleSheetId(raw) !== null;
}

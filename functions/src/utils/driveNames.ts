const FORBIDDEN_DRIVE_NAME_CHARS = new Set([
  '\\',
  '/',
  ':',
  '*',
  '?',
  '"',
  '<',
  '>',
  '|',
]);

export function cleanDriveName(raw: string): string {
  return Array.from(raw)
    .filter(
      (ch) => ch.charCodeAt(0) >= 0x20 && !FORBIDDEN_DRIVE_NAME_CHARS.has(ch)
    )
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');
}

export function sanitizeDriveNameSegment(raw: string): string {
  return cleanDriveName(raw).slice(0, 60);
}

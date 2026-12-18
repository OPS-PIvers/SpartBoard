export function encodeResponseKeySegment(value: string | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return 'default';
  const normalized = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const stripped = normalized.replace(/^_+|_+$/g, '');
  return stripped || 'default';
}

export function quizPinKeySegment(pin: string | undefined): string {
  const seg = encodeResponseKeySegment(pin).replace(/^0+/, '');
  return /^[0-9]?$/.test(seg) ? seg.padStart(2, '0') : seg;
}

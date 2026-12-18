export function studentFirstName(
  givenName: unknown,
  fullName: unknown
): string {
  const given = typeof givenName === 'string' ? givenName.trim() : '';
  const full = typeof fullName === 'string' ? fullName.trim() : '';
  const first = given || full.split(/\s+/)[0] || '';
  return first.length > 0 && first.length <= 60 ? first : 'Student';
}

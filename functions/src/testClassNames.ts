/** A test-class member's display name: the doc's optional `memberNames` entry, else the email local-part. */
export function testMemberName(
  memberNames: unknown,
  emailLower: string
): { givenName: string; familyName: string } {
  const entry: unknown =
    memberNames && typeof memberNames === 'object'
      ? (memberNames as Record<string, unknown>)[emailLower]
      : undefined;
  if (entry && typeof entry === 'object') {
    const { givenName, familyName } = entry as Record<string, unknown>;
    if (typeof givenName === 'string' && givenName.trim())
      return {
        givenName: givenName.trim().slice(0, 100),
        familyName:
          typeof familyName === 'string' ? familyName.trim().slice(0, 100) : '',
      };
  }
  return { givenName: emailLower.split('@')[0] || emailLower, familyName: '' };
}

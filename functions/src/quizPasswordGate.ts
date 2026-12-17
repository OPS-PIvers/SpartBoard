const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};

/** Mirrors `pwOk` in firestore.rules: does this student still have to enter a password? */
export function needsPassword(
  session: Record<string, unknown>,
  uid: string
): boolean {
  const required =
    session.passwordAll === true || uid in asRecord(session.passwordStudents);
  return required && !(uid in asRecord(session.passwordPassed));
}

import { objectOrEmpty } from './utils/guards';

export function needsPassword(
  session: Record<string, unknown>,
  uid: string
): boolean {
  const required =
    session.passwordAll === true ||
    uid in objectOrEmpty(session.passwordStudents);
  return required && !(uid in objectOrEmpty(session.passwordPassed));
}

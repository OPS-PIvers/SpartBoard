import * as admin from './firebaseAdmin';

interface SignInUser {
  uid: string;
  emailVerified?: boolean;
  disabled?: boolean;
  providerData?: ReadonlyArray<{ providerId?: string; email?: string }>;
}

export function trustedSignInUid(
  user: SignInUser,
  email: string
): string | null {
  if (user.disabled === true || user.emailVerified !== true) return null;
  const want = email.trim().toLowerCase();
  const google = (user.providerData ?? []).some(
    (p) =>
      p?.providerId === 'google.com' &&
      (p.email ?? '').trim().toLowerCase() === want
  );
  return google ? user.uid : null;
}

export async function trustedUserForEmail(
  email: string
): Promise<admin.auth.UserRecord | null> {
  const user = await admin
    .auth()
    .getUserByEmail(email)
    .catch((err: { code?: unknown }) => {
      if (err?.code === 'auth/user-not-found') return null;
      throw err;
    });
  return user && trustedSignInUid(user, email) ? user : null;
}

export async function trustedUidForEmail(
  email: string
): Promise<string | null> {
  try {
    return (await trustedUserForEmail(email))?.uid ?? null;
  } catch {
    return null;
  }
}

import { HttpsError } from 'firebase-functions/v2/https';
import {
  openRefreshToken,
  RefreshTokenKeyUnavailableError,
  type RefreshTokenKeyring,
} from './refreshTokenKeys';
import { safeErr } from './safeLog';

export function decryptStoredRefreshToken(
  keyring: RefreshTokenKeyring,
  stored: { encryptedRefreshToken: string; keyVersion: number },
  tokenName: string
): string {
  let decrypted: string;
  try {
    decrypted = openRefreshToken(
      keyring,
      stored.encryptedRefreshToken,
      stored.keyVersion
    );
  } catch (err) {
    if (err instanceof RefreshTokenKeyUnavailableError) throw err;
    console.error('[decryptRefreshToken] decrypt threw', safeErr(err));
    throw new HttpsError(
      'internal',
      `Failed to decrypt stored ${tokenName}. The encryption key may have rotated.`
    );
  }
  // eslint-disable-next-line no-control-regex
  const hasControlChars = /[\x00-\x08\x0e-\x1f\x7f]/.test(decrypted);
  if (!decrypted || hasControlChars) {
    console.error('[decryptRefreshToken] decrypt returned bad data', {
      empty: !decrypted,
      hasControlChars,
      length: decrypted.length,
    });
    throw new HttpsError(
      'internal',
      `Failed to decrypt stored ${tokenName}. The encryption key may have rotated.`
    );
  }
  return decrypted;
}

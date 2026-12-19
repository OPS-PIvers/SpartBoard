import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { ALLOWED_ORIGINS } from './classlinkShared';
import './functionsInit';
import {
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
  DRIVE_FILE_SCOPE,
  refreshGoogleAccessTokenForUid,
} from './googleOAuth';
import { assertViewAsAllowed } from './viewAsGuard';

export type ViewAsDriveTokenResponse =
  | { available: true; accessToken: string; expiresIn: number }
  | { available: false };

function isNeedsConsent(err: unknown): boolean {
  if (!(err instanceof HttpsError)) return false;
  const details = err.details as { reason?: unknown } | undefined;
  return details?.reason === 'needs-consent';
}

export const getViewAsDriveTokenV1 = onCall(
  {
    cors: ALLOWED_ORIGINS,
    secrets: [
      GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET,
      GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
    ],
  },
  async (request): Promise<ViewAsDriveTokenResponse> => {
    const claim = await assertViewAsAllowed(request, { read: true });
    const uid = request.auth?.uid;
    if (!claim || !uid || claim.student) {
      throw new HttpsError(
        'permission-denied',
        'Only a View as tab can do this.'
      );
    }
    try {
      const token = await refreshGoogleAccessTokenForUid(uid, {
        keepStoredOnFailure: true,
        scope: DRIVE_FILE_SCOPE,
        exactScope: true,
      });
      console.info('[viewAsDrive] token issued', {
        sid: claim.sid,
        by: claim.by,
        targetUid: uid,
      });
      return {
        available: true,
        accessToken: token.accessToken,
        expiresIn: token.expiresIn,
      };
    } catch (err) {
      if (isNeedsConsent(err)) return { available: false };
      throw err;
    }
  }
);

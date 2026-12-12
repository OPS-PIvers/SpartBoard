import './functionsInit';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { ANTHROPIC_API_KEY } from './secrets';
import { withDistrictCaller } from './districtScope';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { resolveCallerIsAdmin } from './aiGeneration';
import { claudeConfigured } from './aiRouter';
import { assertViewAsAllowed } from './viewAsGuard';

/** Admin Settings > Access > AI: whether a real Claude key is stored (never the key itself). */
export const getAiProviderStatusV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30,
    cors: ALLOWED_ORIGINS,
    secrets: [ANTHROPIC_API_KEY],
  },
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    if (!(await resolveCallerIsAdmin(admin.firestore(), request.auth.token)))
      throw new HttpsError('permission-denied', 'Admins only.');
    return { claudeConfigured: claudeConfigured() };
  })
);

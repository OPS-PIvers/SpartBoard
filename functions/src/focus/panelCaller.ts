import { trustedUserForEmail } from '../trustedSignIn';
import {
  DISTRICT_DOMAIN,
  EXTENSION_OAUTH_CLIENTS,
  ExtensionCallError,
  fetchTokenInfo,
  verifiedTokenEmail,
  type ExtensionDeps,
} from '../extensionAuth';
import type { FocusCaller } from './sessions';

const SIGN_IN = 'Sign in to Chrome with your Orono account.';

export interface PanelCallerDeps extends Pick<
  ExtensionDeps,
  'clientId' | 'tokenInfo'
> {
  userForEmail: typeof trustedUserForEmail;
}

const liveDeps = (): PanelCallerDeps => ({
  clientId: EXTENSION_OAUTH_CLIENTS[process.env.GCLOUD_PROJECT ?? ''] ?? '',
  tokenInfo: fetchTokenInfo,
  userForEmail: trustedUserForEmail,
});

export async function panelCaller(
  token: string,
  deps: PanelCallerDeps = liveDeps()
): Promise<FocusCaller> {
  if (!deps.clientId)
    throw new ExtensionCallError(503, 'Focus is not set up yet.');
  const email = await verifiedTokenEmail(token, deps, DISTRICT_DOMAIN, SIGN_IN);
  const user = await deps.userForEmail(email);
  if (!user)
    throw new ExtensionCallError(
      403,
      'Sign in to SpartBoard once, then try again.'
    );
  return {
    uid: user.uid,
    email,
    emailVerified: true,
    anonymous: false,
    studentRole: user.customClaims?.studentRole === true,
    name: user.displayName ?? null,
    claims: user.customClaims ?? {},
  };
}

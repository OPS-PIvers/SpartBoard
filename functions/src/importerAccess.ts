import {
  DISTRICT_DOMAIN,
  ExtensionCallError,
  verifiedTokenEmail,
  type TokenInfo,
} from './extensionAuth';

const SIGN_IN = 'Sign in to Chrome with your Orono account.';

export interface Importer {
  email: string;
  uid: string | null;
  enabled: boolean;
}

export interface ImporterDeps {
  clientId: string;
  tokenInfo: (token: string) => Promise<TokenInfo | null>;
  uidForEmail: (email: string) => Promise<string | null>;
  allowed: (email: string, uid: string | null) => Promise<boolean>;
}

export async function checkImporterAccess(
  token: string,
  deps: ImporterDeps,
  notSetUpMessage: string
): Promise<Importer> {
  if (!deps.clientId) throw new ExtensionCallError(503, notSetUpMessage);
  const email = await verifiedTokenEmail(token, deps, DISTRICT_DOMAIN, SIGN_IN);
  const uid = await deps.uidForEmail(email);
  return { email, uid, enabled: await deps.allowed(email, uid) };
}

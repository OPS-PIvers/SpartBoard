import { GoogleAuth } from 'google-auth-library';
import type * as admin from './firebaseAdmin';
import {
  DEFAULT_CLASSLINK_ORG_ID,
  normalizeEmailDomain,
} from './classlinkShared';
import { safeErr } from './safeLog';

export interface ClassLinkCreds {
  classlinkClientId: string;
  classlinkClientSecret: string;
  tenantUrl: string;
}

export interface ResolvedClassLinkCreds extends ClassLinkCreds {
  sourceOrgId: string;
}

export const ORG_CLASSLINK_COLLECTION = 'classlink_integration';
export const ORG_CLASSLINK_DOC_ID = 'config';

export const ORG_CLASSLINK_SECRET_NAME = /^CLASSLINK_ORG_[A-Z0-9_]{1,60}$/;

export interface OrgClassLinkConfig {
  orgId: string;
  enabled: boolean;
  tenantUrl: string;
  clientId: string;
  clientSecretName: string;
}

export class ClassLinkSourceUnavailable extends Error {
  constructor(
    readonly orgId: string,
    readonly reason:
      | 'disabled'
      | 'invalid-config'
      | 'secret-missing'
      | 'no-org'
      | 'ambiguous-domain'
  ) {
    super(`ClassLink for org ${orgId} is unavailable (${reason})`);
    this.name = 'ClassLinkSourceUnavailable';
  }
}

export function isClassLinkSourceUnavailable(
  err: unknown
): err is ClassLinkSourceUnavailable {
  return err instanceof ClassLinkSourceUnavailable;
}

const TENANT_HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.(oneroster|classlink)\.com$/;

export function orgClassLinkSecretName(orgId: string): string {
  return `CLASSLINK_ORG_${orgId.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
}

function normalizeTenantUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  if (url.search || url.hash || url.port) return null;
  if (!TENANT_HOST.test(url.hostname)) return null;
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

export function parseOrgClassLinkConfig(
  orgId: string,
  data: unknown
): OrgClassLinkConfig | null {
  if (!data || typeof data !== 'object') return null;
  if (!orgId || orgId.includes(':')) return null;
  const d = data as Record<string, unknown>;
  const tenantUrl = normalizeTenantUrl(d.tenantUrl);
  const clientId = typeof d.clientId === 'string' ? d.clientId.trim() : '';
  const clientSecretName =
    typeof d.clientSecretName === 'string' ? d.clientSecretName : '';
  if (
    !tenantUrl ||
    !clientId ||
    !ORG_CLASSLINK_SECRET_NAME.test(clientSecretName) ||
    clientSecretName !== orgClassLinkSecretName(orgId)
  ) {
    return null;
  }
  return {
    orgId,
    enabled: d.enabled !== false,
    tenantUrl,
    clientId,
    clientSecretName,
  };
}

export async function loadOrgClassLinkConfigs(
  db: admin.firestore.Firestore
): Promise<Map<string, OrgClassLinkConfig | null>> {
  const snap = await db.collectionGroup(ORG_CLASSLINK_COLLECTION).get();
  const out = new Map<string, OrgClassLinkConfig | null>();
  for (const doc of snap.docs) {
    const seg = doc.ref.path.split('/');
    if (
      seg.length !== 4 ||
      seg[0] !== 'organizations' ||
      seg[2] !== ORG_CLASSLINK_COLLECTION ||
      seg[3] !== ORG_CLASSLINK_DOC_ID
    ) {
      continue;
    }
    out.set(seg[1], parseOrgClassLinkConfig(seg[1], doc.data()));
  }
  return out;
}

let auth: GoogleAuth | null = null;

export async function readSecretManagerSecret(
  name: string
): Promise<string | null> {
  if (!ORG_CLASSLINK_SECRET_NAME.test(name)) return null;
  const project = process.env.GCLOUD_PROJECT;
  if (!project) return null;
  auth ??= new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  });
  try {
    const client = await auth.getClient();
    const res = await client.request<{ payload?: { data?: string } }>({
      url: `https://secretmanager.googleapis.com/v1/projects/${project}/secrets/${name}/versions/latest:access`,
      timeout: 10_000,
    });
    const data = res.data.payload?.data;
    return data
      ? Buffer.from(data, 'base64').toString('utf8').trim() || null
      : null;
  } catch (err) {
    const status = (err as { response?: { status?: number } }).response?.status;
    if (status === 404) return null;
    if (status === 403) {
      console.error(
        `[classlinkCredentials] no access to secret ${name}; grant secretAccessor to the functions service account`
      );
      return null;
    }
    throw err;
  }
}

export interface ClassLinkCredsResolverDeps {
  defaultCreds: () => ClassLinkCreds;
  loadConfigs: () => Promise<Map<string, OrgClassLinkConfig | null>>;
  orgIdsForDomain: (domainWithAt: string) => Promise<string[]>;
  readSecret: (name: string) => Promise<string | null>;
}

export function createClassLinkCredsResolver(
  deps: ClassLinkCredsResolverDeps
): (email: string) => Promise<ResolvedClassLinkCreds> {
  let configs: Promise<Map<string, OrgClassLinkConfig | null>> | null = null;
  const orgsByDomain = new Map<string, Promise<string[]>>();
  const credsByOrg = new Map<string, Promise<ResolvedClassLinkCreds>>();

  const credsForOrg = (
    orgId: string,
    config: OrgClassLinkConfig | null
  ): Promise<ResolvedClassLinkCreds> => {
    let hit = credsByOrg.get(orgId);
    if (!hit) {
      hit = (async () => {
        if (!config)
          throw new ClassLinkSourceUnavailable(orgId, 'invalid-config');
        if (!config.enabled)
          throw new ClassLinkSourceUnavailable(orgId, 'disabled');
        const secret = await deps.readSecret(config.clientSecretName);
        if (!secret)
          throw new ClassLinkSourceUnavailable(orgId, 'secret-missing');
        return {
          classlinkClientId: config.clientId,
          classlinkClientSecret: secret,
          tenantUrl: config.tenantUrl,
          sourceOrgId: orgId,
        };
      })();
      hit.catch((err: unknown) => {
        if (!isClassLinkSourceUnavailable(err)) credsByOrg.delete(orgId);
      });
      credsByOrg.set(orgId, hit);
    }
    return hit;
  };

  const defaults = (): ResolvedClassLinkCreds => ({
    ...deps.defaultCreds(),
    sourceOrgId: DEFAULT_CLASSLINK_ORG_ID,
  });

  return async (email) => {
    configs ??= deps.loadConfigs().catch((err: unknown) => {
      configs = null;
      throw err;
    });
    const all = await configs;
    if (all.size === 0) return defaults();
    const domain = normalizeEmailDomain(email);
    if (!domain) throw new ClassLinkSourceUnavailable('unknown', 'no-org');
    let orgs = orgsByDomain.get(domain);
    if (!orgs) {
      orgs = deps.orgIdsForDomain(domain);
      orgs.catch(() => orgsByDomain.delete(domain));
      orgsByDomain.set(domain, orgs);
    }
    const ids = [...new Set(await orgs)];
    if (ids.length === 0)
      throw new ClassLinkSourceUnavailable('unknown', 'no-org');
    if (ids.length > 1) {
      throw new ClassLinkSourceUnavailable(ids.join(','), 'ambiguous-domain');
    }
    const orgId = ids[0];
    if (!all.has(orgId)) return defaults();
    return credsForOrg(orgId, all.get(orgId) ?? null);
  };
}

export function liveClassLinkCredsResolver(
  db: admin.firestore.Firestore,
  defaultCreds: () => ClassLinkCreds
): (email: string) => Promise<ResolvedClassLinkCreds> {
  return createClassLinkCredsResolver({
    defaultCreds,
    loadConfigs: () => loadOrgClassLinkConfigs(db),
    orgIdsForDomain: async (domain) => {
      const snap = await db
        .collectionGroup('domains')
        .where('domain', '==', domain)
        .where('status', '==', 'verified')
        .get();
      return snap.docs
        .map((d) => d.ref.path.split('/'))
        .filter((seg) => seg.length === 4 && seg[0] === 'organizations')
        .map((seg) => seg[1]);
    },
    readSecret: async (name) => {
      try {
        return await readSecretManagerSecret(name);
      } catch (err) {
        console.error(
          '[classlinkCredentials] secret read failed:',
          safeErr(err)
        );
        throw err;
      }
    },
  });
}

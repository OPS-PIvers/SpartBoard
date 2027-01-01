import './functionsInit';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { GoogleAuth } from 'google-auth-library';
import * as admin from './firebaseAdmin';
import {
  LOOKUP_FAILED,
  districtCallerOf,
  resolveCallerOrgId,
  withDistrictCaller,
  type DistrictCaller,
} from './districtScope';
import { OPERATOR_ORG_ID } from './authz';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { resolveCallerIsAdmin } from './aiGeneration';
import { assertViewAsAllowed } from './viewAsGuard';
import { GL_TOURS_COLLECTION } from './glTours';
import { safeErr } from './safeLog';
import { authorPassesFlag } from './tourAuthors';
import type { PublicTourKind } from './tourPublicLinkModel';

type Firestore = admin.firestore.Firestore;
type Token = { email?: string; [k: string]: unknown };

export const FRESHSERVICE_FEATURE_ID = 'freshservice-sync';
export const LIVE_TOUR_FRESHSERVICE_FEATURE_ID = 'live-tour-freshservice';
export const FRESHSERVICE_CONFIG_DOC = 'freshservice/config';
export const FRESHSERVICE_ARTICLES = 'freshservice_articles';
export const FRESHSERVICE_SECRET = 'FRESHSERVICE_API_KEY';
export const MAX_ARTICLE_CHARS = 9_000_000;

export const DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.freshservice\.com$/;
const FOLDER_RE = /^[1-9]\d{0,17}$/;
const MAX_NAME_CHARS = 100;
const MAX_TERMS = 20;
const MAX_TAG_CHARS = 32;
const MAX_KEYWORD_CHARS = 64;
const MAX_LIST_PAGES = 5;
const FOLDER_LISTS_AT_ONCE = 5;
const SET_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export interface FreshserviceSite {
  domain: string;
  folderId: string;
}

export interface FreshserviceConfig extends FreshserviceSite {
  apiKey: string;
}

export interface FreshserviceStatus {
  domain: string;
  folderId: string;
  hasKey: boolean;
}

export type FreshserviceVisibility = 1 | 2 | 3;

export interface ArticleOptions {
  folderId: string;
  tags: string[];
  keywords: string[];
}

export interface ArticleRecord {
  articleId: number | null;
  folderId?: string;
  tags?: string[];
  keywords?: string[];
  status?: 1 | 2;
  url?: string;
}

export interface FreshserviceFolder {
  id: string;
  name: string;
  visibility: number;
}

export interface FreshserviceCategory {
  id: string;
  name: string;
  folders: FreshserviceFolder[];
}

export interface FreshserviceCatalog {
  ready: boolean;
  categories: FreshserviceCategory[];
  defaultFolderId: string;
  saved: ArticleOptions | null;
}

export type FreshserviceRequest =
  | { action: 'status' }
  | { action: 'save'; domain: string; folderId: string }
  | { action: 'catalog'; setId: string; kind?: 'live' }
  | { action: 'createCategory'; name: string; kind?: 'live' }
  | {
      action: 'createFolder';
      categoryId: string;
      name: string;
      visibility: FreshserviceVisibility;
      kind?: 'live';
    }
  | {
      action: 'send';
      setId: string;
      html: string;
      options?: ArticleOptions;
      kind?: 'live';
    };

const bad = (msg: string) => new HttpsError('invalid-argument', msg);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function parseTerms(v: unknown, what: string, maxChars: number): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw bad(`The ${what} are not valid.`);
  const tooMany = () => bad(`Use ${MAX_TERMS} ${what} or fewer.`);
  if (v.length > MAX_TERMS * 5) throw tooMany();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of v) {
    const term = str(raw).replace(/\s+/g, ' ');
    if (!term) continue;
    if (term.length > maxChars)
      throw bad(`Keep each of the ${what} to ${maxChars} characters.`);
    if (seen.has(term.toLowerCase())) continue;
    seen.add(term.toLowerCase());
    out.push(term);
    if (out.length > MAX_TERMS) throw tooMany();
  }
  return out;
}

function parseName(v: unknown): string {
  const name = str(v).replace(/\s+/g, ' ');
  if (!name) throw bad('Enter a name.');
  if (name.length > MAX_NAME_CHARS)
    throw bad(`Keep the name to ${MAX_NAME_CHARS} characters.`);
  return name;
}

function parseOptions(v: unknown): ArticleOptions | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'object') throw bad('The article settings are not valid.');
  const o = v as Record<string, unknown>;
  const folderId = str(o.folderId);
  if (!FOLDER_RE.test(folderId)) throw bad('Choose a folder.');
  return {
    folderId,
    tags: parseTerms(o.tags, 'tags', MAX_TAG_CHARS),
    keywords: parseTerms(o.keywords, 'keywords', MAX_KEYWORD_CHARS),
  };
}

function kindOf(v: unknown): { kind?: 'live' } {
  if (v === undefined || v === null || v === 'web') return {};
  if (v === 'live') return { kind: 'live' };
  throw bad('That tour kind is not valid.');
}

export function parseFreshserviceRequest(data: unknown): FreshserviceRequest {
  const d = (data && typeof data === 'object' ? data : {}) as Record<
    string,
    unknown
  >;
  if (d.action === 'status') return { action: 'status' };
  if (d.action === 'save') {
    const domain = str(d.domain)
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');
    const folderId = str(d.folderId);
    if (!DOMAIN_RE.test(domain)) throw bad('Enter a freshservice.com address.');
    if (!FOLDER_RE.test(folderId)) throw bad('Enter the folder number.');
    return { action: 'save', domain, folderId };
  }
  if (d.action === 'catalog') {
    const setId = str(d.setId);
    if (!SET_ID_RE.test(setId)) throw bad('That tour id is not valid.');
    return { action: 'catalog', setId, ...kindOf(d.kind) };
  }
  if (d.action === 'createCategory')
    return {
      action: 'createCategory',
      name: parseName(d.name),
      ...kindOf(d.kind),
    };
  if (d.action === 'createFolder') {
    const categoryId = str(d.categoryId);
    if (!FOLDER_RE.test(categoryId)) throw bad('Choose a category.');
    if (d.visibility !== 1 && d.visibility !== 2 && d.visibility !== 3)
      throw bad('Choose who can see the folder.');
    return {
      action: 'createFolder',
      categoryId,
      name: parseName(d.name),
      visibility: d.visibility,
      ...kindOf(d.kind),
    };
  }
  if (d.action === 'send') {
    const setId = str(d.setId);
    if (!SET_ID_RE.test(setId)) throw bad('That tour id is not valid.');
    if (typeof d.html !== 'string' || !d.html.trim())
      throw bad('The article is empty.');
    if (d.html.length > MAX_ARTICLE_CHARS)
      throw bad('The article is too large to send.');
    const options = parseOptions(d.options);
    return {
      action: 'send',
      setId,
      html: d.html,
      ...(options ? { options } : {}),
      ...kindOf(d.kind),
    };
  }
  throw bad('Unknown action.');
}

export interface FreshserviceDeps {
  isAdmin: (token: Token) => Promise<boolean>;
  allowed: (token: Token, uid: string) => Promise<boolean>;
  allowedLive: (token: Token, uid: string) => Promise<boolean>;
  isAuthor: (token: Token) => Promise<boolean>;
  loadSite: () => Promise<FreshserviceSite | null>;
  saveSite: (site: FreshserviceSite, by: string) => Promise<void>;
  loadApiKey: () => Promise<string | null>;
  publishedTitle: (
    setId: string,
    kind: PublicTourKind
  ) => Promise<string | null>;
  article: (setId: string) => Promise<ArticleRecord | null>;
  saveArticle: (
    setId: string,
    record: ArticleRecord & { articleId: number },
    by: string
  ) => Promise<void>;
  fetch: typeof fetch;
}

const statusOf = (
  site: FreshserviceSite | null,
  key: string | null
): FreshserviceStatus => ({
  domain: site?.domain ?? '',
  folderId: site?.folderId ?? '',
  hasKey: !!key,
});

async function loadConfig(
  deps: FreshserviceDeps
): Promise<FreshserviceConfig | null> {
  const site = await deps.loadSite();
  if (!site || !DOMAIN_RE.test(site.domain) || !FOLDER_RE.test(site.folderId))
    return null;
  const apiKey = await deps.loadApiKey();
  return apiKey ? { ...site, apiKey } : null;
}

async function callApi(
  deps: FreshserviceDeps,
  config: FreshserviceConfig,
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  body?: Record<string, unknown>
): Promise<{ status: number; json: unknown }> {
  const res = await deps.fetch(`https://${config.domain}/api/v2${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.apiKey}:X`).toString('base64')}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  });
  const json: unknown = await res.json().catch(() => null);
  return { status: res.status, json };
}

const articleIdOf = (json: unknown): number | null => {
  const id = (json as { article?: { id?: unknown } } | null)?.article?.id;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0
    ? id
    : null;
};

const articleStatusOf = (json: unknown): 1 | 2 =>
  (json as { article?: { status?: unknown } } | null)?.article?.status === 2
    ? 2
    : 1;

const idOf = (v: unknown): string | null =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? String(v) : null;

function assertOk(
  result: { status: number; json?: unknown },
  what: string,
  detail: Record<string, unknown> = {}
): void {
  if (result.status === 401 || result.status === 403) {
    const body = result.json as { code?: unknown; message?: unknown } | null;
    console.error(`[freshserviceV1] ${what} refused`, {
      status: result.status,
      code: typeof body?.code === 'string' ? body.code.slice(0, 100) : null,
      message:
        typeof body?.message === 'string' ? body.message.slice(0, 300) : null,
      ...detail,
    });
    throw new HttpsError(
      'permission-denied',
      'FreshService turned down the API key.'
    );
  }
  if (result.status >= 200 && result.status < 300) return;
  console.error(`[freshserviceV1] ${what} failed`, {
    status: result.status,
    ...detail,
  });
  throw new HttpsError(
    'unavailable',
    `FreshService answered ${result.status}.`
  );
}

async function listAll(
  deps: FreshserviceDeps,
  config: FreshserviceConfig,
  path: string,
  key: 'categories' | 'folders'
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let page = 1; page <= MAX_LIST_PAGES; page += 1) {
    const result = await callApi(
      deps,
      config,
      'GET',
      `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`
    );
    assertOk(result, 'list', { path });
    const got = (result.json as Record<string, unknown> | null)?.[key];
    const batch = Array.isArray(got)
      ? got.filter(
          (r): r is Record<string, unknown> => !!r && typeof r === 'object'
        )
      : [];
    rows.push(...batch);
    if (batch.length < 100) break;
  }
  return rows;
}

const savedOptions = (record: ArticleRecord | null): ArticleOptions | null =>
  record?.folderId && FOLDER_RE.test(record.folderId)
    ? {
        folderId: record.folderId,
        tags: record.tags ?? [],
        keywords: record.keywords ?? [],
      }
    : null;

export async function loadCatalog(
  setId: string,
  deps: FreshserviceDeps
): Promise<FreshserviceCatalog> {
  const config = await loadConfig(deps);
  if (!config)
    return { ready: false, categories: [], defaultFolderId: '', saved: null };
  const cats = await listAll(
    deps,
    config,
    '/solutions/categories',
    'categories'
  );
  const named = cats.flatMap((cat) => {
    const id = idOf(cat.id);
    return id ? [{ id, name: str(cat.name) }] : [];
  });
  const categories: FreshserviceCategory[] = [];
  for (let at = 0; at < named.length; at += FOLDER_LISTS_AT_ONCE) {
    const batch = await Promise.all(
      named.slice(at, at + FOLDER_LISTS_AT_ONCE).map(async ({ id, name }) => {
        const folders = await listAll(
          deps,
          config,
          `/solutions/folders?category_id=${id}`,
          'folders'
        );
        return {
          id,
          name,
          folders: folders.flatMap((f) => {
            const folderId = idOf(f.id);
            if (!folderId) return [];
            return [
              {
                id: folderId,
                name: str(f.name),
                visibility: typeof f.visibility === 'number' ? f.visibility : 0,
              },
            ];
          }),
        };
      })
    );
    categories.push(...batch);
  }
  return {
    ready: true,
    categories,
    defaultFolderId: config.folderId,
    saved: savedOptions(await deps.article(setId)),
  };
}

export async function createPlace(
  req: Extract<
    FreshserviceRequest,
    { action: 'createCategory' | 'createFolder' }
  >,
  deps: FreshserviceDeps
): Promise<{ id: string | null }> {
  const config = await loadConfig(deps);
  if (!config) return { id: null };
  const result =
    req.action === 'createFolder'
      ? await callApi(deps, config, 'POST', '/solutions/folders', {
          name: req.name,
          category_id: Number(req.categoryId),
          visibility: req.visibility,
        })
      : await callApi(deps, config, 'POST', '/solutions/categories', {
          name: req.name,
        });
  if (result.status === 400 || result.status === 409)
    throw new HttpsError(
      'invalid-argument',
      'FreshService turned that name down. It may already be in use.'
    );
  assertOk(result, req.action);
  const made = (result.json as Record<string, { id?: unknown }> | null)?.[
    req.action === 'createFolder' ? 'folder' : 'category'
  ];
  const id = idOf(made?.id);
  if (!id) throw new HttpsError('unavailable', 'FreshService sent no id back.');
  return { id };
}

export async function sendArticle(
  setId: string,
  html: string,
  by: string,
  deps: FreshserviceDeps,
  options?: ArticleOptions,
  kind: PublicTourKind = 'web'
): Promise<{ sent: true; articleId: number } | { sent: false }> {
  const config = await loadConfig(deps);
  if (!config) return { sent: false };
  const title = await deps.publishedTitle(setId, kind);
  if (title === null)
    throw new HttpsError(
      'failed-precondition',
      'Publish the tour before sending it.'
    );
  const record = await deps.article(setId);
  const existing = record?.articleId ?? null;
  const chosen = options ?? savedOptions(record);
  const folderId = chosen?.folderId ?? config.folderId;
  const tags = options?.tags ?? record?.tags;
  const keywords = options?.keywords ?? record?.keywords;
  const fields = {
    title: title.slice(0, 250) || (kind === 'live' ? 'Live tour' : 'Web tour'),
    description: html,
    folder_id: Number(folderId),
    ...(tags ? { tags } : {}),
    ...(keywords ? { keywords } : {}),
  };
  let result: { status: number; json: unknown } | null = null;
  if (existing) {
    result = await callApi(
      deps,
      config,
      'PUT',
      `/solutions/articles/${existing}`,
      fields
    );
    if (result.status === 404) result = null;
  }
  result ??= await callApi(deps, config, 'POST', '/solutions/articles', {
    ...fields,
    article_type: 1,
    status: 1,
  });
  assertOk(result, 'send', { setId });
  const id = articleIdOf(result.json);
  if (!id) {
    console.error('[freshserviceV1] send returned no article', { setId });
    throw new HttpsError('unavailable', 'FreshService sent no article back.');
  }
  await deps.saveArticle(
    setId,
    {
      articleId: id,
      ...(chosen ? { folderId } : {}),
      ...(tags ? { tags } : {}),
      ...(keywords ? { keywords } : {}),
      status: articleStatusOf(result.json),
      url: `https://${config.domain}/a/solutions/articles/${id}`,
    },
    by
  );
  return { sent: true, articleId: id };
}

export async function runFreshservice(
  req: FreshserviceRequest,
  uid: string,
  token: Token,
  deps: FreshserviceDeps
): Promise<
  | FreshserviceStatus
  | FreshserviceCatalog
  | { id: string | null }
  | { sent: boolean; articleId?: number }
> {
  const isAdmin = await deps.isAdmin(token);
  const live = 'kind' in req && req.kind === 'live';
  const ok = live
    ? isAdmin && (await deps.allowedLive(token, uid))
    : isAdmin
      ? await deps.allowed(token, uid)
      : await deps.isAuthor(token);
  if (!ok)
    throw new HttpsError(
      'permission-denied',
      'FreshService sync is not turned on for this account.'
    );
  if (req.action === 'save' && !isAdmin)
    throw new HttpsError(
      'permission-denied',
      'Only an admin can change the FreshService settings.'
    );
  const by = token.email ?? uid;
  if (req.action === 'status')
    return statusOf(await deps.loadSite(), await deps.loadApiKey());
  if (req.action === 'save') {
    const site = { domain: req.domain, folderId: req.folderId };
    await deps.saveSite(site, by);
    return statusOf(site, await deps.loadApiKey());
  }
  try {
    if (req.action === 'catalog') return await loadCatalog(req.setId, deps);
    if (req.action === 'createCategory' || req.action === 'createFolder')
      return await createPlace(req, deps);
    return await sendArticle(
      req.setId,
      req.html,
      by,
      deps,
      req.options,
      live ? 'live' : 'web'
    );
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error('[freshserviceV1] failed:', safeErr(error));
    throw new HttpsError('unavailable', "FreshService couldn't be reached.");
  }
}

const KEY_CACHE_MS = 5 * 60_000;
const MISSING_CACHE_MS = 15_000;
let keyCache: { key: string | null; at: number } | null = null;
let auth: GoogleAuth | null = null;

async function loadApiKeyFromSecretManager(
  now: number
): Promise<string | null> {
  if (
    keyCache &&
    now - keyCache.at < (keyCache.key ? KEY_CACHE_MS : MISSING_CACHE_MS)
  )
    return keyCache.key;
  const project = process.env.GCLOUD_PROJECT;
  if (!project) return null;
  auth ??= new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  });
  let key: string | null = null;
  try {
    const client = await auth.getClient();
    const res = await client.request<{ payload?: { data?: string } }>({
      url: `https://secretmanager.googleapis.com/v1/projects/${project}/secrets/${FRESHSERVICE_SECRET}/versions/latest:access`,
      timeout: 10_000,
    });
    const data = res.data.payload?.data;
    key = data
      ? Buffer.from(data, 'base64').toString('utf8').trim() || null
      : null;
  } catch (err) {
    const status = (err as { response?: { status?: number } }).response?.status;
    if (status !== 403 && status !== 404) {
      console.error('[freshserviceV1] secret read failed', status ?? '');
      return keyCache?.key ?? null;
    }
  }
  keyCache = { key, at: now };
  return key;
}

const orgOf = (orgId: unknown): string =>
  typeof orgId === 'string' && orgId !== '' ? orgId : OPERATOR_ORG_ID;

export function defaultDeps(
  db: Firestore,
  caller: DistrictCaller
): FreshserviceDeps {
  let found: Promise<string> | null = null;
  const callerDistrict = () =>
    (found ??= resolveCallerOrgId(db, caller, { strict: true }).then(
      (orgId) => {
        if (orgId === LOOKUP_FAILED)
          throw new HttpsError(
            'unavailable',
            "FreshService couldn't be reached."
          );
        return orgOf(orgId);
      }
    ));
  return {
    isAdmin: (token) => resolveCallerIsAdmin(db, token),
    isAuthor: async (token) =>
      token.email_verified === true &&
      authorPassesFlag(db, FRESHSERVICE_FEATURE_ID, token.email),
    allowed: async (token, uid) => {
      const { isGlobalFeatureGranted } = await import('./featureGrant');
      return isGlobalFeatureGranted(
        db,
        FRESHSERVICE_FEATURE_ID,
        token.email ?? null,
        uid
      );
    },
    allowedLive: async (token, uid) => {
      const { isGlobalFeatureGranted } = await import('./featureGrant');
      return isGlobalFeatureGranted(
        db,
        LIVE_TOUR_FRESHSERVICE_FEATURE_ID,
        token.email ?? null,
        uid
      );
    },
    loadSite: async () => {
      const d = (await db.doc(FRESHSERVICE_CONFIG_DOC).get()).data();
      return d ? { domain: str(d.domain), folderId: str(d.folderId) } : null;
    },
    saveSite: async (site, by) => {
      await db
        .doc(FRESHSERVICE_CONFIG_DOC)
        .set({ ...site, updatedBy: by, updatedAt: Date.now() });
    },
    loadApiKey: () => loadApiKeyFromSecretManager(Date.now()),
    publishedTitle: async (setId, kind) => {
      const snap = await db.collection(GL_TOURS_COLLECTION).doc(setId).get();
      if (!snap.exists || orgOf(snap.get('orgId')) !== (await callerDistrict()))
        return null;
      const web = snap.get('surface') === 'web';
      if (kind === 'live' ? web || snap.get('set.mode') !== 'tour' : !web)
        return null;
      return str(snap.get('set.title'));
    },
    article: async (setId) => {
      const d = (
        await db.collection(FRESHSERVICE_ARTICLES).doc(setId).get()
      ).data();
      if (!d || orgOf(d.orgId) !== (await callerDistrict())) return null;
      const terms = (v: unknown) =>
        Array.isArray(v)
          ? v.filter((t): t is string => typeof t === 'string')
          : undefined;
      const tags = terms(d.tags);
      const keywords = terms(d.keywords);
      return {
        articleId: typeof d.articleId === 'number' ? d.articleId : null,
        ...(str(d.folderId) ? { folderId: str(d.folderId) } : {}),
        ...(tags ? { tags } : {}),
        ...(keywords ? { keywords } : {}),
      };
    },
    saveArticle: async (setId, record, by) => {
      await db
        .collection(FRESHSERVICE_ARTICLES)
        .doc(setId)
        .set({
          ...record,
          orgId: await callerDistrict(),
          sentBy: by,
          sentAt: Date.now(),
        });
    },
    fetch: (...args) => fetch(...args),
  };
}

export const freshserviceV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    if (!request.auth?.uid)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    return runFreshservice(
      parseFreshserviceRequest(request.data),
      request.auth.uid,
      request.auth.token,
      defaultDeps(admin.firestore(), districtCallerOf(request.auth))
    );
  })
);

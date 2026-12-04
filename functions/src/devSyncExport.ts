// Prod-only: serves spartboard-dev's "Sync from prod" an allowlisted read of admin config and one admin's own materials.
import { onRequest } from 'firebase-functions/v2/https';
import { GoogleAuth, OAuth2Client } from 'google-auth-library';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { safeErr } from './safeLog';
import {
  CONFIG_COLLECTIONS,
  currentProjectId,
  DEV_SYNC_EXPORT_URL,
  isAdminMember,
  ORG_SUBCOLLECTIONS,
  PROD_PROJECT_ID,
  entriesWithChildren,
  listProdPage,
  restLister,
  SKETCH_DROPPED_FIELDS,
  SKETCHES_COLLECTION,
  stripProdOnlyFields,
  SYNCED_USER_COLLECTIONS,
  withoutFields,
  type ExportRequest,
  type MaterialsPage,
  type RestDocument,
} from './devSyncFromProd';

// The runtime identity of every spartboard-dev function; only its Google-signed ID tokens are accepted.
export const DEV_SYNC_CALLER =
  '258543092004-compute@developer.gserviceaccount.com';

// Prod accounts whose own materials may be copied to dev; any dev code can ask for these, so keep it to people who sync.
export const MATERIALS_SYNC_EMAILS: readonly string[] = [
  'paul.ivers@orono.k12.mn.us',
];

// Fields that never leave prod even inside an exported config doc (student emails).
export const EXPORT_DROPPED_FIELDS: Record<string, readonly string[]> = {
  'admin_settings/user_roles': ['students'],
};

const LIST_PAGE_SIZE = 300;
const MATERIALS_PAGE_SIZE = 20;
const PAGE_TOKEN = /^[A-Za-z0-9_\-+/=]{1,1024}$/;

const ORG_SUB_PATH = /^organizations\/([A-Za-z0-9_-]{1,128})\/([A-Za-z]+)$/;
const SYNCED = new Set<string>(SYNCED_USER_COLLECTIONS);
const CONFIG = new Set<string>(CONFIG_COLLECTIONS);
const ORG_SUBS = new Set<string>(ORG_SUBCOLLECTIONS);

type ListKind = 'whole' | 'sketches' | 'members';

/** Which filter a list path gets, or null when the path is not exportable. */
export function exportListKind(path: unknown): ListKind | null {
  if (typeof path !== 'string') return null;
  if (CONFIG.has(path) || path === 'organizations') return 'whole';
  if (path === SKETCHES_COLLECTION) return 'sketches';
  const m = ORG_SUB_PATH.exec(path);
  if (!m) return null;
  if (m[2] === 'members') return 'members';
  return ORG_SUBS.has(m[2]) ? 'whole' : null;
}

/** Checks the request body shape against the allowlists. */
export function parseExportRequest(body: unknown): ExportRequest | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (
    b.pageToken !== undefined &&
    !(typeof b.pageToken === 'string' && PAGE_TOKEN.test(b.pageToken))
  ) {
    return null;
  }
  const pageToken = b.pageToken;
  if (b.op === 'list' && exportListKind(b.path)) {
    return { op: 'list', path: b.path as string, pageToken };
  }
  if (
    b.op === 'materials' &&
    typeof b.email === 'string' &&
    b.email.length <= 320 &&
    !b.email.includes('/') &&
    typeof b.collection === 'string' &&
    SYNCED.has(b.collection)
  ) {
    return {
      op: 'materials',
      email: b.email.trim().toLowerCase(),
      collection: b.collection,
      pageToken,
    };
  }
  return null;
}

const idTokens = new OAuth2Client();

/** True when the bearer token is a Google-signed ID token for this endpoint from the dev functions identity. */
export async function isDevCaller(
  authorization: string | undefined
): Promise<boolean> {
  const idToken = /^Bearer (.+)$/.exec(authorization ?? '')?.[1];
  if (!idToken) return false;
  try {
    const ticket = await idTokens.verifyIdToken({
      idToken,
      audience: DEV_SYNC_EXPORT_URL,
    });
    const p = ticket.getPayload();
    return p?.email === DEV_SYNC_CALLER && p.email_verified === true;
  } catch {
    return false;
  }
}

async function firestoreToken(): Promise<string> {
  const token = await new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/datastore'],
  }).getAccessToken();
  if (!token) throw new Error('No Firestore token.');
  return token;
}

async function adminEmails(): Promise<Set<string>> {
  const snap = await admin.firestore().collection('admins').get();
  return new Set(snap.docs.map((d) => d.id.toLowerCase()));
}

function relPath(doc: RestDocument): string {
  return doc.name.split('/documents/')[1] ?? '';
}

/** The prod uid of a Google-signed-in account, or null; never trusts the user-writable users/{uid}.email field. */
async function prodUidFor(email: string): Promise<string | null> {
  try {
    const user = await admin.auth().getUserByEmail(email);
    const google = user.providerData.some((p) => p.providerId === 'google.com');
    return user.emailVerified && google ? user.uid : null;
  } catch {
    return null;
  }
}

export type ExportResult =
  { status: 200; body: unknown } | { status: 403 | 404 };

export async function runExport(
  req: ExportRequest,
  token: string
): Promise<ExportResult> {
  const list = restLister(token);
  if (req.op === 'list') {
    const page = await listProdPage(token, req.path, {
      pageToken: req.pageToken,
      pageSize: LIST_PAGE_SIZE,
    });
    let docs = page.documents ?? [];
    const kind = exportListKind(req.path);
    if (kind === 'members') {
      const admins = await adminEmails();
      docs = docs.filter((d) => isAdminMember(d, admins));
    }
    docs = docs.map((d): RestDocument => {
      const drop = [
        ...(kind === 'sketches' ? SKETCH_DROPPED_FIELDS : []),
        ...(EXPORT_DROPPED_FIELDS[relPath(d)] ?? []),
      ];
      return drop.length && d.fields
        ? { ...d, fields: withoutFields(d.fields, drop) }
        : d;
    });
    return {
      status: 200,
      body: { docs, nextPageToken: page.nextPageToken || undefined },
    };
  }
  if (!MATERIALS_SYNC_EMAILS.includes(req.email)) return { status: 403 };
  if (!(await adminEmails()).has(req.email)) return { status: 403 };
  const prodUid = await prodUidFor(req.email);
  if (!prodUid) return { status: 404 };
  const page = await listProdPage(token, `users/${prodUid}/${req.collection}`, {
    pageToken: req.pageToken,
    pageSize: MATERIALS_PAGE_SIZE,
  });
  const entries = await entriesWithChildren(
    list,
    page.documents ?? [],
    req.collection
  );
  const body: MaterialsPage = {
    prodUid,
    entries: entries.map((e) => ({
      path: e.path,
      fields: e.fields ? stripProdOnlyFields(req.collection, e.fields) : null,
    })),
    nextPageToken: page.nextPageToken || undefined,
  };
  return { status: 200, body };
}

export const devSyncExportV1 = onRequest(
  {
    memory: '1GiB',
    timeoutSeconds: 300,
    maxInstances: 2,
    invoker: 'public',
  },
  async (req, res) => {
    if (currentProjectId() !== PROD_PROJECT_ID || req.method !== 'POST') {
      res.status(404).send('Not found');
      return;
    }
    if (!(await isDevCaller(req.get('authorization')))) {
      res.status(403).send('Forbidden');
      return;
    }
    const parsed = parseExportRequest(req.body);
    if (!parsed) {
      res.status(400).send('Bad request');
      return;
    }
    try {
      const out = await runExport(parsed, await firestoreToken());
      if (out.status !== 200) {
        res
          .status(out.status)
          .send(out.status === 404 ? 'Not found' : 'Forbidden');
        return;
      }
      res.json(out.body);
    } catch (err) {
      console.error('devSyncExportV1 failed', safeErr(err));
      res.status(500).send('Export failed');
    }
  }
);

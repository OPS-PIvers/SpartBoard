// Dev-only: replaces the caller's own materials and the shared admin config in spartboard-dev with a fresh copy from prod. Read-only on prod.
import {
  onCall,
  HttpsError,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import { isLiveAdmin } from './authz';
import * as admin from './firebaseAdmin';
import { GoogleAuth } from 'google-auth-library';
import './functionsInit';
import { assertViewAsAllowed } from './viewAsGuard';

export const DEV_PROJECT_ID = 'spartboard-dev';
export const PROD_PROJECT_ID = 'spartboard';
// Prod-side export (devSyncExport.ts) that hands dev only allowlisted config and an admin's own materials.
export const DEV_SYNC_EXPORT_URL = `https://us-central1-${PROD_PROJECT_ID}.cloudfunctions.net/devSyncExportV1`;
const PROD_DOCS = `https://firestore.googleapis.com/v1/projects/${PROD_PROJECT_ID}/databases/(default)/documents`;

// The teacher's own materials and settings. OAuth tokens, assignments, PLC state and alert schedules (dev would email twice) stay out.
export const SYNCED_USER_COLLECTIONS = [
  'activity_wall_activities',
  'activity_wall_folders',
  'collections',
  'dashboards',
  'flashcard_folders',
  'flashcard_sets',
  'gradebook_classes',
  'gradebook_settings',
  'guided_learning',
  'guided_learning_folders',
  'mini_app_keys',
  'miniapp_folders',
  'miniapps',
  'music_stations',
  'notebooks',
  'pdfs',
  'plc_layouts',
  'projects',
  'projects_folders',
  'question_bank_folders',
  'question_banks',
  'quiz_folders',
  'quizzes',
  'rosters',
  'rubrics',
  'saved_widgets',
  'starterPacks',
  'userProfile',
  'video_activities',
  'video_activity_folders',
  'writing_assignments',
  'writing_folders',
] as const;

// Fields that never leave prod: inline roster names, and links to shares, linked collections and synced groups that exist only on prod.
export const DROPPED_FIELDS: Record<string, readonly string[]> = {
  rosters: ['students'],
  dashboards: [
    'linkedShareId',
    'linkedShareRole',
    'linkedShareHostName',
    'linkedShareHostUid',
    'linkedShareEnded',
  ],
  collections: [
    'linkedCollectionId',
    'linkedCollectionRole',
    'linkedCollectionEnded',
    'linkedSectionId',
  ],
  quizzes: ['sync'],
  question_banks: ['sync'],
  video_activities: ['sync'],
  flashcard_sets: ['publicShareId'],
};

export function stripProdOnlyFields(
  collection: string,
  fields: Record<string, RestValue>
): Record<string, RestValue> {
  const dropped = DROPPED_FIELDS[collection];
  if (!dropped) return fields;
  return Object.fromEntries(
    Object.entries(fields).filter(([key]) => !dropped.includes(key))
  );
}

// Nested subcollections copied under a synced doc: Drawing widget canvases live at dashboards/{id}/drawings/{widgetId}/pages/{pageId}/objects/{objectId}.
export const NESTED_COLLECTIONS: Record<string, string[]> = {
  dashboards: ['drawings'],
  drawings: ['pages'],
  pages: ['objects'],
};

export interface RestValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  bytesValue?: string;
  referenceValue?: string;
  geoPointValue?: { latitude?: number; longitude?: number };
  arrayValue?: { values?: RestValue[] };
  mapValue?: { fields?: Record<string, RestValue> };
}

export interface RestDocument {
  name: string;
  fields?: Record<string, RestValue>;
  createTime?: string;
}

export interface ProdEntry {
  path: string;
  fields: Record<string, RestValue> | null;
}

function toTimestamp(iso: string): admin.firestore.Timestamp {
  const match = /\.(\d+)Z$/.exec(iso);
  const nanos = match ? Number(match[1].padEnd(9, '0').slice(0, 9)) : 0;
  const seconds = Math.floor(Date.parse(iso.replace(/\.\d+Z$/, 'Z')) / 1000);
  return new admin.firestore.Timestamp(seconds, nanos);
}

// Converts a Firestore REST value to an Admin SDK value, swapping the prod uid for the dev uid in every string.
export function fromRestValue(
  value: RestValue,
  swapUid: (s: string) => string
): unknown {
  if ('nullValue' in value) return null;
  if (value.booleanValue !== undefined) return value.booleanValue;
  if (value.integerValue !== undefined) return Number(value.integerValue);
  if (value.doubleValue !== undefined) return value.doubleValue;
  if (value.timestampValue !== undefined)
    return toTimestamp(value.timestampValue);
  if (value.stringValue !== undefined) return swapUid(value.stringValue);
  if (value.bytesValue !== undefined)
    return Buffer.from(value.bytesValue, 'base64');
  if (value.referenceValue !== undefined) {
    const path = value.referenceValue.split('/documents/')[1] ?? '';
    return admin.firestore().doc(swapUid(path));
  }
  if (value.geoPointValue !== undefined) {
    return new admin.firestore.GeoPoint(
      value.geoPointValue.latitude ?? 0,
      value.geoPointValue.longitude ?? 0
    );
  }
  if (value.arrayValue !== undefined) {
    return (value.arrayValue.values ?? []).map((v) =>
      fromRestValue(v, swapUid)
    );
  }
  if (value.mapValue !== undefined) {
    return fromRestFields(value.mapValue.fields ?? {}, swapUid);
  }
  return null;
}

export function fromRestFields(
  fields: Record<string, RestValue>,
  swapUid: (s: string) => string
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(fields)) {
    out[swapUid(key)] = fromRestValue(v, swapUid);
  }
  return out;
}

// Lists one collection's docs; prod reads Firestore directly, dev goes through the prod export.
export type Lister = (
  path: string,
  showMissing?: boolean
) => Promise<RestDocument[]>;

export function restLister(token: string): Lister {
  return (path, showMissing) => listProdDocs(token, path, showMissing);
}

export type ExportRequest =
  | { op: 'list'; path: string; pageToken?: string }
  | {
      op: 'materials';
      email: string;
      collection: string;
      pageToken?: string;
    };

export interface MaterialsPage {
  prodUid: string;
  entries: ProdEntry[];
  nextPageToken?: string;
}

async function callProdExport<T>(body: ExportRequest): Promise<T> {
  const client = await new GoogleAuth().getIdTokenClient(DEV_SYNC_EXPORT_URL);
  try {
    const res = await client.request<T>({
      url: DEV_SYNC_EXPORT_URL,
      method: 'POST',
      data: body,
    });
    return res.data;
  } catch (err) {
    const status = (err as { response?: { status?: number } }).response?.status;
    if (status === 404 && body.op === 'materials') {
      throw new HttpsError(
        'not-found',
        `No prod account found for ${body.email}.`
      );
    }
    if (status === 403 && body.op === 'materials') {
      throw new HttpsError(
        'permission-denied',
        `Prod does not allow a materials sync for ${body.email}.`
      );
    }
    throw new HttpsError(
      'internal',
      `Prod export failed (${status ?? 'no response'}).`
    );
  }
}

const exportLister: Lister = async (path) => {
  const docs: RestDocument[] = [];
  let pageToken: string | undefined;
  do {
    const page = await callProdExport<{
      docs: RestDocument[];
      nextPageToken?: string;
    }>({ op: 'list', path, pageToken });
    docs.push(...page.docs);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return docs;
};

async function prodFetch<T>(
  token: string,
  url: string,
  body?: unknown
): Promise<T> {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new HttpsError(
      'internal',
      `Prod read failed (${res.status}): ${(await res.text()).slice(0, 200)}`
    );
  }
  return (await res.json()) as T;
}

export interface ProdPage {
  documents?: RestDocument[];
  nextPageToken?: string;
}

export function listProdPage(
  token: string,
  path: string,
  opts: { showMissing?: boolean; pageToken?: string; pageSize?: number } = {}
): Promise<ProdPage> {
  const { showMissing, pageToken, pageSize = 300 } = opts;
  return prodFetch<ProdPage>(
    token,
    `${PROD_DOCS}/${path}?pageSize=${pageSize}${showMissing ? '&showMissing=true' : ''}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`
  );
}

export async function listProdDocs(
  token: string,
  path: string,
  showMissing = false
): Promise<RestDocument[]> {
  const docs: RestDocument[] = [];
  let pageToken = '';
  do {
    const page = await listProdPage(token, path, { showMissing, pageToken });
    docs.push(...(page.documents ?? []));
    pageToken = page.nextPageToken ?? '';
  } while (pageToken);
  return docs;
}

// GCLOUD_PROJECT isn't guaranteed on gen2 functions; FIREBASE_CONFIG.projectId is (same chain as aiGeneration.ts).
export function currentProjectId(): string | undefined {
  if (process.env.GCLOUD_PROJECT) return process.env.GCLOUD_PROJECT;
  if (process.env.GOOGLE_CLOUD_PROJECT) return process.env.GOOGLE_CLOUD_PROJECT;
  try {
    const cfg = JSON.parse(process.env.FIREBASE_CONFIG ?? '{}') as {
      projectId?: string;
    };
    return cfg.projectId;
  } catch {
    return undefined;
  }
}

// Lists a prod collection and its allowlisted nested subcollections; drawings/{widgetId} parents may be missing docs.
export async function readProdTree(
  list: Lister,
  path: string,
  name: string
): Promise<ProdEntry[]> {
  return entriesWithChildren(list, await list(path, name === 'drawings'), name);
}

/** Each doc as an entry, followed by its allowlisted nested subcollections. */
export async function entriesWithChildren(
  list: Lister,
  docs: RestDocument[],
  name: string
): Promise<ProdEntry[]> {
  const entries: ProdEntry[] = [];
  for (const doc of docs) {
    const docPath = doc.name.split('/documents/')[1] ?? '';
    entries.push({
      path: docPath,
      fields: doc.createTime ? (doc.fields ?? {}) : null,
    });
    for (const child of NESTED_COLLECTIONS[name] ?? []) {
      entries.push(...(await readProdTree(list, `${docPath}/${child}`, child)));
    }
  }
  return entries;
}

async function assertDevAdmin(request: CallableRequest): Promise<{
  email: string;
  devUid: string;
  db: admin.firestore.Firestore;
}> {
  if (currentProjectId() !== DEV_PROJECT_ID) {
    throw new HttpsError(
      'failed-precondition',
      'This only runs in the dev project.'
    );
  }
  const email = request.auth?.token.email?.toLowerCase();
  if (!request.auth || !email || !request.auth.token.email_verified) {
    throw new HttpsError('unauthenticated', 'Sign in with Google first.');
  }
  const db = admin.firestore();
  if (!(await isLiveAdmin(db, email, request.auth.token))) {
    throw new HttpsError('permission-denied', 'Admins only.');
  }
  return { email, devUid: request.auth.uid, db };
}

export const syncMyMaterialsFromProdV1 = onCall(
  { memory: '512MiB', timeoutSeconds: 300, maxInstances: 2 },
  async (request): Promise<{ copied: Record<string, number> }> => {
    await assertViewAsAllowed(request);
    const { email, devUid, db } = await assertDevAdmin(request);
    // Read everything from prod first so a failed read never leaves a dev collection emptied.
    let prodUid = '';
    const prodByCollection = new Map<string, ProdEntry[]>();
    for (const name of SYNCED_USER_COLLECTIONS) {
      const entries: ProdEntry[] = [];
      let pageToken: string | undefined;
      do {
        const page = await callProdExport<MaterialsPage>({
          op: 'materials',
          email,
          collection: name,
          pageToken,
        });
        prodUid = page.prodUid;
        entries.push(...page.entries);
        pageToken = page.nextPageToken;
      } while (pageToken);
      prodByCollection.set(name, entries);
    }
    const swapUid = (s: string) => s.split(prodUid).join(devUid);

    const copied: Record<string, number> = {};
    for (const [name, entries] of prodByCollection) {
      const devCol = db.collection(`users/${devUid}/${name}`);
      const topPrefix = `users/${devUid}/${name}/`;
      const devEntries = entries.map((e) => ({ ...e, path: swapUid(e.path) }));
      const keep = new Set(
        devEntries
          .filter((e) => e.path.startsWith(topPrefix))
          .map((e) => e.path.slice(topPrefix.length))
          .filter((rest) => !rest.includes('/'))
      );
      // Clear stale dev docs and every nested subtree under the synced ones before rewriting.
      for (const ref of await devCol.listDocuments()) {
        if (!keep.has(ref.id)) {
          await db.recursiveDelete(ref);
        } else {
          for (const child of NESTED_COLLECTIONS[name] ?? []) {
            await db.recursiveDelete(ref.collection(child));
          }
        }
      }
      const writer = db.bulkWriter();
      try {
        for (const e of devEntries) {
          if (e.fields)
            void writer.set(
              db.doc(e.path),
              fromRestFields(stripProdOnlyFields(name, e.fields), swapUid)
            );
        }
      } finally {
        await writer.close();
      }
      copied[name] = keep.size;
    }
    return { copied };
  }
);

// Shared admin config mirrored whole (top-level docs only, so student-writable subcollections like announcements/*/pollVotes never come over).
export const CONFIG_COLLECTIONS = [
  'admins',
  'admin_settings',
  'feature_permissions',
  'global_permissions',
  'admin_backgrounds',
  'global_mini_apps',
  'global_music_stations',
  'global_pdfs',
  'global_weather',
  'global_video_activities',
  'instructional_routines',
  'help_center',
  'help_resources',
  'dashboard_templates',
  'announcements',
  'standards_catalog',
  'building_guided_learning',
  'building_guided_learning_index',
  'building_guided_learning_tours',
  'building_web_tours',
  'custom_widgets',
  'gradebook_district_configs',
  'grading_period_sets',
  'lunch_menus',
] as const;

// Organization subcollections mirrored whole; `members` copies admins only and never prunes.
export const ORG_SUBCOLLECTIONS = [
  'buildings',
  'domains',
  'roles',
  'studentPageConfig',
  'testClasses',
] as const;

// Never removed from dev even when prod lacks them, so a dev-only admin can't be locked out.
const NO_PRUNE = new Set(['admins']);

// Playground Sketches (UI_PLAYGROUND.md D8): prod copies overwrite dev ones by id; dev-only drafts stay. The picture lives in prod Storage, so the dev copy drops it until the Playground renders a new one.
export const SKETCHES_COLLECTION = 'playground_sketches';
export const SKETCH_DROPPED_FIELDS = ['picturePath', 'pictureUpdatedAt'];

// Kill switches forced off in dev regardless of prod's value.
export const DEV_OVERRIDES: Record<string, Record<string, unknown>> = {
  'admin_settings/classlink_sync': { enabled: false },
  // Dev ClassLink never counts a list, so enforce would refuse every dev class.
  'admin_settings/verified_classes_fill': { enforce: false },
};

const keepString = (s: string) => s;
const relPath = (doc: RestDocument) => doc.name.split('/documents/')[1] ?? '';
const docId = (doc: RestDocument) => doc.name.split('/').pop() ?? '';

export function isAdminMember(
  doc: RestDocument,
  adminEmails: Set<string>
): boolean {
  const email = (doc.fields?.email?.stringValue ?? docId(doc)).toLowerCase();
  return (
    adminEmails.has(email) && doc.fields?.roleId?.stringValue !== 'student'
  );
}

interface ConfigPlan {
  path: string;
  docs: RestDocument[];
  prune: boolean;
  dropFields?: readonly string[];
}

/** A prod doc's fields without the ones that must not reach dev. */
export function withoutFields(
  fields: Record<string, RestValue>,
  drop: readonly string[] = []
): Record<string, RestValue> {
  return Object.fromEntries(
    Object.entries(fields).filter(([k]) => !drop.includes(k))
  );
}

export async function readProdConfig(list: Lister): Promise<{
  orgs: RestDocument[];
  plan: ConfigPlan[];
}> {
  const plan: ConfigPlan[] = [];
  for (const name of CONFIG_COLLECTIONS) {
    plan.push({
      path: name,
      docs: await list(name),
      prune: !NO_PRUNE.has(name),
    });
  }
  plan.push({
    path: SKETCHES_COLLECTION,
    docs: await list(SKETCHES_COLLECTION),
    prune: false,
    dropFields: SKETCH_DROPPED_FIELDS,
  });
  const adminEmails = new Set(
    (plan.find((p) => p.path === 'admins')?.docs ?? []).map((d) =>
      docId(d).toLowerCase()
    )
  );
  const orgs = await list('organizations');
  for (const org of orgs) {
    const orgPath = relPath(org);
    for (const sub of ORG_SUBCOLLECTIONS) {
      plan.push({
        path: `${orgPath}/${sub}`,
        docs: await list(`${orgPath}/${sub}`),
        prune: true,
      });
    }
    plan.push({
      path: `${orgPath}/members`,
      docs: (await list(`${orgPath}/members`)).filter((m) =>
        isAdminMember(m, adminEmails)
      ),
      prune: false,
    });
  }
  return { orgs, plan };
}

export const syncConfigFromProdV1 = onCall(
  { memory: '1GiB', timeoutSeconds: 540, maxInstances: 1 },
  async (request): Promise<{ copied: Record<string, number> }> => {
    await assertViewAsAllowed(request);
    const { db } = await assertDevAdmin(request);
    // Read everything from prod first so a failed read never leaves dev config half-pruned.
    const { orgs, plan } = await readProdConfig(exportLister);

    const copied: Record<string, number> = {};
    const writer = db.bulkWriter();
    try {
      for (const org of orgs) {
        void writer.set(
          db.doc(relPath(org)),
          fromRestFields(org.fields ?? {}, keepString)
        );
      }
      for (const { path, docs, prune, dropFields } of plan) {
        if (prune) {
          const keep = new Set(docs.map(docId));
          for (const ref of await db.collection(path).listDocuments()) {
            if (!keep.has(ref.id)) void writer.delete(ref);
          }
        }
        for (const d of docs) {
          if (!d.createTime) continue;
          void writer.set(
            db.doc(relPath(d)),
            fromRestFields(
              withoutFields(d.fields ?? {}, dropFields),
              keepString
            )
          );
        }
        copied[path] = docs.length;
      }
    } finally {
      await writer.close();
    }
    for (const [path, data] of Object.entries(DEV_OVERRIDES)) {
      await db.doc(path).set(data, { merge: true });
    }
    return { copied };
  }
);

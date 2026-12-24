import { isLiveAdmin } from './authz';
import './functionsInit';
import { onRequest } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import { isDistrictStaffEmail } from './districtStaff';
import { trustedUidForEmail } from './trustedSignIn';
import { GL_TOURS_COLLECTION } from './glTours';
import { WEB_TOURS_FEATURE_ID, isWebTourPicturePath } from './mcp/webTourTools';
import { isWebTourSnapshot } from './mcp/webTours';
import {
  DISTRICT_DOMAIN,
  EXTENSION_OAUTH_CLIENTS,
  ExtensionCallError,
  bearerToken,
  fetchTokenInfo,
  verifiedTokenEmail,
  type ExtensionCaller,
  type ExtensionDeps,
  type TokenInfo,
} from './extensionAuth';
import { safeErr } from './safeLog';
import { isAllowedLocatorCss } from './webTourLocatorCss';
import { authorPassesFlag, isListedTourAuthor } from './tourAuthors';
import {
  MAX_STEPS,
  isMessage,
  isTargeted,
  listingOfSteps,
  playableSteps,
  storedListing,
  type TourListing,
} from './webTourListing';

export {
  DISTRICT_DOMAIN,
  EXTENSION_OAUTH_CLIENTS,
  ExtensionCallError,
  bearerToken,
  fetchTokenInfo,
  verifiedTokenEmail,
  type ExtensionCaller,
  type ExtensionDeps,
  type TokenInfo,
};

type Firestore = admin.firestore.Firestore;

export const MAX_PICTURE_CHARS = Math.ceil((5 * 1024 * 1024) / 3) * 4;
export const MAX_PICTURE_TOTAL_CHARS = 8 * 1024 * 1024;
const MAX_RUN_LIST = 50;
const MAX_RUN_STEP = 500;
const MAX_RUN_ID = 200;
const MAX_FIX_CHARS = 4000;
const PICTURE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const SET_ID = /^[A-Za-z0-9_-]{1,128}$/;

const fail = (status: number, message: string) =>
  new ExtensionCallError(status, message);

export async function verifyCaller(
  token: string,
  deps: ExtensionDeps
): Promise<ExtensionCaller> {
  if (!deps.clientId) throw fail(503, 'Web tours are not set up yet.');
  const email = await verifiedTokenEmail(
    token,
    deps,
    DISTRICT_DOMAIN,
    'Sign in to Chrome with your Orono account.'
  );
  const uid = await deps.uidForEmail(email);
  if (!(await deps.allowed(email, uid)))
    throw fail(403, "Web tours aren't available for your account yet.");
  return { email, uid };
}

interface StoredStep {
  id?: unknown;
  label?: unknown;
  text?: unknown;
  message?: unknown;
  web?: {
    urlPattern?: unknown;
    action?: unknown;
    locator?: unknown;
    picture?: {
      path?: unknown;
      w?: unknown;
      h?: unknown;
      target?: unknown;
      cssW?: unknown;
      markup?: unknown;
    };
    showWhen?: unknown;
    doneWhen?: unknown;
    openUrl?: unknown;
    pickAny?: unknown;
  };
}

type StepCondition = { kind: 'target' } | { kind: 'url'; pattern: string };

const conditionOf = (v: unknown): StepCondition | null => {
  if (!v || typeof v !== 'object') return null;
  const c = v as { kind?: unknown; pattern?: unknown };
  if (c.kind === 'target') return { kind: 'target' };
  if (
    c.kind === 'url' &&
    typeof c.pattern === 'string' &&
    c.pattern.startsWith('https://') &&
    c.pattern.length <= 2048
  )
    return { kind: 'url', pattern: c.pattern };
  return null;
};

interface StoredSnapshot {
  publishedAt?: unknown;
  listing?: unknown;
  set?: {
    title?: unknown;
    surface?: unknown;
    steps?: unknown;
    webStartUrl?: unknown;
  };
}

export const openablePage = (v: unknown): string | null => {
  if (typeof v !== 'string' || v.length > 2048 || v.includes('*')) return null;
  try {
    const url = new URL(v.trim());
    return url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      url.hostname
      ? url.href
      : null;
  } catch {
    return null;
  }
};

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export const CROSS_SITE_PROTOCOL = 14;

export const PICK_ANY_PROTOCOL = 16;

export const NEEDS_UPDATE_MESSAGE =
  'This tour needs a newer version of the SpartBoard extension. It updates on its own within a few hours, or close and reopen Chrome to get it now.';

const webSteps = (snap: StoredSnapshot): StoredStep[] =>
  playableSteps<StoredStep>(snap.set?.steps).slice(0, MAX_STEPS);

const listingOf = (snap: StoredSnapshot): TourListing =>
  storedListing(snap) ?? listingOfSteps(snap.set?.steps);

export function startHostOf(snap: StoredSnapshot): string | null {
  return listingOfSteps(snap.set?.steps).host;
}

export function needsCrossSite(snap: StoredSnapshot): boolean {
  return listingOfSteps(snap.set?.steps).crossSite;
}

export function callerProtocol(body: unknown): number {
  const p = (body as { protocol?: unknown } | null)?.protocol;
  return Number.isInteger(p) && (p as number) > 0 ? (p as number) : 0;
}

export function assertPlayable(snap: StoredSnapshot, protocol: number): void {
  if (protocol < CROSS_SITE_PROTOCOL && needsCrossSite(snap))
    throw new ExtensionCallError(403, NEEDS_UPDATE_MESSAGE, 'needs-update');
}

export interface ListedTour {
  id: string;
  title: string;
  host: string;
  steps: number;
  version: number;
}

export function listTours(
  docs: readonly { id: string; data: StoredSnapshot }[],
  protocol = 0
): ListedTour[] {
  return docs.flatMap(({ id, data }) => {
    const { host, steps, crossSite } = listingOf(data);
    const version = data.publishedAt;
    if (!isWebTourSnapshot(data) || !host || !Number.isInteger(version))
      return [];
    if (protocol < CROSS_SITE_PROTOCOL && crossSite) return [];
    return [
      {
        id,
        title: str(data.set?.title).slice(0, 500),
        host,
        steps,
        version: version as number,
      },
    ];
  });
}

export interface LoadedTourPicture {
  mime: string;
  data: string;
  w: number;
  h: number;
  target?: { x: number; y: number; w: number; h: number };
  cssW?: number;
  markup?: MarkupShape[];
}

type MarkupShape =
  | {
      id: string;
      kind: 'arrow';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
  | { id: string; kind: 'box'; x: number; y: number; w: number; h: number }
  | { id: string; kind: 'number'; x: number; y: number; n: number };

const MAX_MARKUP = 50;
const unit = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= -0.5 && v <= 1.5;

function markupOf(v: unknown): MarkupShape[] {
  if (!Array.isArray(v)) return [];
  const out: MarkupShape[] = [];
  for (const raw of v.slice(0, MAX_MARKUP)) {
    if (!raw || typeof raw !== 'object') continue;
    const s = raw as Record<string, unknown>;
    const id = str(s.id).slice(0, 64);
    if (!id) continue;
    if (s.kind === 'arrow' && [s.x1, s.y1, s.x2, s.y2].every(unit))
      out.push({
        id,
        kind: 'arrow',
        x1: s.x1 as number,
        y1: s.y1 as number,
        x2: s.x2 as number,
        y2: s.y2 as number,
      });
    else if (s.kind === 'box' && [s.x, s.y, s.w, s.h].every(unit))
      out.push({
        id,
        kind: 'box',
        x: s.x as number,
        y: s.y as number,
        w: s.w as number,
        h: s.h as number,
      });
    else if (
      s.kind === 'number' &&
      [s.x, s.y].every(unit) &&
      Number.isInteger(s.n) &&
      (s.n as number) >= 1 &&
      (s.n as number) <= 99
    )
      out.push({
        id,
        kind: 'number',
        x: s.x as number,
        y: s.y as number,
        n: s.n as number,
      });
  }
  return out;
}

function targetOf(v: unknown): LoadedTourPicture['target'] {
  const t = v as Record<string, unknown> | null;
  if (!t || typeof t !== 'object') return undefined;
  const { x, y, w, h } = t as Record<'x' | 'y' | 'w' | 'h', number>;
  const ok = [x, y, w, h].every(
    (n) => typeof n === 'number' && Number.isFinite(n)
  );
  return ok && x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1 && y + h <= 1
    ? { x, y, w, h }
    : undefined;
}

export type LoadedTourStep =
  | {
      id: string;
      label: string;
      text: string;
      web: { urlPattern: string; action: unknown; locator: unknown };
    }
  | { id: string; label: string; text: string; message: true };

export interface LoadedTour {
  setId: string;
  version: number;
  title: string;
  steps: LoadedTourStep[];
  pictures: Record<string, LoadedTourPicture>;
  startPage?: string;
  openUrls?: Record<string, string>;
  pickAny?: string[];
  conditions?: Record<
    string,
    { showWhen?: StepCondition; doneWhen?: StepCondition }
  >;
}

export function playableLocator(locator: unknown): unknown {
  if (!locator || typeof locator !== 'object' || Array.isArray(locator))
    return {};
  const { css, ...rest } = locator as Record<string, unknown>;
  return typeof css === 'string' && isAllowedLocatorCss(css)
    ? { ...rest, css }
    : rest;
}

export async function loadTour(
  setId: string,
  snap: StoredSnapshot | null,
  store: PictureStore,
  protocol = 0
): Promise<LoadedTour> {
  if (!snap || !isWebTourSnapshot(snap) || !startHostOf(snap))
    throw fail(404, 'That tour is no longer published.');
  assertPlayable(snap, protocol);
  const steps = webSteps(snap);
  const wanted: {
    id: string;
    path: string;
    w: number;
    h: number;
    target?: LoadedTourPicture['target'];
    cssW?: number;
    markup: MarkupShape[];
  }[] = [];
  for (const step of steps) {
    const pic = step.web?.picture;
    const path = str(pic?.path);
    const w = Number(pic?.w);
    const h = Number(pic?.h);
    if (!isWebTourPicturePath(setId, path) || !(w > 0) || !(h > 0)) continue;
    const cssW = Number(pic?.cssW);
    wanted.push({
      id: str(step.id),
      path,
      w,
      h,
      target: targetOf(pic?.target),
      markup: markupOf(pic?.markup),
      ...(cssW > 0 && cssW <= 10000 ? { cssW } : {}),
    });
  }
  const metas = await Promise.all(
    wanted.map((p) => store.meta(p.path).catch(() => null))
  );
  const accepted: ((typeof wanted)[number] & { mime: string })[] = [];
  let total = 0;
  wanted.forEach((p, i) => {
    const meta = metas[i];
    if (!meta || !PICTURE_TYPES.has(meta.mime)) return;
    if (meta.size > 5 * 1024 * 1024) return;
    const chars = Math.ceil(meta.size / 3) * 4;
    if (chars > MAX_PICTURE_CHARS || total + chars > MAX_PICTURE_TOTAL_CHARS)
      return;
    total += chars;
    accepted.push({ ...p, mime: meta.mime });
  });
  const datas = await Promise.all(
    accepted.map((p) => store.download(p.path).catch(() => null))
  );
  const pictures: Record<string, LoadedTourPicture> = {};
  accepted.forEach((p, i) => {
    const data = datas[i];
    if (!data || data.length > MAX_PICTURE_CHARS) return;
    pictures[p.id] = {
      mime: p.mime,
      data,
      w: p.w,
      h: p.h,
      ...(p.target ? { target: p.target } : {}),
      ...(p.cssW ? { cssW: p.cssW } : {}),
      ...(p.markup.length > 0 ? { markup: p.markup } : {}),
    };
  });
  const conditions: NonNullable<LoadedTour['conditions']> = {};
  for (const step of steps) {
    const showWhen = conditionOf(step.web?.showWhen);
    const doneWhen = conditionOf(step.web?.doneWhen);
    if (showWhen || doneWhen)
      conditions[str(step.id)] = {
        ...(showWhen ? { showWhen } : {}),
        ...(doneWhen ? { doneWhen } : {}),
      };
  }
  const openUrls: Record<string, string> = {};
  for (const step of steps) {
    const url = isTargeted(step) ? openablePage(step.web?.openUrl) : null;
    if (url) openUrls[str(step.id)] = url;
  }
  const pickAny =
    protocol >= PICK_ANY_PROTOCOL
      ? steps
          .filter((step) => isTargeted(step) && step.web?.pickAny === true)
          .map((step) => str(step.id))
      : [];
  const startPage = openablePage(snap.set?.webStartUrl);
  return {
    ...(pickAny.length > 0 ? { pickAny } : {}),
    ...(Object.keys(conditions).length > 0 ? { conditions } : {}),
    ...(Object.keys(openUrls).length > 0 ? { openUrls } : {}),
    ...(startPage ? { startPage } : {}),
    setId,
    version: Number(snap.publishedAt) || 0,
    title: str(snap.set?.title),
    steps: steps.map((step): LoadedTourStep => {
      const base = {
        id: str(step.id),
        label: str(step.label),
        text: str(step.text),
      };
      if (isMessage(step)) return { ...base, message: true };
      return {
        ...base,
        web: {
          urlPattern: str(step.web?.urlPattern),
          action: step.web?.action,
          locator: playableLocator(step.web?.locator),
        },
      };
    }),
    pictures,
  };
}

export interface StoredRun {
  v: number;
  startedAt: number;
  furthest: number;
  done: boolean;
  exit?: number;
  misses: string[];
  surface: 'web';
  weak: string[];
  fixes?: Record<string, unknown>;
  admin?: true;
}

const isInt = (v: unknown): v is number => Number.isInteger(v);
const isIdList = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.length <= MAX_RUN_LIST &&
  v.every((s) => typeof s === 'string' && s.length <= MAX_RUN_ID);

export function parseRun(raw: unknown, isAdmin: boolean): StoredRun {
  const d = (raw ?? {}) as Record<string, unknown>;
  const fixes = d.fixes ?? {};
  const fixesOk =
    !!fixes &&
    typeof fixes === 'object' &&
    !Array.isArray(fixes) &&
    Object.keys(fixes).length <= MAX_RUN_LIST &&
    Object.entries(fixes).every(
      ([id, v]) =>
        id.length <= MAX_RUN_ID &&
        !!v &&
        typeof v === 'object' &&
        JSON.stringify(v).length <= MAX_FIX_CHARS
    );
  if (
    !isInt(d.v) ||
    !isInt(d.startedAt) ||
    !isInt(d.furthest) ||
    d.furthest < 0 ||
    d.furthest > MAX_RUN_STEP ||
    typeof d.done !== 'boolean' ||
    (d.exit !== undefined && !isInt(d.exit)) ||
    !isIdList(d.misses) ||
    !isIdList(d.weak ?? []) ||
    !fixesOk
  )
    throw fail(400, 'That run is malformed.');
  const fixMap = fixes as Record<string, unknown>;
  return {
    v: d.v,
    startedAt: d.startedAt,
    furthest: d.furthest,
    done: d.done,
    ...(isInt(d.exit) ? { exit: d.exit } : {}),
    misses: d.misses,
    surface: 'web',
    weak: (d.weak ?? []) as string[],
    ...(Object.keys(fixMap).length ? { fixes: fixMap } : {}),
    ...(isAdmin ? { admin: true as const } : {}),
  };
}

export function parseSetId(body: unknown): string {
  const setId = str((body as { setId?: unknown } | null)?.setId);
  if (!SET_ID.test(setId)) throw fail(400, 'Malformed tour id.');
  return setId;
}

function defaultDeps(db: Firestore): ExtensionDeps {
  return {
    clientId: EXTENSION_OAUTH_CLIENTS[process.env.GCLOUD_PROJECT ?? ''] ?? '',
    tokenInfo: fetchTokenInfo,
    uidForEmail: trustedUidForEmail,
    allowed: async (email, uid) => {
      const staff =
        (await isDistrictStaffEmail(db, email)) ||
        (await isLiveAdmin(db, email));
      if (!staff) return false;
      const { isGlobalFeatureGranted } = await import('./featureGrant');
      return (
        (await isGlobalFeatureGranted(
          db,
          WEB_TOURS_FEATURE_ID,
          email,
          uid ?? ''
        )) || authorPassesFlag(db, WEB_TOURS_FEATURE_ID, email)
      );
    },
    isAdmin: async (email) =>
      (await isLiveAdmin(db, email)) || isListedTourAuthor(db, email),
  };
}

export type PictureStore = {
  meta: (path: string) => Promise<{ mime: string; size: number } | null>;
  download: (path: string) => Promise<string>;
};

const pictureStore: PictureStore = {
  async meta(path) {
    const [meta] = await admin.storage().bucket().file(path).getMetadata();
    const size = Number(meta.size ?? 0);
    return { mime: String(meta.contentType ?? ''), size };
  },
  async download(path) {
    const [data] = await admin.storage().bucket().file(path).download();
    return data.toString('base64');
  },
};

type Handler = (
  body: unknown,
  caller: ExtensionCaller,
  db: Firestore,
  deps: ExtensionDeps
) => Promise<unknown>;

const extensionEndpoint = (handler: Handler, memory: '256MiB' | '512MiB') =>
  onRequest(
    { memory, timeoutSeconds: 60, invoker: 'public', maxInstances: 20 },
    async (req, res) => {
      try {
        if (req.method !== 'POST') throw fail(405, 'Use POST.');
        const db = admin.firestore();
        const deps = defaultDeps(db);
        const caller = await verifyCaller(
          bearerToken(req.get('authorization')),
          deps
        );
        res.json(await handler(req.body, caller, db, deps));
      } catch (error) {
        if (error instanceof ExtensionCallError) {
          res.status(error.status).json({
            error: error.message,
            ...(error.code ? { code: error.code } : {}),
          });
          return;
        }
        console.error('[webTourExtension] failed:', safeErr(error));
        res.status(500).json({ error: 'Something went wrong.' });
      }
    }
  );

const HEADER_FIELDS = ['publishedAt', 'set.title', 'set.surface'];

async function writeBackListing(
  doc: admin.firestore.DocumentSnapshot
): Promise<void> {
  const data = doc.data() as StoredSnapshot | undefined;
  const at = data?.publishedAt;
  if (!data || !Number.isInteger(at) || !doc.updateTime) return;
  try {
    await doc.ref.update(
      { listing: { at, ...listingOfSteps(data.set?.steps) } },
      { lastUpdateTime: doc.updateTime }
    );
  } catch (error) {
    console.warn('[webTourExtension] listing not saved:', safeErr(error));
  }
}

export async function readListedTours(
  db: Firestore
): Promise<{ id: string; data: StoredSnapshot }[]> {
  const snap = await db
    .collection(GL_TOURS_COLLECTION)
    .where('set.surface', '==', 'web')
    .select(...HEADER_FIELDS, 'listing')
    .get();
  const unlisted = snap.docs.filter((d) => !storedListing(d.data()));
  const withSteps = unlisted.length
    ? await db.getAll(...unlisted.map((d) => d.ref), {
        fieldMask: [...HEADER_FIELDS, 'set.steps'],
      })
    : [];
  await Promise.all(withSteps.map(writeBackListing));
  const reread = new Map(withSteps.map((d) => [d.id, d.data()]));
  return snap.docs.map((d) => ({
    id: d.id,
    data: reread.get(d.id) ?? d.data(),
  }));
}

export const webToursListV1 = extensionEndpoint(
  async (body, caller, db, deps) => {
    return {
      tours: listTours(await readListedTours(db), callerProtocol(body)),
      admin: await deps.isAdmin(caller.email),
    };
  },
  '256MiB'
);

export const webTourLoadV1 = extensionEndpoint(async (body, _caller, db) => {
  const setId = parseSetId(body);
  const snap = await db.collection(GL_TOURS_COLLECTION).doc(setId).get();
  const loaded = await loadTour(
    setId,
    snap.exists ? (snap.data() as StoredSnapshot) : null,
    pictureStore,
    callerProtocol(body)
  );
  if ((body as { link?: unknown }).link !== true) return loaded;
  const { defaultPublicLinkDeps, workingLinkTokenFor } =
    await import('./tourPublicLink');
  const link = await workingLinkTokenFor(
    setId,
    defaultPublicLinkDeps(db)
  ).catch(() => null);
  return link ? { ...loaded, link } : loaded;
}, '512MiB');

export const webTourRunV1 = extensionEndpoint(
  async (body, caller, db, deps) => {
    const setId = parseSetId(body);
    if (!caller.uid) return { recorded: false };
    const run = parseRun(
      (body as { run?: unknown }).run,
      await deps.isAdmin(caller.email)
    );
    const tourRef = db.collection(GL_TOURS_COLLECTION).doc(setId);
    const tour = await tourRef.get();
    if (!tour.exists || !isWebTourSnapshot(tour.data()))
      throw fail(404, 'That tour is no longer published.');
    await tourRef.collection('runs').doc(caller.uid).set(run);
    return { recorded: true };
  },
  '256MiB'
);

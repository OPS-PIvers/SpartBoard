import { isLiveAdmin } from './authz';
import './functionsInit';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import { isAiTeacherCaller, type AiCallerToken } from './aiCallerGate';
import { GL_TOURS_COLLECTION } from './glTours';
import { countPublicView } from './tourCounts';
import { assertViewAsAllowed } from './viewAsGuard';
import {
  MAX_PUBLIC_PICTURE_BYTES,
  PUBLIC_LINKS_DOC,
  PUBLIC_LINKS_SUBCOLLECTION,
  PUBLIC_STEP_ID_RE,
  PUBLIC_TOKEN_RE,
  kindOf,
  parseLinkRecord,
  pictureFingerprint,
  publicTourOf,
  sniffImage,
  type PublicLinkOffReason,
  type PublicLinkRecord,
  type PublicTour,
  type PublicTourKind,
} from './tourPublicLinkModel';
import { isListedTourAuthor } from './tourAuthors';
import { hostingClientKey } from './clientKey';

const CONTROL_IDS = new Set(['_meta', '_lock']);

export interface PublicLinkDeps {
  findLink: (
    token: string
  ) => Promise<{ setId: string; record: PublicLinkRecord } | null>;
  loadPublished: (setId: string) => Promise<unknown>;
  isAdmin: (email: string, kind: PublicTourKind) => Promise<boolean>;
  latchOff: (setId: string, reason: PublicLinkOffReason) => Promise<void>;
  bucket: string;
  pictureGeneration: (path: string) => Promise<string | null>;
  readPicture: (path: string, generation: string) => Promise<Uint8Array | null>;
  countView?: (setId: string) => Promise<void>;
}

const latch = async (
  deps: PublicLinkDeps,
  setId: string,
  reason: PublicLinkOffReason
) => {
  await deps.latchOff(setId, reason).catch((err: unknown) => {
    logger.warn('[tourPublicLink] latch failed', { err: String(err) });
  });
};

export async function resolvePublicTour(
  token: unknown,
  deps: PublicLinkDeps,
  only?: string
) {
  if (typeof token !== 'string' || !PUBLIC_TOKEN_RE.test(token)) return null;
  const link = await deps.findLink(token);
  if (!link || link.record.off) return null;
  const { setId, record } = link;
  if (!(await deps.isAdmin(record.confirmedBy, record.kind))) {
    await latch(deps, setId, 'confirmer');
    return null;
  }
  const published = await deps.loadPublished(setId);
  if (!published) return null;
  if (kindOf(published) !== record.kind) return null;
  if (pictureFingerprint(published) !== record.fingerprint) {
    await latch(deps, setId, 'pictures');
    return null;
  }
  const served = publicTourOf(setId, published, deps.bucket);
  if (!served) return null;
  const paths =
    only === undefined
      ? [...served.sources.values()]
      : [served.sources.get(only)].filter((p): p is string => !!p);
  const current = await Promise.all(
    paths.map((p) => deps.pictureGeneration(p))
  );
  if (
    paths.some(
      (p, i) => !record.pictures[p] || current[i] !== record.pictures[p]
    )
  ) {
    await latch(deps, setId, 'pictures');
    return null;
  }
  return { setId, record, ...served };
}

type ResolvedPublicTour = NonNullable<
  Awaited<ReturnType<typeof resolvePublicTour>>
>;

export const RESOLVE_REUSE_MS = 10_000;
const passed = new Map<string, { at: number; value: ResolvedPublicTour }>();

async function resolveShared(
  token: string,
  deps: PublicLinkDeps,
  now: () => number
): Promise<ResolvedPublicTour | null> {
  const hit = passed.get(token);
  if (hit && now() - hit.at < RESOLVE_REUSE_MS) return hit.value;
  passed.delete(token);
  const value = await resolvePublicTour(token, deps);
  if (!value) return null;
  passed.set(token, { at: now(), value });
  if (passed.size > 200) passed.delete(passed.keys().next().value as string);
  return value;
}

export type PublicResponse =
  | { status: 200; tour: PublicTour }
  | { status: 200; picture: { bytes: Uint8Array; mime: string } }
  | { status: 404 };

export async function handlePublicRequest(
  query: { t?: unknown; p?: unknown },
  deps: PublicLinkDeps,
  now: () => number = Date.now
): Promise<PublicResponse> {
  if (typeof query.t !== 'string' || !PUBLIC_TOKEN_RE.test(query.t))
    return { status: 404 };
  let stepId: string | undefined;
  if (query.p !== undefined) {
    if (typeof query.p !== 'string' || !PUBLIC_STEP_ID_RE.test(query.p))
      return { status: 404 };
    stepId = query.p;
  }
  const resolved = await resolveShared(query.t, deps, now).catch(
    (err: unknown) => {
      logger.error('[tourPublicLink] check failed', { err: String(err) });
      return null;
    }
  );
  if (!resolved) return { status: 404 };
  if (stepId === undefined) {
    await deps.countView?.(resolved.setId);
    return { status: 200, tour: resolved.tour };
  }
  const path = resolved.sources.get(stepId);
  if (!path) return { status: 404 };
  const bytes = await deps
    .readPicture(path, resolved.record.pictures[path] ?? '')
    .catch(() => null);
  const mime = bytes ? sniffImage(bytes) : null;
  return bytes && mime
    ? { status: 200, picture: { bytes, mime } }
    : { status: 404 };
}

export async function guardPublicLink(
  setId: string,
  deps: Pick<PublicLinkDeps, 'loadPublished' | 'latchOff'> & {
    getLink: (setId: string) => Promise<PublicLinkRecord | null>;
  }
): Promise<'kept' | 'off' | 'none'> {
  const record = await deps.getLink(setId);
  if (!record || record.off) return 'none';
  const published = await deps.loadPublished(setId);
  if (!published) {
    await deps.latchOff(setId, 'unpublished');
    return 'off';
  }
  if (
    kindOf(published) === record.kind &&
    pictureFingerprint(published) === record.fingerprint
  )
    return 'kept';
  await deps.latchOff(setId, 'pictures');
  return 'off';
}

export const RATE_WINDOW_MS = 60_000;
export const RATE_PER_CLIENT = 600;
export const RATE_PER_INSTANCE = 3000;
const hits = new Map<string, number[]>();
let instanceHits: number[] = [];

export function rateLimited(client: string, now: number): boolean {
  instanceHits = instanceHits.filter((t) => now - t < RATE_WINDOW_MS);
  if (instanceHits.length >= RATE_PER_INSTANCE) return true;
  const mine = (hits.get(client) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (mine.length >= RATE_PER_CLIENT) {
    hits.set(client, mine);
    return true;
  }
  mine.push(now);
  hits.set(client, mine);
  instanceHits.push(now);
  if (hits.size > 5000) hits.delete(hits.keys().next().value as string);
  return false;
}

export const __resetRateLimitForTests = () => {
  hits.clear();
  instanceHits = [];
};

export const __resetResolveCacheForTests = () => passed.clear();

interface WorkingLinkDeps {
  getLink: (setId: string) => Promise<PublicLinkRecord | null>;
}

const linksOf = (db: admin.firestore.Firestore) =>
  db.doc(PUBLIC_LINKS_DOC).collection(PUBLIC_LINKS_SUBCOLLECTION);

export function defaultPublicLinkDeps(
  db: admin.firestore.Firestore
): PublicLinkDeps & WorkingLinkDeps {
  const bucket = admin.storage().bucket();
  return {
    async findLink(token) {
      const snap = await linksOf(db).where('token', '==', token).limit(2).get();
      if (snap.size !== 1) return null;
      const record = parseLinkRecord(snap.docs[0].data());
      return record ? { setId: snap.docs[0].id, record } : null;
    },
    async getLink(setId) {
      const snap = await linksOf(db).doc(setId).get();
      return snap.exists ? parseLinkRecord(snap.data()) : null;
    },
    async loadPublished(setId) {
      const snap = await db.collection(GL_TOURS_COLLECTION).doc(setId).get();
      return snap.exists ? ((snap.get('set') as unknown) ?? null) : null;
    },
    async isAdmin(email, kind) {
      return (
        !!email &&
        ((await isLiveAdmin(db, email)) ||
          (kind === 'web' && (await isListedTourAuthor(db, email))))
      );
    },
    countView: (setId) => countPublicView(db, setId),
    async latchOff(setId, reason) {
      await linksOf(db)
        .doc(setId)
        .update({ off: { reason, at: Date.now() } });
    },
    bucket: bucket.name,
    async pictureGeneration(path) {
      try {
        const [meta] = await bucket.file(path).getMetadata();
        return meta.generation === undefined ? null : String(meta.generation);
      } catch (err) {
        if ((err as { code?: unknown }).code === 404) return null;
        throw err;
      }
    },
    async readPicture(path, generation) {
      const file = bucket.file(path, { generation });
      const [meta] = await file.getMetadata();
      if (Number(meta.size ?? 0) > MAX_PUBLIC_PICTURE_BYTES) return null;
      const [data] = await file.download();
      return new Uint8Array(data);
    },
  };
}

export const OK_CACHE = 'private, max-age=60';
export const NOT_FOUND_CACHE = 'no-store';

export const tourPublicStepsV1 = onRequest(
  {
    memory: '512MiB',
    timeoutSeconds: 30,
    invoker: 'public',
    maxInstances: 10,
    concurrency: 20,
  },
  async (req, res) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    if (req.method !== 'GET') {
      res.set('Allow', 'GET').status(405).end();
      return;
    }
    if (
      rateLimited(
        hostingClientKey(req.get('x-forwarded-for'), req.ip),
        Date.now()
      )
    ) {
      res.set('Cache-Control', NOT_FOUND_CACHE).set('Retry-After', '60');
      res.status(429).json({ error: 'busy' });
      return;
    }
    try {
      const out = await handlePublicRequest(
        { t: req.query.t, p: req.query.p },
        defaultPublicLinkDeps(admin.firestore())
      );
      if (out.status === 404) {
        res
          .set('Cache-Control', NOT_FOUND_CACHE)
          .status(404)
          .json({ error: 'not-found' });
      } else if ('tour' in out) {
        res.set('Cache-Control', OK_CACHE).status(200).json(out.tour);
      } else {
        res
          .set('Cache-Control', OK_CACHE)
          .set('Content-Type', out.picture.mime)
          .status(200)
          .send(Buffer.from(out.picture.bytes));
      }
    } catch (err) {
      logger.error('[tourPublicLink] failed', { err: String(err) });
      res
        .set('Cache-Control', NOT_FOUND_CACHE)
        .status(404)
        .json({ error: 'not-found' });
    }
  }
);

export async function startSetIdFor(
  token: unknown,
  isStaff: () => Promise<boolean>,
  deps: PublicLinkDeps
): Promise<string | null> {
  if (typeof token !== 'string' || !PUBLIC_TOKEN_RE.test(token)) return null;
  if (!(await isStaff())) return null;
  const resolved = await resolvePublicTour(token, deps).catch(() => null);
  return resolved?.record.kind === 'web' ? resolved.setId : null;
}

export async function workingLinkTokenFor(
  setId: string,
  deps: PublicLinkDeps & WorkingLinkDeps
): Promise<string | null> {
  const record = await deps.getLink(setId);
  if (!record || record.off || record.kind !== 'web') return null;
  const resolved = await resolvePublicTour(record.token, deps);
  return resolved?.setId === setId ? record.token : null;
}

export const tourPublicLinkStartV1 = onCall(
  { memory: '256MiB', timeoutSeconds: 30, maxInstances: 10 },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in required.');
    const db = admin.firestore();
    const token = request.auth.token as AiCallerToken;
    const setId = await startSetIdFor(
      (request.data as { token?: unknown } | null)?.token,
      () => isAiTeacherCaller(db, token),
      defaultPublicLinkDeps(db)
    );
    if (!setId) throw new HttpsError('not-found', 'Tour not found.');
    return { setId };
  }
);

export const tourPublicLinkGuard = onDocumentWritten(
  {
    document: `${GL_TOURS_COLLECTION}/{setId}`,
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    const { setId } = event.params;
    if (CONTROL_IDS.has(setId)) return;
    const result = await guardPublicLink(
      setId,
      defaultPublicLinkDeps(admin.firestore())
    );
    if (result === 'off')
      logger.info('[tourPublicLink] link off after publish', { setId });
  }
);

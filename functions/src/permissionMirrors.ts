import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import * as admin from './firebaseAdmin';
import { excludedEmails } from './permissionExclusion';

if (!admin.apps.length) {
  admin.initializeApp();
}

type Kind = 'feature' | 'global';
const PUBLIC: Record<Kind, string> = {
  feature: 'feature_permissions_public',
  global: 'global_permissions_public',
};

export const betaEmails = (
  d: Record<string, unknown> | undefined
): string[] => {
  const raw = d?.betaUsers;
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw
        .filter((e): e is string => typeof e === 'string')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    ),
  ];
};

/** Admin-only config keys per doc that only functions read; scripts/backfill-permission-mirrors.mjs repeats this list. */
export const PRIVATE_CONFIG_KEYS: Readonly<Record<string, readonly string[]>> =
  {
    lunchCount: ['submissionUrl', 'schumannSheetId', 'intermediateSheetId'],
  };

/** Beta and excluded emails and private config stripped: the mirror every signed-in caller may read. */
export const publicView = (d: Record<string, unknown>, id?: string) => {
  const rest: Record<string, unknown> = { ...d, betaUsers: [] };
  delete rest.excludedUsers;
  const hidden = id ? PRIVATE_CONFIG_KEYS[id] : undefined;
  if (hidden && rest.config && typeof rest.config === 'object') {
    const config = { ...(rest.config as Record<string, unknown>) };
    for (const k of hidden) delete config[k];
    rest.config = config;
  }
  return rest;
};

const canonical = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object' && !(v instanceof Date))
    return Object.fromEntries(
      Object.keys(v as Record<string, unknown>)
        .sort()
        .map((k) => [k, canonical((v as Record<string, unknown>)[k])])
    );
  return v;
};

/** True when both docs exist and differ in nothing but `betaUsers`. */
export const sameExceptBeta = (
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined
): boolean => {
  if (!a || !b) return false;
  const strip = (d: Record<string, unknown>) => {
    const rest = { ...d };
    delete rest.betaUsers;
    return JSON.stringify(canonical(rest));
  };
  return strip(a) === strip(b);
};

/** Re-reads the live source so stale/reordered events cannot overwrite newer state. */
export async function sync(
  kind: Kind,
  id: string,
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined
) {
  const db = admin.firestore();
  const srcPath = `${kind === 'feature' ? 'feature_permissions' : 'global_permissions'}/${id}`;
  const liveSnap = await db.doc(srcPath).get();
  const live = liveSnap.exists ? liveSnap.data() : undefined;
  const pub = db.collection(PUBLIC[kind]).doc(id);
  if (live) await pub.set(publicView(live, id));
  else await pub.delete();
  // Each person's grant doc holds their own beta grants and their own exclusions.
  const FV = FieldValue;
  const updates = new Map<string, Record<string, unknown>>();
  // A Beta-list-only write (a teacher opting in or out) touches only the emails that moved, not the whole list.
  const listOnly =
    sameExceptBeta(before, after) &&
    betaEmails(before).join() !== betaEmails(after).join();
  const track = (
    field: string,
    emails: (d: Record<string, unknown> | undefined) => string[]
  ) => {
    const now = new Set(emails(live));
    const was = new Set(emails(before));
    const then = new Set(emails(after));
    for (const e of new Set([...was, ...then, ...now])) {
      if (listOnly && was.has(e) && then.has(e) && now.has(e)) continue;
      updates.set(e, {
        ...updates.get(e),
        [field]: now.has(e) ? FV.arrayUnion(id) : FV.arrayRemove(id),
      });
    }
  };
  track(kind === 'feature' ? 'features' : 'global', betaEmails);
  track(
    kind === 'feature' ? 'excludedFeatures' : 'excludedGlobal',
    excludedEmails
  );
  await Promise.all(
    [...updates].map(([e, update]) =>
      db.collection('beta_grants').doc(e).set(update, { merge: true })
    )
  );
}

const OPTS = { retry: true } as const;

export const featurePermissionsMirror = onDocumentWritten(
  { document: 'feature_permissions/{id}', ...OPTS },
  (event) =>
    sync(
      'feature',
      event.params.id,
      event.data?.before.data(),
      event.data?.after.data()
    )
);

export const globalPermissionsMirror = onDocumentWritten(
  { document: 'global_permissions/{id}', ...OPTS },
  (event) =>
    sync(
      'global',
      event.params.id,
      event.data?.before.data(),
      event.data?.after.data()
    )
);

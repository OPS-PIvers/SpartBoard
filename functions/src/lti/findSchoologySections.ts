// Schoology auto-link: pair each of the caller's ClassLink classes with the
// Schoology section whose SIS id is that class (docs/plans/shipped/SCHOOLOGY_AUTO_LINK.md).
//
//   ltiFindSchoologySectionsV1 — {} lists one row per class; { rosterIds } links
//                                those classes after checking each one again.
//
// The SIS match (`section_school_code === classlinkClassId`) stands in for the
// student-overlap check. The caller must still be an active NRPS Instructor of
// the section. A co-teacher gets their own link; nobody else's link changes.

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as admin from '../firebaseAdmin';

import { getLtiPlatformConfig, NRPS_SCOPE } from './config';
import { ALLOWED_ORIGINS } from '../classlinkShared';
import { getAgsAccessToken } from './ags';
import { fetchNrpsMembership } from './nrps';
import { schoologySectionUrls } from './lineItems';
import { LTI_COURSE_LINKS_COLLECTION } from './courseLinkEndpoints';
import { linkContextId } from './courseLinkStore';
import {
  isActiveInstructor,
  saveSectionLink,
  taughtLinkableRosters,
  type OwnedRoster,
} from './linkSectionByUrl';
import { assertViewAsAllowed } from '../viewAsGuard';
import { isDistrictTeacher } from './teacherAuth';
import {
  getGradingPeriod,
  getSectionBySisId,
  type SchoologyApiCredentials,
  type SchoologySection,
} from '../schoology/restClient';
import { safeErr } from '../safeLog';

const LTI_TOOL_PRIVATE_KEY = defineSecret('LTI_TOOL_PRIVATE_KEY');
const SCHOOLOGY_API_CONSUMER_KEY = defineSecret('SCHOOLOGY_API_CONSUMER_KEY');
const SCHOOLOGY_API_CONSUMER_SECRET = defineSecret(
  'SCHOOLOGY_API_CONSUMER_SECRET'
);
const CLASSLINK_CLIENT_ID = defineSecret('CLASSLINK_CLIENT_ID');
const CLASSLINK_CLIENT_SECRET = defineSecret('CLASSLINK_CLIENT_SECRET');
const CLASSLINK_TENANT_URL = defineSecret('CLASSLINK_TENANT_URL');

const MAX_CLASSES = 60;
const CONCURRENCY = 5;
/** Find returns the rows finished by then; the callable's own timeout is 120 s. */
export const FIND_BUDGET_MS = 90_000;
// Link mode stops starting writes here so the 120 s callable returns what it linked.
export const LINK_FIND_BUDGET_MS = 75_000;
export const LINK_DEADLINE_MS = 105_000;
const ROSTER_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export type FoundStatus = 'ready' | 'linked' | 'none' | 'not-teacher' | 'error';

export interface FoundRow {
  rosterId: string;
  status: FoundStatus;
  contextId?: string;
  contextTitle?: string | null;
  periodTitle?: string | null;
  /** The section this class is linked to now, when linking would replace it. */
  replacesTitle?: string | null;
  /** The caller's other roster this section is linked to now; linking moves it here. */
  movesFromRosterId?: string | null;
  replaced?: string[];
  replacedIds?: string[];
  error?: string;
}

interface CallerLink {
  contextId: string;
  rosterId: string | null;
  classlinkClassId: string | null;
  contextTitle: string | null;
}

/** Run `fn` a few at a time; an item not finished by `until` (epoch ms) gets `late(item)`. */
export async function inBatches<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  until: number,
  late: (item: T) => R
): Promise<R[]> {
  const out = new Array<R>(items.length);
  const done = new Array<boolean>(items.length).fill(false);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length && Date.now() < until) {
      const i = next++;
      out[i] = await fn(items[i]);
      done[i] = true;
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker)
    ),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, Math.max(0, until - Date.now()));
    }),
  ]);
  clearTimeout(timer);
  next = items.length;
  return items.map((item, i) => (done[i] ? out[i] : late(item)));
}

function restCreds(): SchoologyApiCredentials | null {
  const creds = {
    consumerKey: SCHOOLOGY_API_CONSUMER_KEY.value().trim(),
    consumerSecret: SCHOOLOGY_API_CONSUMER_SECRET.value().trim(),
  };
  if (
    !creds.consumerKey ||
    !creds.consumerSecret ||
    /placeholder/i.test(creds.consumerKey)
  ) {
    return null;
  }
  return creds;
}

/** One roster per ClassLink class (the most recently synced), at most MAX_CLASSES. */
export function onePerClass(rosters: OwnedRoster[]): OwnedRoster[] {
  const byClass = new Map<string, OwnedRoster>();
  for (const r of rosters) {
    if (!r.classlinkClassId) continue;
    const prev = byClass.get(r.classlinkClassId);
    if (!prev || r.syncedAt > prev.syncedAt) {
      byClass.set(r.classlinkClassId, r);
    }
  }
  return [...byClass.values()].slice(0, MAX_CLASSES);
}

async function callerLinks(
  db: admin.firestore.Firestore,
  uid: string
): Promise<CallerLink[]> {
  const snap = await db
    .collection(LTI_COURSE_LINKS_COLLECTION)
    .where('teacherUid', '==', uid)
    .get();
  const str = (v: unknown): string | null =>
    typeof v === 'string' && v ? v : null;
  return snap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    return {
      contextId: linkContextId(d.id, data),
      rosterId: str(data.rosterId),
      classlinkClassId: str(data.classlinkClassId),
      contextTitle: str(data.contextTitle),
    };
  });
}

/** Rows for `rosters`: each class's section and whether the caller may link it. */
async function findRows(
  db: admin.firestore.Firestore,
  callerUid: string,
  email: string,
  creds: SchoologyApiCredentials,
  rosters: OwnedRoster[],
  until: number
): Promise<FoundRow[]> {
  const sections = await inBatches(
    rosters,
    async (r) => {
      try {
        const s = await getSectionBySisId(creds, r.classlinkClassId as string);
        const matches =
          !!s &&
          s.sisId.toLowerCase() ===
            (r.classlinkClassId as string).toLowerCase();
        return { section: matches ? s : null, failed: false };
      } catch (err) {
        console.warn(
          `[ltiFindSections] REST lookup failed for ${r.rosterId}:`,
          safeErr(err)
        );
        return { section: null, failed: true };
      }
    },
    until,
    () => ({ section: null, failed: true })
  );

  const sectionIds = [
    ...new Set(
      sections.map((x) => x.section?.id).filter((id): id is string => !!id)
    ),
  ];

  // Shared across rows; a failed request is retried by the next row instead of failing them all.
  let tokenRequest: Promise<string> | null = null;
  const nrpsToken = (): Promise<string> =>
    (tokenRequest ??= getLtiPlatformConfig(db)
      .then((cfg) =>
        getAgsAccessToken({
          clientId: cfg.clientId,
          tokenUrl: cfg.tokenUrl,
          privatePem: LTI_TOOL_PRIVATE_KEY.value(),
          scopes: [NRPS_SCOPE],
        })
      )
      .catch((err: unknown) => {
        tokenRequest = null;
        throw err;
      }));
  const instructorOf = new Map<
    string,
    { ok: boolean; title: string | null } | null
  >();
  // Co-teachers each link their own class, so every section is checked against NRPS.
  await inBatches(
    sectionIds,
    async (id) => {
      try {
        const { members, contextTitle } = await fetchNrpsMembership(
          schoologySectionUrls(id).membershipUrl,
          await nrpsToken()
        );
        instructorOf.set(id, {
          ok: isActiveInstructor(members, email),
          title: contextTitle,
        });
      } catch (err) {
        console.warn(
          `[ltiFindSections] NRPS read failed for ${id}:`,
          safeErr(err)
        );
        instructorOf.set(id, null);
      }
    },
    until,
    () => undefined
  );

  const periodIds = [
    ...new Set(
      sections.flatMap((x) => x.section?.gradingPeriodIds.slice(0, 1) ?? [])
    ),
  ];
  const periodTitle = new Map<string, string>();
  await inBatches(
    periodIds,
    async (id) => {
      try {
        const p = await getGradingPeriod(creds, id);
        if (p?.title) periodTitle.set(id, p.title);
      } catch {
        // A missing period title only hides the semester label.
      }
    },
    until,
    () => undefined
  );

  const links = await callerLinks(db, callerUid);
  const linkFor = (r: OwnedRoster): CallerLink | undefined =>
    links.find(
      (l) =>
        l.rosterId === r.rosterId ||
        (!!r.classlinkClassId && l.classlinkClassId === r.classlinkClassId)
    );

  // An older link may lack its rosterId; it still flags the move, by class or as unknown.
  const movesFrom = (sectionId: string, r: OwnedRoster): string | null => {
    const l = links.find(
      (x) =>
        x.contextId === sectionId &&
        x.rosterId !== r.rosterId &&
        x.classlinkClassId !== r.classlinkClassId
    );
    if (!l) return null;
    return (
      l.rosterId ??
      rosters.find(
        (x) => !!l.classlinkClassId && x.classlinkClassId === l.classlinkClassId
      )?.rosterId ??
      'unknown'
    );
  };

  return rosters.map((r, i): FoundRow => {
    const { section, failed } = sections[i];
    if (!section) {
      return { rosterId: r.rosterId, status: failed ? 'error' : 'none' };
    }
    const s: SchoologySection = section;
    const nrps = instructorOf.get(s.id);
    const current = linkFor(r);
    const base = {
      rosterId: r.rosterId,
      contextId: s.id,
      contextTitle: nrps?.title ?? (s.title || null),
      periodTitle: s.gradingPeriodIds[0]
        ? (periodTitle.get(s.gradingPeriodIds[0]) ?? null)
        : null,
    };
    if (current?.contextId === s.id) return { ...base, status: 'linked' };
    if (nrps === undefined || nrps === null)
      return { ...base, status: 'error' };
    // Only the caller's own sections carry ids and titles.
    if (!nrps.ok) return { rosterId: r.rosterId, status: 'not-teacher' };
    return {
      ...base,
      status: 'ready',
      replacesTitle: current
        ? (current.contextTitle ?? 'another section')
        : null,
      movesFromRosterId: movesFrom(s.id, r),
    };
  });
}

export const ltiFindSchoologySectionsV1 = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    timeoutSeconds: 120,
    secrets: [
      LTI_TOOL_PRIVATE_KEY,
      SCHOOLOGY_API_CONSUMER_KEY,
      SCHOOLOGY_API_CONSUMER_SECRET,
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
    ],
  },
  async (request) => {
    await assertViewAsAllowed(request);
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    const email = request.auth.token.email;
    if (!email || !(await isDistrictTeacher(request.auth.token))) {
      throw new HttpsError('permission-denied', 'Teacher account required.');
    }
    const callerUid = request.auth.uid;
    const data = (request.data ?? {}) as { rosterIds?: unknown };
    let rosterIds: string[] | null = null;
    if (data.rosterIds !== undefined) {
      if (
        !Array.isArray(data.rosterIds) ||
        data.rosterIds.length === 0 ||
        data.rosterIds.length > MAX_CLASSES ||
        !data.rosterIds.every(
          (id): id is string => typeof id === 'string' && ROSTER_ID_RE.test(id)
        )
      ) {
        throw new HttpsError('invalid-argument', 'Invalid classes.');
      }
      rosterIds = [...new Set(data.rosterIds)];
    }

    const db = admin.firestore();
    const creds = restCreds();
    if (!creds) {
      throw new HttpsError(
        'failed-precondition',
        'Schoology isn’t connected yet. Ask an admin.'
      );
    }

    // Roster docs are client-written; only classes ClassLink says the caller teaches are looked up.
    const {
      rosters: owned,
      uncertain,
      dropped,
    } = await taughtLinkableRosters(db, callerUid, email, {
      tenantUrl: CLASSLINK_TENANT_URL.value(),
      clientId: CLASSLINK_CLIENT_ID.value(),
      clientSecret: CLASSLINK_CLIENT_SECRET.value(),
    });
    if (rosterIds === null) {
      const rows = await findRows(
        db,
        callerUid,
        email,
        creds,
        onePerClass(owned),
        Date.now() + FIND_BUDGET_MS
      );
      // A class ClassLink couldn't confirm shows as not checked, with nothing looked up.
      const unchecked: FoundRow[] = uncertain
        ? onePerClass(dropped).map((r) => ({
            rosterId: r.rosterId,
            status: 'error',
          }))
        : [];
      return { rows: [...rows, ...unchecked] };
    }

    if (uncertain && dropped.some((r) => rosterIds.includes(r.rosterId))) {
      throw new HttpsError(
        'unavailable',
        'Couldn’t check your ClassLink classes. Try again.'
      );
    }
    const wanted = onePerClass(
      owned.filter((r) => rosterIds.includes(r.rosterId))
    );
    const linkStart = Date.now();
    const rows = await findRows(
      db,
      callerUid,
      email,
      creds,
      wanted,
      linkStart + LINK_FIND_BUDGET_MS
    );
    const results: FoundRow[] = [];
    for (const [i, row] of rows.entries()) {
      if (row.status !== 'ready' || !row.contextId) {
        results.push(row);
        continue;
      }
      if (Date.now() - linkStart > LINK_DEADLINE_MS) {
        results.push({ ...row, status: 'error' });
        continue;
      }
      try {
        const replaced = await saveSectionLink(
          db,
          callerUid,
          row.contextId,
          wanted[i],
          row.contextTitle ?? null,
          'sis'
        );
        results.push({ ...row, status: 'linked', ...replaced });
      } catch {
        results.push({
          ...row,
          status: 'error',
        });
      }
    }
    for (const id of rosterIds) {
      if (!wanted.some((r) => r.rosterId === id)) {
        results.push({
          rosterId: id,
          status: 'error',
          error: 'You can only link one of your own classes.',
        });
      }
    }
    return { rows: results };
  }
);

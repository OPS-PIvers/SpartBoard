import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as admin from '../firebaseAdmin';

import { getLtiPlatformConfig, NRPS_SCOPE } from './config';
import { ALLOWED_ORIGINS } from '../classlinkShared';
import { getAgsAccessToken } from './ags';
import { fetchNrpsMembers } from './nrps';
import {
  QUIZ_SESSIONS_COLLECTION,
  VIDEO_ACTIVITY_SESSIONS_COLLECTION,
  LTI_SESSION_MEMBERSHIPS_COLLECTION,
  LTI_SEEN_SECTIONS_SUBCOLLECTION,
  USERS_COLLECTION,
  dropLinkedSectionPeriod,
  type LtiSessionKind,
  contextOwnedBy,
} from './nrpsStore';
import { classroomAddonNet } from '../classroomAddonAuth';
import { assertViewAsAllowed } from '../viewAsGuard';
import { isDistrictTeacher } from './teacherAuth';
import { loadAuthorizedTestClassIds } from '../verifiedClasses';
import { schoologySectionUrls } from './lineItems';
import {
  LTI_COURSE_LINKS_COLLECTION,
  deleteLegacyLink,
  deleteTeacherLink,
  isActiveInstructor,
  linkContextId,
  writeTeacherLink,
} from './courseLinkStore';
import { safeErr } from '../safeLog';
import { taughtClassLinkClassIds } from './taughtClasses';

export { LTI_COURSE_LINKS_COLLECTION } from './courseLinkStore';

export interface LinkedClass {
  rosterId: string | null;
  classlinkClassId: string | null;
  testClassId: string | null;
}

export function linksSameClass(
  link: Record<string, unknown>,
  cls: LinkedClass
): boolean {
  const str = (v: unknown): string | null =>
    typeof v === 'string' && v ? v : null;
  return (
    (!!cls.rosterId && str(link.rosterId) === cls.rosterId) ||
    (!!cls.classlinkClassId &&
      str(link.classlinkClassId) === cls.classlinkClassId) ||
    (!!cls.testClassId && str(link.testClassId) === cls.testClassId)
  );
}

export interface ReplacedLinks {
  replaced: string[];
  replacedIds: string[];
}

export async function dropOtherLinksForClass(
  db: admin.firestore.Firestore,
  teacherUid: string,
  keepContextId: string,
  cls: LinkedClass
): Promise<ReplacedLinks> {
  try {
    const snap = await db
      .collection(LTI_COURSE_LINKS_COLLECTION)
      .where('teacherUid', '==', teacherUid)
      .get();
    const stale = snap.docs.filter(
      (d) =>
        linkContextId(d.id, d.data()) !== keepContextId &&
        linksSameClass(d.data(), cls)
    );
    if (stale.length === 0) return { replaced: [], replacedIds: [] };
    for (const d of stale) {
      await deleteTeacherLink(db, teacherUid, linkContextId(d.id, d.data()));
    }
    return {
      replaced: stale.map((d) => {
        const t = d.data().contextTitle as unknown;
        return typeof t === 'string' && t ? t : 'a Schoology section';
      }),
      replacedIds: stale.map((d) => linkContextId(d.id, d.data())),
    };
  } catch (err) {
    console.warn('[lti] dropping replaced course links failed', safeErr(err));
    return { replaced: [], replacedIds: [] };
  }
}

const MAX_MATCH_CANDIDATES = 60;

const LTI_TOOL_PRIVATE_KEY = defineSecret('LTI_TOOL_PRIVATE_KEY');
const CLASSLINK_CLIENT_ID = defineSecret('CLASSLINK_CLIENT_ID');
const CLASSLINK_CLIENT_SECRET = defineSecret('CLASSLINK_CLIENT_SECRET');
const CLASSLINK_TENANT_URL = defineSecret('CLASSLINK_TENANT_URL');

function sessionCollectionForKind(kind: LtiSessionKind): string {
  return kind === 'va'
    ? VIDEO_ACTIVITY_SESSIONS_COLLECTION
    : QUIZ_SESSIONS_COLLECTION;
}

interface SeenContext {
  contextTitle: string | null;
  membershipUrl: string | null;
}

async function assertOwnsSchoologyContext(
  db: admin.firestore.Firestore,
  callerUid: string,
  sessionId: string,
  kind: LtiSessionKind,
  contextId: string
): Promise<SeenContext> {
  const sessSnap = await db
    .collection(sessionCollectionForKind(kind))
    .doc(sessionId)
    .get();
  const sessTeacherUid =
    typeof sessSnap.data()?.teacherUid === 'string'
      ? (sessSnap.data()?.teacherUid as string)
      : '';
  if (!sessSnap.exists)
    await rejectStaleSeenSection(db, callerUid, sessionId, contextId);
  if (!sessSnap.exists || sessTeacherUid !== callerUid) {
    throw new HttpsError(
      'permission-denied',
      'Not the teacher of this session.'
    );
  }

  const ctxSnap = await db
    .collection(LTI_SESSION_MEMBERSHIPS_COLLECTION)
    .doc(sessionId)
    .collection('contexts')
    .doc(contextId)
    .get();
  if (!ctxSnap.exists) {
    throw new HttpsError(
      'permission-denied',
      'This Schoology section has not been seen in this session.'
    );
  }
  const cd = ctxSnap.data() ?? {};
  if (
    !(await contextOwnedBy(
      db,
      sessionId,
      sessSnap.data() ?? {},
      contextId,
      cd,
      callerUid
    ))
  ) {
    throw new HttpsError(
      'permission-denied',
      'This Schoology section has not been seen in this session.'
    );
  }
  return {
    contextTitle: typeof cd.contextTitle === 'string' ? cd.contextTitle : null,
    membershipUrl:
      typeof cd.contextMembershipsUrl === 'string'
        ? cd.contextMembershipsUrl
        : null,
  };
}

async function rejectStaleSeenSection(
  db: admin.firestore.Firestore,
  callerUid: string,
  sessionId: string,
  contextId: string
): Promise<void> {
  const seenRef = db
    .collection(USERS_COLLECTION)
    .doc(callerUid)
    .collection(LTI_SEEN_SECTIONS_SUBCOLLECTION)
    .doc(contextId);
  const seen = await seenRef.get();
  if (!seen.exists || seen.data()?.sessionId !== sessionId) return;
  await seenRef.delete();
  throw new HttpsError(
    'failed-precondition',
    'That launch record is out of date. Open the assignment from Schoology again, then link it.'
  );
}

async function requireTeacher(request: {
  auth?: {
    uid: string;
    token: { email?: string; email_verified?: boolean; studentRole?: unknown };
  };
}): Promise<string> {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }
  if (!(await isDistrictTeacher(request.auth.token))) {
    throw new HttpsError('permission-denied', 'Teacher account required.');
  }
  return request.auth.uid;
}

const ID_RE = /^[A-Za-z0-9:_.-]{1,256}$/;

function parseKind(kind: unknown): LtiSessionKind {
  if (kind === undefined || kind === 'quiz') return 'quiz';
  if (kind === 'va') return 'va';
  throw new HttpsError('invalid-argument', "kind must be 'quiz' or 'va'.");
}

async function authorizedTestClassIds(
  email: string | undefined
): Promise<Set<string>> {
  if (!email) return new Set();
  return new Set(
    await loadAuthorizedTestClassIds(admin.firestore(), email).catch(() => [])
  );
}

const classLinkCreds = () => ({
  classlinkClientId: CLASSLINK_CLIENT_ID.value(),
  classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
  tenantUrl: CLASSLINK_TENANT_URL.value(),
});

async function callerTeachesSection(
  db: admin.firestore.Firestore,
  email: string | undefined,
  membershipUrl: string | null,
  contextId: string
): Promise<boolean> {
  if (!email) return false;
  try {
    const url = membershipUrl ?? schoologySectionUrls(contextId).membershipUrl;
    const cfg = await getLtiPlatformConfig(db);
    const token = await getAgsAccessToken({
      clientId: cfg.clientId,
      tokenUrl: cfg.tokenUrl,
      privatePem: LTI_TOOL_PRIVATE_KEY.value(),
      scopes: [NRPS_SCOPE],
    });
    return isActiveInstructor(await fetchNrpsMembers(url, token), email);
  } catch (err) {
    console.warn('[linkLtiCourse] co-teacher NRPS check failed:', safeErr(err));
    return false;
  }
}

export const linkLtiCourseV1 = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    secrets: [
      LTI_TOOL_PRIVATE_KEY,
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
    ],
  },
  async (request) => {
    await assertViewAsAllowed(request);
    const callerUid = await requireTeacher(request);
    const data = (request.data ?? {}) as {
      contextId?: unknown;
      sessionId?: unknown;
      kind?: unknown;
      classlinkClassId?: unknown;
      testClassId?: unknown;
      classlinkOrgId?: unknown;
      rosterId?: unknown;
    };
    const contextId = typeof data.contextId === 'string' ? data.contextId : '';
    const sessionId = typeof data.sessionId === 'string' ? data.sessionId : '';
    const kind = parseKind(data.kind);
    const classlinkClassId =
      typeof data.classlinkClassId === 'string' ? data.classlinkClassId : '';
    const testClassId =
      typeof data.testClassId === 'string' ? data.testClassId : '';
    if (
      !ID_RE.test(contextId) ||
      !ID_RE.test(sessionId) ||
      (!classlinkClassId && !testClassId) ||
      (classlinkClassId && testClassId)
    ) {
      throw new HttpsError(
        'invalid-argument',
        'contextId, sessionId, and exactly one of classlinkClassId or testClassId are required.'
      );
    }
    const classlinkOrgId =
      typeof data.classlinkOrgId === 'string' ? data.classlinkOrgId : null;
    const rosterId = typeof data.rosterId === 'string' ? data.rosterId : null;

    const db = admin.firestore();
    const { contextTitle, membershipUrl } = await assertOwnsSchoologyContext(
      db,
      callerUid,
      sessionId,
      kind,
      contextId
    );

    if (classlinkClassId) {
      const { taught, uncertain } = await taughtClassLinkClassIds(
        db,
        callerUid,
        request.auth?.token.email,
        [classlinkClassId],
        classLinkCreds()
      );
      if (!taught.has(classlinkClassId)) {
        throw uncertain
          ? new HttpsError(
              'unavailable',
              'Couldn’t check your ClassLink classes. Try again.'
            )
          : new HttpsError(
              'permission-denied',
              'You can only link one of your own ClassLink classes.'
            );
      }
    }
    if (
      testClassId &&
      !(await authorizedTestClassIds(request.auth?.token.email)).has(
        testClassId
      )
    ) {
      throw new HttpsError(
        'permission-denied',
        'You can only link one of your own test classes.'
      );
    }

    const teaches = await callerTeachesSection(
      db,
      request.auth?.token.email,
      membershipUrl,
      contextId
    );
    const owner = (
      await db.collection(LTI_COURSE_LINKS_COLLECTION).doc(contextId).get()
    ).data()?.teacherUid as unknown;
    const takenByOther =
      typeof owner === 'string' && !!owner && owner !== callerUid;
    if (!teaches) {
      throw takenByOther
        ? new HttpsError(
            'already-exists',
            'This Schoology section is already linked by another teacher.'
          )
        : new HttpsError(
            'permission-denied',
            'Your Schoology account is not listed as a teacher of this section.'
          );
    }
    const coTeacher = takenByOther && teaches;
    const linkedTitle = await writeTeacherLink(
      db,
      callerUid,
      contextId,
      {
        classlinkClassId: classlinkClassId || null,
        testClassId: testClassId || null,
        classlinkOrgId,
        rosterId,
        contextTitle,
      },
      coTeacher
    );

    const replaced = await dropOtherLinksForClass(db, callerUid, contextId, {
      rosterId,
      classlinkClassId: classlinkClassId || null,
      testClassId: testClassId || null,
    });

    try {
      await dropLinkedSectionPeriod(db, {
        kind,
        sessionId,
        contextId,
        contextTitle: linkedTitle,
        classlinkClassId: classlinkClassId || testClassId,
        rosterId,
      });
    } catch (err) {
      console.warn(
        '[linkLtiCourse] period dedupe failed (non-fatal)',
        safeErr(err)
      );
    }

    return { ok: true, contextId, ...replaced };
  }
);

export const ltiUnlinkSectionV1 = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    secrets: [LTI_TOOL_PRIVATE_KEY],
  },
  async (request) => {
    await assertViewAsAllowed(request);
    const callerUid = await requireTeacher(request);
    const data = (request.data ?? {}) as { contextId?: unknown };
    const contextId = typeof data.contextId === 'string' ? data.contextId : '';
    if (!ID_RE.test(contextId)) {
      throw new HttpsError('invalid-argument', 'contextId is required.');
    }
    const db = admin.firestore();
    if (!(await deleteTeacherLink(db, callerUid, contextId))) {
      const legacy = await db
        .collection(LTI_COURSE_LINKS_COLLECTION)
        .doc(contextId)
        .get();
      const ownerless = legacy.exists && !legacy.data()?.teacherUid;
      if (
        ownerless &&
        (await callerTeachesSection(
          db,
          request.auth?.token.email,
          null,
          contextId
        )) &&
        (await deleteLegacyLink(db, contextId))
      ) {
        return { ok: true, contextId };
      }
      throw new HttpsError(
        'permission-denied',
        'Only the teacher who linked this Schoology section can unlink it.'
      );
    }
    return { ok: true, contextId };
  }
);

interface MatchSuggestion {
  classlinkClassId: string;
  overlap: number;
  ratio: number;
}

export const ltiSuggestClassLinkMatchV1 = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
    secrets: [
      LTI_TOOL_PRIVATE_KEY,
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
    ],
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const callerUid = await requireTeacher(request);
    const data = (request.data ?? {}) as {
      contextId?: unknown;
      sessionId?: unknown;
      kind?: unknown;
      candidates?: unknown;
    };
    const contextId = typeof data.contextId === 'string' ? data.contextId : '';
    const sessionId = typeof data.sessionId === 'string' ? data.sessionId : '';
    const kind = parseKind(data.kind);
    if (!ID_RE.test(contextId) || !ID_RE.test(sessionId)) {
      throw new HttpsError(
        'invalid-argument',
        'contextId and sessionId are required.'
      );
    }
    const candidates = (Array.isArray(data.candidates) ? data.candidates : [])
      .map((c) => {
        const o = (c ?? {}) as { classlinkClassId?: unknown };
        return typeof o.classlinkClassId === 'string' ? o.classlinkClassId : '';
      })
      .filter((id) => id.length > 0)
      .slice(0, MAX_MATCH_CANDIDATES);
    if (candidates.length === 0) {
      throw new HttpsError(
        'invalid-argument',
        'candidates must be a non-empty array of ClassLink class ids.'
      );
    }

    const db = admin.firestore();
    const { membershipUrl } = await assertOwnsSchoologyContext(
      db,
      callerUid,
      sessionId,
      kind,
      contextId
    );
    if (!membershipUrl) {
      return { suggestion: null, reason: 'no-membership-url' as const };
    }

    const { taught, uncertain } = await taughtClassLinkClassIds(
      db,
      callerUid,
      request.auth?.token.email,
      candidates,
      classLinkCreds()
    );
    const ownedCandidates = candidates.filter((c) => taught.has(c));
    if (ownedCandidates.length === 0) {
      return {
        suggestion: null,
        reason: uncertain
          ? ('classlink-unavailable' as const)
          : ('no-owned-candidates' as const),
      };
    }

    const cfg = await getLtiPlatformConfig(db);
    let nrpsToken: string;
    try {
      nrpsToken = await getAgsAccessToken({
        clientId: cfg.clientId,
        tokenUrl: cfg.tokenUrl,
        privatePem: LTI_TOOL_PRIVATE_KEY.value(),
        scopes: [NRPS_SCOPE],
      });
    } catch (err) {
      console.error('[ltiSuggestMatch] NRPS token mint failed:', safeErr(err));
      return { suggestion: null, reason: 'nrps-token-failed' as const };
    }
    let sectionEmails: Set<string>;
    try {
      const members = await fetchNrpsMembers(membershipUrl, nrpsToken);
      if (!isActiveInstructor(members, request.auth?.token.email ?? '')) {
        return { suggestion: null, reason: 'not-instructor' as const };
      }
      sectionEmails = new Set(members.map((m) => m.email).filter((e) => !!e));
    } catch (err) {
      console.warn(
        '[ltiSuggestMatch] NRPS membership fetch failed:',
        safeErr(err)
      );
      return { suggestion: null, reason: 'nrps-failed' as const };
    }
    if (sectionEmails.size === 0) {
      return { suggestion: null, reason: 'no-emails-released' as const };
    }

    const tenantUrl = CLASSLINK_TENANT_URL.value();
    const clClientId = CLASSLINK_CLIENT_ID.value();
    const clClientSecret = CLASSLINK_CLIENT_SECRET.value();
    if (!tenantUrl || !clClientId || !clClientSecret) {
      return { suggestion: null, reason: 'classlink-not-configured' as const };
    }

    let best: MatchSuggestion | null = null;
    let secondOverlap = 0;
    for (const classlinkClassId of ownedCandidates) {
      let rosterEmails: Set<string>;
      try {
        const students = await classroomAddonNet.fetchClassStudents(
          tenantUrl,
          clClientId,
          clClientSecret,
          classlinkClassId
        );
        rosterEmails = new Set(
          students
            .map((s) => (s.email ?? '').toLowerCase())
            .filter((e) => e.length > 0)
        );
      } catch (err) {
        console.warn(
          `[ltiSuggestMatch] OneRoster fetch failed for class ${classlinkClassId}:`,
          safeErr(err)
        );
        continue;
      }
      if (rosterEmails.size === 0) continue;
      let overlap = 0;
      for (const e of rosterEmails) if (sectionEmails.has(e)) overlap += 1;
      if (overlap === 0) continue;
      const ratio = overlap / Math.min(rosterEmails.size, sectionEmails.size);
      if (!best || overlap > best.overlap) {
        if (best) secondOverlap = best.overlap;
        best = { classlinkClassId, overlap, ratio };
      } else if (overlap > secondOverlap) {
        secondOverlap = overlap;
      }
    }

    if (!best) {
      return { suggestion: null, reason: 'no-overlap' as const };
    }
    const ambiguous = best.overlap - secondOverlap <= 1 && secondOverlap > 0;
    return {
      suggestion: best,
      ambiguous,
      sectionMemberCount: sectionEmails.size,
    };
  }
);

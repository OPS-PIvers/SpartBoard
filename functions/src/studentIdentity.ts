import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { testMemberName } from './testClassNames';
import { uidUsageDistrict } from './usageDistrict';
import * as admin from './firebaseAdmin';
import axios from 'axios';
import { OAuth2Client } from 'google-auth-library';
import './functionsInit';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
  GOOGLE_OAUTH_CLIENT_ID,
} from './secrets';
import { chunk } from './utils/chunk';
import { fetchOneRosterPages } from './oneRosterPages';
import { computeAssignmentPseudonym } from './assignmentPseudonym';
import { rawClassId } from './districtClassId';
import {
  expandTokenClassIds,
  issuesQualifiedIds,
  rawTokenClassIds,
} from './studentTokenClassIds';
import {
  issuerOrgForEmail,
  mayCarryDistrictPrefix,
  rawClassIdForEmail,
} from './issuerClassId';
import {
  ALLOWED_ORIGINS,
  CLASSLINK_TIMEOUT_MS,
  ONEROSTER_BASE,
  computeStudentUid,
  getOAuthHeaders,
  isSafeEmailForOneRosterFilter,
  type ClassLinkClass,
  type ClassLinkStudent,
  pinIndexKey,
  retiredPinKey,
  isBridgeablePin,
  normalizeEmailDomain,
  resolveOrgIdForDomain,
  CLASSLINK_FUNCTION_TIMEOUT_SECONDS,
  computeTestStudentUid,
  DEFAULT_CLASSLINK_ORG_ID,
} from './classlinkShared';
import { normalizeQuizCode } from './quizCode';
import { quizJoinCodeOwner } from './quizJoinCodeOwner';
import {
  STUDENT_LOGIN_CLASS_IDS_MAX,
  StudentLookupError,
  isOneRosterStaff,
  resolveStudentByEmail,
  type OneRosterUserWithRole,
} from './studentEmailIdentity';
import {
  MAX_TARGET_REFS,
  isTestClassAuthority,
  loadTargetDirectory,
  resolveTargets,
  targetRefsFromAssignment,
} from './studentTargetDirectory';
import { assertViewAsAllowed } from './viewAsGuard';
import { BoundedLruMap } from './utils/boundedLruMap';
import { studentFirstName } from './studentFirstName';
import { safeErr } from './safeLog';
import { staffNameForUser } from './staffName';
import {
  ORG_CLASSLINK_COLLECTION,
  ORG_CLASSLINK_DOC_ID,
} from './classlinkCredentials';
import {
  fetchFormerStudents,
  formerMemberIds,
  loadClassMembers,
  recordClassMembers,
} from './classlinkClassMembers';

const STUDENT_SECTIONS_COLLECTION = 'student_sections';
const STUDENT_SECTIONS_MAX = 100;

type RosterSnap = FirebaseFirestore.QueryDocumentSnapshot;

const ROSTER_PAGE_SIZE = 100;
const ROSTER_MAX_PAGES_PER_CLASS = 50;
const ROSTER_ID_CEILING = '\u{10FFFF}'.repeat(375);
const AUTH_GET_USERS_MAX = 100;
const ROSTER_DIRECTORY_FIELDS = [
  'classlinkClassId',
  'name',
  'classlinkSubject',
  'classlinkClassCode',
  'bellPeriod',
  'updatedAt',
  'createdAt',
] as const;
const ROSTER_OWNER_TTL_MS = 5 * 60 * 1000;
const ROSTER_UNAVAILABLE_TTL_MS = 15 * 1000;

type RosterOwnerKind =
  | { kind: 'candidate'; email: string; orgId: string | null; staff: boolean }
  | { kind: 'rejected' };
const rosterOwnerCache = new BoundedLruMap<
  string,
  { owner: RosterOwnerKind; at: number }
>(2000);
type TaughtClasses = ReadonlySet<string> | null | 'unavailable';
const rosterTaughtCache = new BoundedLruMap<
  string,
  { ids: TaughtClasses; at: number }
>(2000);
const rosterTaughtInFlight = new Map<string, Promise<TaughtClasses>>();

export function __resetRosterOwnerCache(): void {
  rosterOwnerCache.clear();
  rosterTaughtCache.clear();
  rosterTaughtInFlight.clear();
}

async function rosterOwnerKinds(
  db: FirebaseFirestore.Firestore,
  uids: Iterable<string>
): Promise<Map<string, RosterOwnerKind>> {
  const out = new Map<string, RosterOwnerKind>();
  const unknown: string[] = [];
  const now = Date.now();
  for (const uid of new Set(uids)) {
    const cached = rosterOwnerCache.get(uid);
    if (cached && now - cached.at < ROSTER_OWNER_TTL_MS) {
      out.set(uid, cached.owner);
    } else {
      unknown.push(uid);
    }
  }
  const orgByDomain = new Map<string, Promise<string | null>>();
  const orgFor = (domain: string): Promise<string | null> => {
    let org = orgByDomain.get(domain);
    if (!org) {
      org = resolveOrgIdForDomain(db, domain);
      orgByDomain.set(domain, org);
    }
    return org;
  };
  await Promise.all(
    chunk(unknown, AUTH_GET_USERS_MAX).map(async (uidChunk) => {
      const res = await admin.auth().getUsers(uidChunk.map((uid) => ({ uid })));
      const kinds = new Map<string, RosterOwnerKind>(
        uidChunk.map((uid): [string, RosterOwnerKind] => [
          uid,
          { kind: 'rejected' },
        ])
      );
      await Promise.all(
        res.users.map(async (user) => {
          const claims = (user.customClaims ?? {}) as Record<string, unknown>;
          const email = (user.email ?? '').trim().toLowerCase();
          const domain = normalizeEmailDomain(email);
          if (
            !email ||
            !domain ||
            user.emailVerified !== true ||
            user.disabled === true ||
            claims.studentRole === true ||
            claims.pinLogin === true
          ) {
            return;
          }
          const orgId = await orgFor(domain);
          const member = orgId
            ? await db.doc(`organizations/${orgId}/members/${email}`).get()
            : null;
          const memberData = member?.data();
          if (memberData?.roleId === 'student') return;
          const roleId: unknown = memberData?.roleId;
          const role = typeof roleId === 'string' ? roleId.trim() : '';
          const staff =
            role.length > 0 &&
            role.toLowerCase() !== 'student' &&
            memberData?.status === 'active';
          kinds.set(user.uid, { kind: 'candidate', email, orgId, staff });
        })
      );
      for (const [uid, owner] of kinds) {
        rosterOwnerCache.set(uid, { owner, at: Date.now() });
        out.set(uid, owner);
      }
    })
  );
  return out;
}

async function candidateTaughtClasses(
  uid: string,
  email: string
): Promise<TaughtClasses> {
  const cached = rosterTaughtCache.get(uid);
  const ttl =
    cached?.ids === 'unavailable'
      ? ROSTER_UNAVAILABLE_TTL_MS
      : ROSTER_OWNER_TTL_MS;
  if (cached && Date.now() - cached.at < ttl) return cached.ids;
  const pending = rosterTaughtInFlight.get(uid);
  if (pending) return pending;
  const lookup = (async (): Promise<TaughtClasses> => {
    let ids: TaughtClasses = 'unavailable';
    try {
      ids = await loadTeacherClassIds(email, {
        classlinkClientId: CLASSLINK_CLIENT_ID.value(),
        classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
        tenantUrl: CLASSLINK_TENANT_URL.value(),
      });
    } catch (err) {
      if (isClassListTruncated(err)) ids = null;
    }
    rosterTaughtCache.set(uid, { ids, at: Date.now() });
    return ids;
  })().finally(() => rosterTaughtInFlight.delete(uid));
  rosterTaughtInFlight.set(uid, lookup);
  return lookup;
}

async function rosterScopeDistrict(
  db: FirebaseFirestore.Firestore,
  studentOrgId: string
): Promise<string> {
  if (!studentOrgId || studentOrgId === DEFAULT_CLASSLINK_ORG_ID) return '';
  const config = await db
    .doc(
      `organizations/${studentOrgId}/${ORG_CLASSLINK_COLLECTION}/${ORG_CLASSLINK_DOC_ID}`
    )
    .get();
  return config.exists ? studentOrgId : '';
}

export function ownerInStudentDistrict(
  ownerOrgId: string | null,
  studentOrgId: string
): boolean {
  if (!studentOrgId || studentOrgId === DEFAULT_CLASSLINK_ORG_ID) return true;
  return ownerOrgId === studentOrgId;
}

async function lookupRostersBySection(
  db: FirebaseFirestore.Firestore,
  ids: readonly string[],
  studentOrgId: string
): Promise<{
  matches: Map<string, RosterSnap[]>;
  uncertain: boolean;
  uncertainIds: Set<string>;
  unconfirmedStaff: Map<string, RosterSnap[]>;
}> {
  const out = new Map<string, RosterSnap[]>();
  let uncertain = false;
  const uncertainIds = new Set<string>();
  const unconfirmedStaff = new Map<string, RosterSnap[]>();
  const addTo = (
    into: Map<string, RosterSnap[]>,
    classId: string,
    doc: RosterSnap
  ) => {
    const list = into.get(classId);
    if (list) list.push(doc);
    else into.set(classId, [doc]);
  };
  const scope = await rosterScopeDistrict(db, studentOrgId);
  const ownerOf = (doc: RosterSnap): string => doc.ref.parent.parent?.id ?? '';
  const prepareOwners = async (docs: readonly RosterSnap[]) => {
    const kinds = await rosterOwnerKinds(db, docs.map(ownerOf));
    const taught = new Map<string, TaughtClasses>();
    await Promise.all(
      [...kinds].map(async ([uid, owner]) => {
        if (
          owner.kind === 'candidate' &&
          ownerInStudentDistrict(owner.orgId, scope)
        ) {
          const ids = await candidateTaughtClasses(uid, owner.email);
          if (ids === 'unavailable') uncertain = true;
          taught.set(uid, ids);
        }
      })
    );
    return { kinds, taught };
  };
  const keepVerified = async (
    classId: string,
    docs: readonly RosterSnap[]
  ): Promise<Set<string>> => {
    const { kinds, taught } = await prepareOwners(docs);
    const unverified = new Set<string>();
    for (const doc of docs) {
      const ids = taught.get(ownerOf(doc));
      const owner = kinds.get(ownerOf(doc));
      const inDistrict =
        owner?.kind === 'candidate' &&
        ownerInStudentDistrict(owner.orgId, scope);
      const namesClass = doc.get('classlinkClassId') === classId;
      const inOwnOrg =
        owner?.kind === 'candidate' &&
        owner.orgId === (studentOrgId || DEFAULT_CLASSLINK_ORG_ID);
      if (!inDistrict || !(ids instanceof Set) || !ids.has(classId)) {
        unverified.add(ownerOf(doc));
        if (ids === 'unavailable') {
          uncertainIds.add(classId);
          if (inDistrict && inOwnOrg && owner.staff && namesClass) {
            addTo(unconfirmedStaff, classId, doc);
          }
        }
        continue;
      }
      if (namesClass) addTo(out, classId, doc);
    }
    return unverified;
  };
  const pageQuery = (
    classId: string,
    after?: FirebaseFirestore.DocumentReference
  ) => {
    const q = db
      .collectionGroup('rosters')
      .where('classlinkClassId', '==', classId)
      .orderBy(admin.firestore.FieldPath.documentId())
      .select(...ROSTER_DIRECTORY_FIELDS)
      .limit(ROSTER_PAGE_SIZE);
    return after ? q.startAfter(after) : q;
  };
  const classIds = [...new Set(ids)];
  if (classIds.length === 0)
    return { matches: out, uncertain, uncertainIds, unconfirmedStaff };
  const firstPages = await Promise.all(
    classIds.map((classId) => pageQuery(classId).get())
  );
  await rosterOwnerKinds(
    db,
    firstPages.flatMap((page) => page.docs.map(ownerOf))
  );
  for (const [i, classId] of classIds.entries()) {
    let page = firstPages[i];
    let pages = 1;
    let unverified = await keepVerified(classId, page.docs);
    while (
      page.size === ROSTER_PAGE_SIZE &&
      pages < ROSTER_MAX_PAGES_PER_CLASS
    ) {
      const last = page.docs[page.docs.length - 1];
      const after = unverified.has(ownerOf(last))
        ? last.ref.parent.doc(ROSTER_ID_CEILING)
        : last.ref;
      page = await pageQuery(classId, after).get();
      pages += 1;
      unverified = await keepVerified(classId, page.docs);
    }
  }
  return { matches: out, uncertain, uncertainIds, unconfirmedStaff };
}

async function readPreviousClaim(
  db: FirebaseFirestore.Firestore,
  uid: string,
  orgId: string
): Promise<Set<string> | null> {
  const snap = await db
    .doc(`${STUDENT_SECTIONS_COLLECTION}/${uid}`)
    .get()
    .catch(() => null);
  const data = snap?.exists ? snap.data() : undefined;
  if (!data || data.orgId !== orgId || !Array.isArray(data.classIds))
    return null;
  return new Set(
    (data.classIds as unknown[]).filter(
      (c): c is string => typeof c === 'string' && c.length > 0
    )
  );
}

const rosterUpdatedAt = (doc: RosterSnap): number => {
  const updated: unknown = doc.get('updatedAt');
  if (typeof updated === 'number') return updated;
  const created: unknown = doc.get('createdAt');
  return typeof created === 'number' ? created : 0;
};

const readBellPeriod = (
  data: FirebaseFirestore.DocumentData
): { buildingId: string; periodId: string } | undefined => {
  const bell: unknown = data.bellPeriod;
  if (!bell || typeof bell !== 'object') return undefined;
  const { buildingId, periodId } = bell as Record<string, unknown>;
  return typeof buildingId === 'string' &&
    buildingId &&
    typeof periodId === 'string' &&
    periodId
    ? { buildingId, periodId }
    : undefined;
};

const readSectionIds = (raw: unknown[]): string[] =>
  raw
    .filter((c): c is string => typeof c === 'string' && c.length > 0)
    .slice(0, STUDENT_SECTIONS_MAX);

const sameIdList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, i) => id === b[i]);

const sameIdSet = (a: readonly string[], b: readonly string[]): boolean => {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
};

export const studentLoginV1 = onCall(
  {
    memory: '256MiB',
    cors: ALLOWED_ORIGINS,
    secrets: [
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
      STUDENT_PSEUDONYM_HMAC_SECRET,
      GOOGLE_OAUTH_CLIENT_ID,
    ],
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request);
    const rawIdToken = (request.data as { idToken?: unknown })?.idToken;
    const idToken = typeof rawIdToken === 'string' ? rawIdToken : '';
    if (!idToken) {
      throw new HttpsError('invalid-argument', 'Missing idToken.');
    }

    const googleClientId = GOOGLE_OAUTH_CLIENT_ID.value();
    const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    const classlinkClientId = CLASSLINK_CLIENT_ID.value();
    const classlinkClientSecret = CLASSLINK_CLIENT_SECRET.value();
    const tenantUrl = CLASSLINK_TENANT_URL.value();
    if (
      !googleClientId ||
      !hmacSecret ||
      !classlinkClientId ||
      !classlinkClientSecret ||
      !tenantUrl
    ) {
      console.error(
        '[studentLoginV1] Missing required server configuration (secrets).'
      );
      throw new HttpsError('internal', 'Server configuration missing.');
    }

    const oauthClient = new OAuth2Client();
    let email: string;
    let hd: string | undefined;
    let emailVerified: boolean;
    let firstName: string;
    try {
      const ticket = await oauthClient.verifyIdToken({
        idToken,
        audience: googleClientId,
      });
      const payload = ticket.getPayload();
      if (!payload) {
        throw new Error('no-payload');
      }
      email = typeof payload.email === 'string' ? payload.email : '';
      hd = typeof payload.hd === 'string' ? payload.hd : undefined;
      emailVerified = payload.email_verified === true;
      firstName = studentFirstName(payload.given_name, payload.name);
    } catch {
      console.warn('[studentLoginV1] ID token verification failed.');
      throw new HttpsError('unauthenticated', 'Invalid identity token.');
    }
    if (!email || !emailVerified) {
      throw new HttpsError('unauthenticated', 'Email not verified by Google.');
    }

    const db = admin.firestore();
    let student: Awaited<ReturnType<typeof resolveStudentByEmail>>;
    try {
      student = await resolveStudentByEmail(
        db,
        { email, hd },
        {
          hmacSecret,
          classlinkClientId,
          classlinkClientSecret,
          tenantUrl,
        },
        'studentLoginV1'
      );
    } catch (err) {
      if (!(err instanceof StudentLookupError)) throw err;
      switch (err.reason) {
        case 'malformed-email':
          throw new HttpsError('unauthenticated', 'Malformed email.');
        case 'rejected-domain':
          throw new HttpsError(
            'permission-denied',
            'This SpartBoard is only available to schools that have signed up.'
          );
        case 'unlicensed':
          throw new HttpsError(
            'permission-denied',
            'This district does not have a SpartBoard license.',
            { reason: 'unlicensed' }
          );
        case 'not-in-roster':
          throw new HttpsError(
            'not-found',
            'No student record found in ClassLink roster.'
          );
        case 'roster-unavailable':
          throw new HttpsError('internal', 'Roster service unavailable.');
      }
    }
    const { orgId } = student;
    if (student.kind === 'test') {
      const mockClassIds = student.mockClassIds;
      try {
        const customToken = await admin.auth().createCustomToken(student.uid, {
          studentRole: true,
          orgId,
          classIds: expandTokenClassIds(orgId, mockClassIds, {
            studentRole: true,
            orgId,
            firstName,
          }),
          firstName,
        });
        return { customToken, orgId, classCount: mockClassIds.length };
      } catch (err) {
        console.error(
          '[studentLoginV1] createCustomToken failed (test bypass):',
          safeErr(err)
        );
        throw new HttpsError('internal', 'Failed to mint auth token.');
      }
    }

    const sourcedId = student.sourcedId;
    let sectionIds: string[];
    try {
      const classes = await fetchOneRosterPages<ClassLinkClass>(
        `${tenantUrl.replace(/\/$/, '')}${ONEROSTER_BASE}/users/${encodeURIComponent(sourcedId)}/classes`,
        'classes',
        { classlinkClientId, classlinkClientSecret },
        true
      );
      if (!classes) throw new Error('class list truncated');
      sectionIds = [
        ...new Set(
          classes
            .map((c) => c.sourcedId)
            .filter(
              (id): id is string => typeof id === 'string' && id.length > 0
            )
        ),
      ].slice(0, STUDENT_SECTIONS_MAX);
    } catch (err) {
      if (axios.isAxiosError(err)) {
        console.error(
          '[studentLoginV1] ClassLink request failed:',
          err.response?.status
        );
      } else {
        console.error('[studentLoginV1] ClassLink request failed.');
      }
      throw new HttpsError('internal', 'Roster service unavailable.');
    }

    const uid = student.uid;

    let rosterMatches: Map<string, RosterSnap[]>;
    let uncertainIds: Set<string>;
    let previousClaim: Set<string> | null;
    try {
      [{ matches: rosterMatches, uncertainIds }, previousClaim] =
        await Promise.all([
          lookupRostersBySection(db, sectionIds, orgId),
          readPreviousClaim(db, uid, orgId),
        ]);
    } catch (err) {
      console.error('[studentLoginV1] roster lookup failed:', safeErr(err));
      throw new HttpsError('internal', 'Roster service unavailable.');
    }
    const classIds = sectionIds
      .filter(
        (id) =>
          rosterMatches.has(id) ||
          (uncertainIds.has(id) && (!previousClaim || previousClaim.has(id)))
      )
      .slice(0, STUDENT_LOGIN_CLASS_IDS_MAX);

    try {
      await db.doc(`${STUDENT_SECTIONS_COLLECTION}/${uid}`).set({
        orgId,
        sectionIds,
        classIds,
        updatedAt: Date.now(),
      });
    } catch (err) {
      console.error(
        '[studentLoginV1] student_sections write failed:',
        safeErr(err)
      );
    }

    let customToken: string;
    try {
      customToken = await admin.auth().createCustomToken(uid, {
        studentRole: true,
        orgId,
        classIds: expandTokenClassIds(orgId, classIds, {
          studentRole: true,
          orgId,
          sso: true,
          firstName,
        }),
        sso: true,
        firstName,
      });
    } catch (err) {
      console.error('[studentLoginV1] createCustomToken failed:', safeErr(err));
      throw new HttpsError('internal', 'Failed to mint auth token.');
    }

    return { customToken, orgId, classCount: classIds.length };
  }
);

export const getAssignmentPseudonymV1 = onCall(
  {
    memory: '256MiB',
    secrets: [STUDENT_PSEUDONYM_HMAC_SECRET],
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    if (request.auth.token.studentRole !== true) {
      throw new HttpsError('permission-denied', 'Student role required.');
    }
    const rawAssignmentId = (request.data as { assignmentId?: unknown })
      ?.assignmentId;
    const assignmentId =
      typeof rawAssignmentId === 'string' ? rawAssignmentId : '';
    if (!assignmentId || assignmentId.length > 200) {
      throw new HttpsError('invalid-argument', 'Invalid assignmentId.');
    }

    const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!hmacSecret) {
      throw new HttpsError('internal', 'Server configuration missing.');
    }

    const pseudonym = computeAssignmentPseudonym(
      request.auth.uid,
      assignmentId,
      hmacSecret
    );
    return { pseudonym };
  }
);

export const getStudentClassDirectoryV1 = onCall(
  {
    memory: '256MiB',
    secrets: [
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
    ],
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    const viewAs = await assertViewAsAllowed(request, { read: true });
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    if (request.auth.token.studentRole !== true) {
      throw new HttpsError('permission-denied', 'Student role required.');
    }

    const rawClassIds: unknown = request.auth.token.classIds;
    if (!Array.isArray(rawClassIds)) {
      throw new HttpsError('failed-precondition', 'No classes on token.');
    }
    const orgId =
      typeof request.auth.token.orgId === 'string'
        ? request.auth.token.orgId
        : '';
    const claimedClassIds = rawClassIds.filter(
      (c): c is string => typeof c === 'string' && c.length > 0
    );
    const tokenClassIds = rawTokenClassIds(orgId, claimedClassIds).slice(
      0,
      STUDENT_LOGIN_CLASS_IDS_MAX
    );
    const uid = request.auth.uid;

    const db = admin.firestore();

    let storedSectionIds: string[] | null = null;
    if (orgId && request.auth.token.sso === true) {
      const sectionsSnap = await db
        .doc(`${STUDENT_SECTIONS_COLLECTION}/${uid}`)
        .get()
        .catch(() => null);
      const data = sectionsSnap?.exists ? sectionsSnap.data() : undefined;
      if (data && data.orgId === orgId && Array.isArray(data.sectionIds)) {
        storedSectionIds = readSectionIds(data.sectionIds);
      }
    }
    const candidateIds = [
      ...new Set([...tokenClassIds, ...(storedSectionIds ?? [])]),
    ];
    if (candidateIds.length === 0) {
      return { classes: [] };
    }

    const teacherNameCache = new Map<string, string>();
    const resolveTeacherName = async (teacherUid: string): Promise<string> => {
      const cached = teacherNameCache.get(teacherUid);
      if (cached !== undefined) return cached;
      try {
        const user = await admin.auth().getUser(teacherUid);
        const displayName =
          (await staffNameForUser(admin.firestore(), user)) ||
          (typeof user.email === 'string' ? user.email.split('@')[0] : '') ||
          '';
        teacherNameCache.set(teacherUid, displayName);
        return displayName;
      } catch {
        teacherNameCache.set(teacherUid, '');
        return '';
      }
    };

    interface DirectoryEntry {
      classId: string;
      name: string;
      teacherDisplayName: string;
      teacherDisplayNames: string[];
      subject?: string;
      code?: string;
      bellPeriod?: { buildingId: string; periodId: string };
    }

    const buildEntryFromRosters = async (
      classId: string,
      rosterDocs: readonly RosterSnap[],
      unconfirmed = false
    ): Promise<DirectoryEntry> => {
      const ordered = [...rosterDocs].sort(
        (a, b) => rosterUpdatedAt(b) - rosterUpdatedAt(a)
      );
      const newest = ordered[0].data();
      const teacherUids = [
        ...new Set(
          ordered
            .map((d) => d.ref.parent.parent?.id ?? '')
            .filter((id) => id.length > 0)
        ),
      ];
      const teacherDisplayNames = (
        await Promise.all(teacherUids.map(resolveTeacherName))
      ).filter((n) => n.length > 0);
      const bellPeriod = ordered
        .map((d) => readBellPeriod(d.data()))
        .find(Boolean);
      const rosterNames = new Set<unknown>(
        ordered.map((d): unknown => d.get('name'))
      );
      const ownersDisagree =
        unconfirmed && teacherUids.length > 1 && rosterNames.size > 1;
      return {
        classId,
        name:
          !ownersDisagree &&
          typeof newest.name === 'string' &&
          newest.name.length > 0
            ? newest.name
            : classId,
        teacherDisplayName: teacherDisplayNames.join(' & '),
        teacherDisplayNames,
        subject:
          typeof newest.classlinkSubject === 'string'
            ? newest.classlinkSubject
            : undefined,
        code:
          typeof newest.classlinkClassCode === 'string'
            ? newest.classlinkClassCode
            : undefined,
        ...(bellPeriod ? { bellPeriod } : {}),
      };
    };

    const {
      matches: rosterMatches,
      uncertain,
      unconfirmedStaff,
    } = await lookupRostersBySection(db, candidateIds, orgId);

    const unresolvedTokenIds = tokenClassIds.filter(
      (id) => !rosterMatches.has(id)
    );
    const testClassDocs = new Map<string, FirebaseFirestore.DocumentSnapshot>();
    if (orgId && unresolvedTokenIds.length > 0) {
      const docs = await Promise.all(
        unresolvedTokenIds.map((id) =>
          db
            .doc(`organizations/${orgId}/testClasses/${id}`)
            .get()
            .catch(() => null)
        )
      );
      for (let i = 0; i < unresolvedTokenIds.length; i++) {
        const d = docs[i];
        if (d && d.exists) testClassDocs.set(unresolvedTokenIds[i], d);
      }
    }
    const resolves = (id: string) =>
      rosterMatches.has(id) || testClassDocs.has(id);

    let listedIds = tokenClassIds.filter(
      (id) => resolves(id) || unconfirmedStaff.has(id)
    );
    let customToken: string | undefined;
    let refreshedTokenClassIds: string[] = [];
    if (storedSectionIds && !uncertain && !viewAs) {
      const nextClaim = [
        ...listedIds,
        ...storedSectionIds.filter(
          (id) => !listedIds.includes(id) && resolves(id)
        ),
      ].slice(0, STUDENT_LOGIN_CLASS_IDS_MAX);
      const firstNameClaim =
        typeof request.auth.token.firstName === 'string'
          ? { firstName: request.auth.token.firstName }
          : {};
      const nextTokenClaim = expandTokenClassIds(orgId, nextClaim, {
        studentRole: true,
        orgId,
        sso: true,
        ...firstNameClaim,
      });
      const currentTokenClaim = issuesQualifiedIds(orgId)
        ? claimedClassIds
        : tokenClassIds;
      if (!sameIdSet(nextTokenClaim, currentTokenClaim)) {
        try {
          customToken = await admin.auth().createCustomToken(uid, {
            studentRole: true,
            orgId,
            classIds: nextTokenClaim,
            sso: true,
            ...firstNameClaim,
          });
          listedIds = nextClaim;
          refreshedTokenClassIds = nextTokenClaim;
        } catch (err) {
          console.error(
            '[getStudentClassDirectoryV1] createCustomToken failed:',
            safeErr(err)
          );
        }
        if (customToken) {
          const sectionsRef = db.doc(`${STUDENT_SECTIONS_COLLECTION}/${uid}`);
          const readIds = storedSectionIds;
          await db
            .runTransaction(async (tx) => {
              const cur = (await tx.get(sectionsRef)).data();
              if (
                cur?.orgId !== orgId ||
                !Array.isArray(cur.sectionIds) ||
                !sameIdList(readSectionIds(cur.sectionIds), readIds)
              )
                return;
              tx.set(sectionsRef, { classIds: nextClaim }, { merge: true });
            })
            .catch((err: unknown) => {
              console.error(
                '[getStudentClassDirectoryV1] student_sections write failed:',
                safeErr(err)
              );
            });
        }
      }
    }

    const entries = await Promise.all(
      listedIds.map(async (classId): Promise<DirectoryEntry> => {
        const fromRosters = rosterMatches.get(classId);
        if (fromRosters) return buildEntryFromRosters(classId, fromRosters);
        const testClass = testClassDocs.get(classId);
        const fromStaff = unconfirmedStaff.get(classId);
        if (!testClass && fromStaff)
          return buildEntryFromRosters(classId, fromStaff, true);
        const data = testClass?.data() ?? {};
        return {
          classId,
          name:
            typeof data.title === 'string' && data.title.length > 0
              ? data.title
              : classId,
          teacherDisplayName: '',
          teacherDisplayNames: [],
          subject: typeof data.subject === 'string' ? data.subject : undefined,
        };
      })
    );

    const classes = entries.sort(
      (a, b) =>
        a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: 'base',
        }) || a.classId.localeCompare(b.classId)
    );
    return customToken
      ? { classes, customToken, classIds: refreshedTokenClassIds }
      : { classes };
  }
);

export const getPseudonymsForAssignmentV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: CLASSLINK_FUNCTION_TIMEOUT_SECONDS,
    minInstances: process.env.GCLOUD_PROJECT === 'spartboard-dev' ? 0 : 1,
    cors: ALLOWED_ORIGINS,
    secrets: [
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
      STUDENT_PSEUDONYM_HMAC_SECRET,
    ],
    invoker: 'public',
  },
  async (request) => {
    const viewAs = await assertViewAsAllowed(request, { read: true });
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    const teacherEmail = request.auth.token.email;
    if (!teacherEmail || request.auth.token.studentRole === true) {
      throw new HttpsError('permission-denied', 'Teacher account required.');
    }
    if (request.auth.token.email_verified !== true) {
      throw new HttpsError(
        'permission-denied',
        'Caller email must be verified.'
      );
    }

    const data = request.data as {
      assignmentId?: unknown;
      classId?: unknown;
      orgId?: unknown;
      targetStudents?: unknown;
    };
    const assignmentId =
      typeof data?.assignmentId === 'string' ? data.assignmentId : '';
    const classId = typeof data?.classId === 'string' ? data.classId : '';
    const targetStudents = Array.isArray(data?.targetStudents)
      ? targetRefsFromAssignment({
          targetStudents: data.targetStudents.slice(0, MAX_TARGET_REFS),
        })
      : [];
    const orgId = typeof data?.orgId === 'string' ? data.orgId : '';
    if (!assignmentId || (!classId && targetStudents.length === 0)) {
      throw new HttpsError(
        'invalid-argument',
        'assignmentId and classId are required.'
      );
    }
    if (orgId.includes(':')) {
      throw new HttpsError('invalid-argument', 'Invalid orgId.');
    }
    let rosterClassId = classId;
    if (mayCarryDistrictPrefix(classId)) {
      const issuerOrgId = await issuerOrgForEmail(
        admin.firestore(),
        teacherEmail
      ).catch(() => null);
      if (!issuerOrgId || (orgId && orgId !== issuerOrgId)) {
        throw new HttpsError(
          'permission-denied',
          'This class is not from your district.'
        );
      }
      rosterClassId = rawClassId(classId, issuerOrgId);
    }

    const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    const classlinkClientId = CLASSLINK_CLIENT_ID.value();
    const classlinkClientSecret = CLASSLINK_CLIENT_SECRET.value();
    const tenantUrl = CLASSLINK_TENANT_URL.value();
    if (
      !hmacSecret ||
      !classlinkClientId ||
      !classlinkClientSecret ||
      !tenantUrl
    ) {
      throw new HttpsError('internal', 'Server configuration missing.');
    }

    if (targetStudents.length > 0) {
      const db = admin.firestore();
      const { ctx, namesByRefKey } = await loadTargetDirectory(
        db,
        request.auth.uid,
        teacherEmail,
        { classlinkClientId, classlinkClientSecret, tenantUrl },
        (err) => {
          if (axios.isAxiosError(err)) {
            console.error(
              '[getPseudonymsForAssignmentV1] ClassLink request failed:',
              err.response?.status
            );
          } else {
            console.error('[getPseudonymsForAssignmentV1] Unexpected failure.');
          }
          throw new HttpsError('internal', 'Roster service unavailable.');
        }
      );
      const { resolved, skipped } = resolveTargets(
        targetStudents,
        ctx,
        hmacSecret
      );
      const pseudonyms: Record<
        string,
        {
          studentUid: string;
          assignmentPseudonym: string;
          givenName: string;
          familyName: string;
          targetRefKey: string;
        }
      > = {};
      for (const target of resolved) {
        const name = namesByRefKey.get(target.key);
        pseudonyms[
          target.ref.kind === 'classlink'
            ? target.ref.sourcedId
            : target.ref.email
        ] = {
          studentUid: target.uid,
          targetRefKey: target.key,
          assignmentPseudonym: computeAssignmentPseudonym(
            target.uid,
            assignmentId,
            hmacSecret
          ),
          givenName: name?.givenName ?? '',
          familyName: name?.familyName ?? '',
        };
      }
      return { pseudonyms, skipped };
    }

    if (orgId) {
      const db = admin.firestore();
      const teacherEmailLower = teacherEmail.toLowerCase();
      const memberRef = db.doc(
        `organizations/${orgId}/members/${teacherEmailLower}`
      );
      const memberSnap = await memberRef.get();
      if (!memberSnap.exists) {
        throw new HttpsError(
          'permission-denied',
          'Not a member of this organization.'
        );
      }

      const testClassRef = db.doc(
        `organizations/${orgId}/testClasses/${rosterClassId}`
      );
      const testClassSnap = await testClassRef.get();
      if (testClassSnap.exists) {
        if (!(await isTestClassAuthority(db, teacherEmailLower, orgId))) {
          throw new HttpsError(
            'permission-denied',
            'Not a teacher of this test class.'
          );
        }

        const testClassData = (testClassSnap.data() ?? {}) as {
          memberEmails?: unknown;
          memberNames?: unknown;
        };
        const memberEmails = Array.isArray(testClassData.memberEmails)
          ? testClassData.memberEmails.filter(
              (e): e is string => typeof e === 'string' && e.length > 0
            )
          : [];

        const pseudonyms: Record<
          string,
          {
            studentUid: string;
            assignmentPseudonym: string;
            givenName: string;
            familyName: string;
            targetRefKey: string;
          }
        > = {};
        for (const rawEmail of memberEmails) {
          const emailLower = rawEmail.toLowerCase();
          const studentUid = computeTestStudentUid(emailLower, hmacSecret);
          const name = testMemberName(testClassData.memberNames, emailLower);
          pseudonyms[emailLower] = {
            studentUid,
            targetRefKey: `test:${emailLower}`,
            assignmentPseudonym: computeAssignmentPseudonym(
              studentUid,
              assignmentId,
              hmacSecret
            ),
            ...name,
          };
        }
        return { pseudonyms };
      }
    }

    const cleanTenantUrl = tenantUrl.replace(/\/$/, '');

    try {
      if (!isSafeEmailForOneRosterFilter(teacherEmail)) {
        throw new HttpsError(
          'not-found',
          'Teacher not found in ClassLink roster.'
        );
      }
      const teacherUrl = `${cleanTenantUrl}${ONEROSTER_BASE}/users`;
      const teacherParams = { filter: `email='${teacherEmail}'` };
      const teacherHeaders = getOAuthHeaders(
        teacherUrl,
        teacherParams,
        'GET',
        classlinkClientId,
        classlinkClientSecret
      );
      const teacherResp = await axios.get<{ users: OneRosterUserWithRole[] }>(
        teacherUrl,
        { params: teacherParams, headers: { ...teacherHeaders } }
      );
      const teacherUser = (teacherResp.data.users ?? []).find(isOneRosterStaff);
      if (!teacherUser) {
        throw new HttpsError(
          'not-found',
          'Teacher not found in ClassLink roster.'
        );
      }
      const oneRosterCreds = { classlinkClientId, classlinkClientSecret };
      const classes = await fetchOneRosterPages<ClassLinkClass>(
        `${cleanTenantUrl}${ONEROSTER_BASE}/users/${teacherUser.sourcedId}/classes`,
        'classes',
        oneRosterCreds,
        true
      );
      if (!classes) throw new Error('class list truncated');
      const teaches = classes.some((c) => c.sourcedId === rosterClassId);
      if (!teaches) {
        throw new HttpsError(
          'permission-denied',
          'Not a teacher of this class.'
        );
      }

      const students = await fetchOneRosterPages<ClassLinkStudent>(
        `${cleanTenantUrl}${ONEROSTER_BASE}/classes/${rosterClassId}/students`,
        'users',
        oneRosterCreds,
        true
      );
      if (!students) throw new Error('student list truncated');
      const currentIds = students
        .map((st) => st.sourcedId)
        .filter((id): id is string => !!id);
      const db = admin.firestore();
      const now = Date.now();
      const teacherUid = request.auth.uid;
      let former: ClassLinkStudent[] = [];
      let stored: Record<string, number> | undefined;
      try {
        stored = await loadClassMembers(db, teacherUid, rosterClassId);
        const formerIds = formerMemberIds(stored, new Set(currentIds), now);
        if (formerIds.length > 0) {
          former = await fetchFormerStudents(formerIds, {
            tenantUrl: cleanTenantUrl,
            classlinkClientId,
            classlinkClientSecret,
          });
        }
      } catch (err) {
        console.warn(
          '[getPseudonymsForAssignmentV1] former members unavailable:',
          safeErr(err)
        );
      }
      if (!viewAs && stored) {
        try {
          await recordClassMembers(
            db,
            teacherUid,
            rosterClassId,
            currentIds,
            now,
            stored
          );
        } catch (err) {
          console.warn(
            '[getPseudonymsForAssignmentV1] class members not recorded:',
            safeErr(err)
          );
        }
      }

      const pseudonyms: Record<
        string,
        {
          studentUid: string;
          assignmentPseudonym: string;
          givenName: string;
          familyName: string;
          targetRefKey: string;
        }
      > = {};
      for (const s of students) {
        if (!s.sourcedId) continue;
        const studentUid = computeStudentUid(
          s.sourcedId,
          hmacSecret,
          DEFAULT_CLASSLINK_ORG_ID
        );
        pseudonyms[s.sourcedId] = {
          studentUid,
          targetRefKey: `classlink:${s.sourcedId}`,
          assignmentPseudonym: computeAssignmentPseudonym(
            studentUid,
            assignmentId,
            hmacSecret
          ),
          givenName: s.givenName ?? '',
          familyName: s.familyName ?? '',
        };
      }
      const formerPseudonyms: Record<
        string,
        {
          studentUid: string;
          assignmentPseudonym: string;
          givenName: string;
          familyName: string;
        }
      > = {};
      for (const st of former) {
        if (!st.sourcedId || pseudonyms[st.sourcedId]) continue;
        const studentUid = computeStudentUid(
          st.sourcedId,
          hmacSecret,
          DEFAULT_CLASSLINK_ORG_ID
        );
        formerPseudonyms[st.sourcedId] = {
          studentUid,
          assignmentPseudonym: computeAssignmentPseudonym(
            studentUid,
            assignmentId,
            hmacSecret
          ),
          givenName: st.givenName ?? '',
          familyName: st.familyName ?? '',
        };
      }
      return Object.keys(formerPseudonyms).length > 0
        ? { pseudonyms, formerPseudonyms }
        : { pseudonyms };
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      if (axios.isAxiosError(err)) {
        console.error(
          '[getPseudonymsForAssignmentV1] ClassLink request failed:',
          err.response?.status
        );
      } else {
        console.error('[getPseudonymsForAssignmentV1] Unexpected failure.');
      }
      throw new HttpsError('internal', 'Roster service unavailable.');
    }
  }
);

const PIN_INDEX_SUBCOLLECTION = 'pin_index';
export const PIN_INDEX_MAX_ENTRIES = 200;

type ClassLinkCreds = {
  classlinkClientId: string;
  classlinkClientSecret: string;
  tenantUrl: string;
};

function assertClassLinkCreds(creds: ClassLinkCreds): void {
  if (
    !creds.classlinkClientId ||
    !creds.classlinkClientSecret ||
    !creds.tenantUrl
  ) {
    throw new HttpsError('internal', 'Server configuration missing.');
  }
}

const CLASS_LIST_TRUNCATED = 'class-list-truncated';

function isClassListTruncated(err: unknown): boolean {
  return (
    err instanceof HttpsError &&
    (err.details as { reason?: unknown } | undefined)?.reason ===
      CLASS_LIST_TRUNCATED
  );
}

function classLinkUnavailable(tag: string, err: unknown): never {
  if (err instanceof HttpsError) throw err;
  console.error(
    `[${tag}] ClassLink request failed:`,
    axios.isAxiosError(err) ? err.response?.status : 'unexpected'
  );
  throw new HttpsError('unavailable', 'Roster service unavailable.');
}

export async function loadTeacherClasses(
  teacherEmail: string,
  creds: ClassLinkCreds
): Promise<ClassLinkClass[] | null> {
  assertClassLinkCreds(creds);
  if (!isSafeEmailForOneRosterFilter(teacherEmail)) return null;
  const base = `${creds.tenantUrl.replace(/\/$/, '')}${ONEROSTER_BASE}`;
  try {
    const usersUrl = `${base}/users`;
    const userParams = { filter: `email='${teacherEmail}'` };
    const userHeaders = getOAuthHeaders(
      usersUrl,
      userParams,
      'GET',
      creds.classlinkClientId,
      creds.classlinkClientSecret
    );
    const userResp = await axios.get<{ users?: OneRosterUserWithRole[] }>(
      usersUrl,
      {
        params: userParams,
        headers: { ...userHeaders },
        timeout: CLASSLINK_TIMEOUT_MS,
      }
    );
    const users: unknown = userResp.data?.users;
    if (!Array.isArray(users))
      throw new Error('OneRoster users lookup without a list');
    const teacher = (users as OneRosterUserWithRole[]).find(isOneRosterStaff);
    if (!teacher?.sourcedId) return null;

    const classes = await fetchOneRosterPages<ClassLinkClass>(
      `${base}/users/${encodeURIComponent(teacher.sourcedId)}/classes`,
      'classes',
      creds
    );
    if (!classes) {
      console.error('[loadTeacherClassIds] class list truncated');
      throw new HttpsError('unavailable', 'Roster service unavailable.', {
        reason: CLASS_LIST_TRUNCATED,
      });
    }
    return classes.filter(
      (c) => typeof c.sourcedId === 'string' && c.sourcedId.length > 0
    );
  } catch (err) {
    return classLinkUnavailable('loadTeacherClassIds', err);
  }
}

export async function loadTeacherClassIds(
  teacherEmail: string,
  creds: ClassLinkCreds
): Promise<Set<string> | null> {
  const classes = await loadTeacherClasses(teacherEmail, creds);
  return classes ? new Set(classes.map((c) => c.sourcedId)) : null;
}

export async function loadConfirmableTeacherClassIds(
  teacherEmail: string,
  creds: ClassLinkCreds
): Promise<Set<string> | null> {
  try {
    return await loadTeacherClassIds(teacherEmail, creds);
  } catch (err) {
    if (isClassListTruncated(err)) return null;
    throw err;
  }
}

export async function loadClassStudentIds(
  classId: string,
  creds: ClassLinkCreds,
  started?: number
): Promise<Set<string>> {
  assertClassLinkCreds(creds);
  try {
    const base = `${creds.tenantUrl.replace(/\/$/, '')}${ONEROSTER_BASE}`;
    const students = await fetchOneRosterPages<ClassLinkStudent>(
      `${base}/classes/${encodeURIComponent(classId)}/students`,
      'users',
      creds,
      true,
      started
    );
    if (!students) throw new Error('student list truncated');
    return new Set(
      students
        .map((s) => s.sourcedId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    );
  } catch (err) {
    return classLinkUnavailable('loadClassStudentIds', err);
  }
}

export async function loadTaughtClassEnrollment(
  teacherEmail: string,
  classId: string,
  creds: ClassLinkCreds
): Promise<Set<string> | null> {
  const rosterClassId = mayCarryDistrictPrefix(classId)
    ? await rawClassIdForEmail(admin.firestore(), classId, teacherEmail)
    : classId;
  const taught = await loadTeacherClassIds(teacherEmail, creds);
  if (!taught?.has(rosterClassId)) return null;
  return loadClassStudentIds(rosterClassId, creds);
}

export interface CommitRosterPinIndexEntry {
  period: string;
  pin: string;
  classlinkSourcedId: string;
  formerPins?: string[];
}

const RETIRED_PINS_SUBCOLLECTION = 'retired_pins';
const MAX_FORMER_PINS_PER_ENTRY = 10;

function readFormerPins(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const pins = raw
    .filter(
      (p): p is string =>
        typeof p === 'string' && p.length > 0 && p.length <= 10
    )
    .slice(0, MAX_FORMER_PINS_PER_ENTRY);
  return pins.length > 0 ? pins : undefined;
}

export const commitRosterPinIndexV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 120,
    secrets: [
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
      STUDENT_PSEUDONYM_HMAC_SECRET,
    ],
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    if (request.auth.token.studentRole === true) {
      throw new HttpsError('permission-denied', 'Teacher role required.');
    }
    const teacherEmail =
      typeof request.auth.token.email === 'string'
        ? request.auth.token.email
        : '';
    if (!teacherEmail || request.auth.token.email_verified !== true) {
      throw new HttpsError('permission-denied', 'Teacher account required.');
    }

    const rawData = (request.data ?? {}) as {
      rosterId?: unknown;
      entries?: unknown;
      rosterDeleted?: unknown;
    };
    const rosterId =
      typeof rawData.rosterId === 'string' ? rawData.rosterId : '';
    if (!rosterId) {
      throw new HttpsError('invalid-argument', 'rosterId is required.');
    }
    if (rawData.rosterDeleted === true) {
      const gone = admin
        .firestore()
        .collection('users')
        .doc(request.auth.uid)
        .collection('rosters')
        .doc(rosterId);
      if ((await gone.get()).exists) {
        throw new HttpsError('failed-precondition', 'Roster still exists.');
      }
      await recordRetiredPins(admin.firestore(), gone, [], Date.now(), true);
      return { wrote: 0, deleted: 0, rosterDeleted: true };
    }
    if (!Array.isArray(rawData.entries)) {
      throw new HttpsError('invalid-argument', 'entries must be an array.');
    }
    if (rawData.entries.length > PIN_INDEX_MAX_ENTRIES) {
      throw new HttpsError(
        'invalid-argument',
        `entries exceeds the max of ${PIN_INDEX_MAX_ENTRIES}.`
      );
    }

    const entries: CommitRosterPinIndexEntry[] = [];
    let skippedMalformed = 0;
    for (const e of rawData.entries) {
      if (typeof e !== 'object' || e === null) {
        skippedMalformed++;
        continue;
      }
      const period = (e as { period?: unknown }).period;
      const pin = (e as { pin?: unknown }).pin;
      const sourcedId = (e as { classlinkSourcedId?: unknown })
        .classlinkSourcedId;
      if (
        typeof period !== 'string' ||
        typeof pin !== 'string' ||
        typeof sourcedId !== 'string' ||
        period.length === 0 ||
        pin.length === 0 ||
        sourcedId.length === 0
      ) {
        skippedMalformed++;
        continue;
      }
      const formerPins = readFormerPins(
        (e as { formerPins?: unknown }).formerPins
      );
      entries.push({
        period,
        pin,
        classlinkSourcedId: sourcedId,
        ...(formerPins ? { formerPins } : {}),
      });
    }
    if (skippedMalformed > 0) {
      console.warn(
        `[commitRosterPinIndexV1] Skipped ${skippedMalformed} malformed entries in roster ${rosterId}`
      );
    }

    const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!hmacSecret) {
      throw new HttpsError('internal', 'Server configuration missing.');
    }

    const db = admin.firestore();
    const rosterRef = db
      .collection('users')
      .doc(request.auth.uid)
      .collection('rosters')
      .doc(rosterId);
    const rosterSnap = await rosterRef.get();
    if (!rosterSnap.exists) {
      throw new HttpsError('not-found', 'Roster not found.');
    }
    const rosterData = rosterSnap.data() ?? {};
    const classlinkClassId: unknown = rosterData.classlinkClassId;
    let verifiedEntries = entries;
    let skippedNotEnrolled = 0;
    if (typeof classlinkClassId === 'string' && classlinkClassId.length > 0) {
      const enrolled = await loadTaughtClassEnrollment(
        teacherEmail,
        classlinkClassId,
        {
          classlinkClientId: CLASSLINK_CLIENT_ID.value(),
          classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
          tenantUrl: CLASSLINK_TENANT_URL.value(),
        }
      );
      if (!enrolled) {
        console.warn('[commitRosterPinIndexV1] rejected', {
          reason: 'class-not-taught',
          rosterId,
        });
        throw new HttpsError(
          'permission-denied',
          'Not a teacher of this class.'
        );
      }
      verifiedEntries = entries.filter((e) =>
        enrolled.has(e.classlinkSourcedId)
      );
      skippedNotEnrolled = entries.length - verifiedEntries.length;
      if (skippedNotEnrolled > 0) {
        console.warn(
          `[commitRosterPinIndexV1] Skipped ${skippedNotEnrolled} entries not enrolled in roster ${rosterId}`
        );
      }
    }
    const result = await reconcileRosterPinIndex(
      db,
      rosterRef,
      rosterData,
      verifiedEntries,
      hmacSecret,
      DEFAULT_CLASSLINK_ORG_ID
    );
    if (!result.skippedReason) {
      await recordRetiredPins(
        db,
        rosterRef,
        entries,
        Date.now(),
        (request.data as { retiredPinsComplete?: unknown })
          ?.retiredPinsComplete === true
      );
    }
    return { ...result, skippedMalformed, skippedNotEnrolled };
  }
);

export async function reconcileRosterPinIndex(
  db: admin.firestore.Firestore,
  rosterRef: admin.firestore.DocumentReference,
  rosterData: admin.firestore.DocumentData,
  entries: readonly CommitRosterPinIndexEntry[],
  hmacSecret: string,
  sourceOrgId: string
): Promise<{
  wrote: number;
  deleted: number;
  skippedReason?: 'no-classlink-class-id';
}> {
  {
    const classlinkClassId =
      typeof rosterData.classlinkClassId === 'string' &&
      rosterData.classlinkClassId.length > 0
        ? rosterData.classlinkClassId
        : null;
    const classlinkOrgId =
      typeof rosterData.classlinkOrgId === 'string'
        ? rosterData.classlinkOrgId
        : '';
    if (!classlinkClassId) {
      return {
        wrote: 0,
        deleted: 0,
        skippedReason: 'no-classlink-class-id' as const,
      };
    }

    const desired = new Map<
      string,
      {
        pseudonym: string;
        classId: string;
        orgId: string;
        period: string;
        updatedAt: number;
        districtId?: string;
      }
    >();
    const now = Date.now();
    const ownerUid = rosterRef.parent?.parent?.id;
    const ownerDistrict = ownerUid
      ? (await uidUsageDistrict(ownerUid, now)).orgId
      : undefined;
    for (const entry of entries) {
      const key = pinIndexKey(entry.period, entry.pin);
      desired.set(key, {
        pseudonym: computeStudentUid(
          entry.classlinkSourcedId,
          hmacSecret,
          sourceOrgId
        ),
        classId: classlinkClassId,
        orgId: classlinkOrgId,
        period: entry.period,
        updatedAt: now,
        ...(ownerDistrict ? { districtId: ownerDistrict } : {}),
      });
    }

    const pinIndexCollection = rosterRef.collection(PIN_INDEX_SUBCOLLECTION);
    const existingSnap = await pinIndexCollection
      .limit(PIN_INDEX_MAX_ENTRIES + 1)
      .get();

    const batch = db.batch();
    let deleted = 0;
    for (const docSnap of existingSnap.docs) {
      if (!desired.has(docSnap.id)) {
        batch.delete(docSnap.ref);
        deleted++;
      }
    }

    let wrote = 0;
    for (const [key, payload] of desired) {
      batch.set(pinIndexCollection.doc(key), payload);
      wrote++;
    }

    await batch.commit();
    return { wrote, deleted };
  }
}

export async function recordRetiredPins(
  db: admin.firestore.Firestore,
  rosterRef: admin.firestore.DocumentReference,
  entries: readonly CommitRosterPinIndexEntry[],
  now: number,
  prune: boolean
): Promise<void> {
  const teacherRef = rosterRef.parent.parent;
  if (!teacherRef) return;
  const col = teacherRef.collection(RETIRED_PINS_SUBCOLLECTION);
  const keys = new Set<string>();
  for (const entry of entries) {
    for (const pin of readFormerPins(entry.formerPins) ?? []) {
      if (pin !== entry.pin) keys.add(retiredPinKey(entry.period, pin));
    }
  }
  const id = rosterRef.id;
  const [modern, legacy] = await Promise.all([
    col.where('rosterIds', 'array-contains', id).get(),
    col.where('rosterId', '==', id).get(),
  ]);
  const byId = new Map<string, admin.firestore.QueryDocumentSnapshot>();
  for (const d of [...modern.docs, ...legacy.docs]) byId.set(d.id, d);
  const listIds = (d: admin.firestore.DocumentSnapshot): string[] => {
    const raw: unknown = d.get('rosterIds');
    return Array.isArray(raw)
      ? raw.filter((x): x is string => typeof x === 'string')
      : [];
  };
  const ops: ((b: admin.firestore.WriteBatch) => void)[] = [];
  for (const key of keys) {
    const d = byId.get(key);
    if (d && listIds(d).includes(id)) continue;
    ops.push((b) =>
      b.set(
        col.doc(key),
        {
          rosterIds: admin.firestore.FieldValue.arrayUnion(id),
          ...(d ? {} : { updatedAt: now }),
        },
        { merge: true }
      )
    );
  }
  const removal = (d: admin.firestore.DocumentSnapshot) => ({
    rosterIds: admin.firestore.FieldValue.arrayRemove(id),
    updatedAt: now,
    ...(d.get('rosterId') === id
      ? { rosterId: admin.firestore.FieldValue.delete() }
      : {}),
  });
  const soleDocs: admin.firestore.QueryDocumentSnapshot[] = [];
  if (prune) {
    for (const d of byId.values()) {
      if (keys.has(d.id)) continue;
      const legacyOwner: unknown = d.get('rosterId');
      const others = new Set(listIds(d));
      if (typeof legacyOwner === 'string' && legacyOwner)
        others.add(legacyOwner);
      others.delete(id);
      if (others.size === 0) soleDocs.push(d);
      else ops.push((b) => b.set(d.ref, removal(d), { merge: true }));
    }
  }
  for (let i = 0; i < ops.length; i += 400) {
    const batch = db.batch();
    ops.slice(i, i + 400).forEach((op) => op(batch));
    await batch.commit();
  }
  await Promise.all(
    soleDocs.map(async (d) => {
      try {
        await d.ref.delete(
          d.updateTime ? { lastUpdateTime: d.updateTime } : undefined
        );
      } catch (err) {
        if ((err as { code?: number }).code !== 9) throw err;
        await d.ref.set(removal(d), { merge: true });
      }
    })
  );
  await stampRetiredPinTimes(rosterRef, keys, [...byId.values()], now, prune);
}

const retiredKeySegment = (key: string) => key.slice(key.indexOf('__') + 2);

async function stampRetiredPinTimes(
  rosterRef: admin.firestore.DocumentReference,
  keys: ReadonlySet<string>,
  haveDocs: readonly admin.firestore.QueryDocumentSnapshot[],
  now: number,
  prune: boolean
): Promise<void> {
  try {
    const snap = await rosterRef.get();
    if (!snap.exists) return;
    const raw: unknown = snap.get('retiredPinsAt');
    const existing =
      raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const has = (seg: string) => typeof existing[seg] === 'number';
    const updates = new Map<string, number | admin.firestore.FieldValue>();
    for (const d of haveDocs) {
      const seg = retiredKeySegment(d.id);
      const at: unknown = d.get('updatedAt');
      if (!has(seg) && !updates.has(seg) && (!prune || keys.has(d.id))) {
        updates.set(seg, typeof at === 'number' ? at : now);
      }
    }
    for (const key of keys) {
      const seg = retiredKeySegment(key);
      if (!has(seg) && !updates.has(seg)) updates.set(seg, now);
    }
    if (prune && keys.size > 0) {
      const kept = new Set([...keys].map(retiredKeySegment));
      for (const seg of Object.keys(existing)) {
        if (!kept.has(seg))
          updates.set(seg, admin.firestore.FieldValue.delete());
      }
    }
    const path = (seg: string) =>
      new admin.firestore.FieldPath('retiredPinsAt', seg);
    const [first, ...rest] = [...updates];
    if (!first) return;
    await rosterRef.update(
      path(first[0]),
      first[1],
      ...rest.flatMap(([seg, value]) => [path(seg), value])
    );
  } catch (err) {
    console.warn(
      '[recordRetiredPins] retiredPinsAt stamp failed',
      safeErr(err)
    );
  }
}

const PIN_LOGIN_ATTEMPTS_COLLECTION = 'pin_login_attempts';
const PIN_LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const PIN_LOGIN_MAX_FAILURES = 10;
export const PIN_LOGIN_MAX_IDENTITIES = 3;
export const PIN_LOGIN_SESSION_MAX_FAILURES = 30;
export const PIN_LOGIN_SESSION_MAX_DAILY_FAILURES = 150;
const PIN_LOGIN_SESSION_DAY_MS = 24 * 60 * 60 * 1000;
export const PIN_LOGIN_SESSION_HARD_DAILY_FAILURES = 300;
export const PIN_LOGIN_MAX_CALLERS_PER_STUDENT = 3;
const PIN_LOGIN_CLAIM_TTL_MS = 24 * 60 * 60 * 1000;

export interface PinLoginAttempts {
  windowStart: number;
  failures: number;
  indexKeys: string[];
}

export interface PinLoginSessionBudget {
  windowStart: number;
  failures: number;
  dayStart: number;
  dayFailures: number;
}

export function readPinLoginAttempts(
  data: admin.firestore.DocumentData | undefined,
  now: number
): PinLoginAttempts {
  const windowStart =
    typeof data?.windowStart === 'number' ? data.windowStart : 0;
  if (!data || now - windowStart >= PIN_LOGIN_WINDOW_MS) {
    return { windowStart: now, failures: 0, indexKeys: [] };
  }
  return {
    windowStart,
    failures: typeof data.failures === 'number' ? data.failures : 0,
    indexKeys: Array.isArray(data.indexKeys)
      ? data.indexKeys.filter(
          (k: unknown): k is string => typeof k === 'string'
        )
      : [],
  };
}

export function readPinLoginSession(
  data: admin.firestore.DocumentData | undefined,
  now: number
): PinLoginSessionBudget {
  const { windowStart, failures } = readPinLoginAttempts(data, now);
  const dayStart = typeof data?.dayStart === 'number' ? data.dayStart : 0;
  if (!data || now - dayStart >= PIN_LOGIN_SESSION_DAY_MS) {
    return { windowStart, failures, dayStart: now, dayFailures: 0 };
  }
  return {
    windowStart,
    failures,
    dayStart,
    dayFailures: typeof data.dayFailures === 'number' ? data.dayFailures : 0,
  };
}

function readPinLoginCallers(
  data: admin.firestore.DocumentData | undefined
): string[] {
  return Array.isArray(data?.callerUids)
    ? data.callerUids.filter((u: unknown): u is string => typeof u === 'string')
    : [];
}

function pinLoginBlocked(a: PinLoginAttempts, indexKey: string): boolean {
  if (a.failures >= PIN_LOGIN_MAX_FAILURES) return true;
  return (
    a.indexKeys.length >= PIN_LOGIN_MAX_IDENTITIES &&
    !a.indexKeys.includes(indexKey)
  );
}

function pinLoginSessionBlocked(s: PinLoginSessionBudget): boolean {
  return (
    s.failures >= PIN_LOGIN_SESSION_MAX_FAILURES ||
    s.dayFailures >= PIN_LOGIN_SESSION_MAX_DAILY_FAILURES
  );
}

export function pinLoginExpireAt(
  windowStart: number
): admin.firestore.Timestamp {
  return admin.firestore.Timestamp.fromMillis(
    windowStart + 2 * PIN_LOGIN_WINDOW_MS
  );
}

export interface PinLoginRefs {
  caller: admin.firestore.DocumentReference;
  claim: admin.firestore.DocumentReference;
  shared: admin.firestore.DocumentReference[];
}

export function pinLoginRefs(
  db: admin.firestore.Firestore,
  sessionId: string,
  callerUid: string,
  indexKey: string,
  teacherUid: string,
  rosterIds: readonly string[]
): PinLoginRefs {
  const col = db.collection(PIN_LOGIN_ATTEMPTS_COLLECTION);
  return {
    caller: col.doc(`${sessionId}__${callerUid}`),
    claim: col.doc(`claim__${sessionId}__${indexKey}`),
    shared: [
      col.doc(`session__${sessionId}`),
      ...rosterIds.map((rosterId) =>
        col.doc(`roster__${teacherUid}__${rosterId.replace(/\//g, '_')}`)
      ),
    ],
  };
}

export function pinLoginLimited(
  a: PinLoginAttempts,
  shared: readonly PinLoginSessionBudget[],
  callers: readonly string[],
  callerUid: string,
  indexKey: string,
  { cleanTry = true }: { cleanTry?: boolean } = {}
): boolean {
  if (pinLoginBlocked(a, indexKey)) return true;
  if (callers.includes(callerUid)) return false;
  if (
    shared.some((s) => s.dayFailures >= PIN_LOGIN_SESSION_HARD_DAILY_FAILURES)
  )
    return true;
  if (!shared.some(pinLoginSessionBlocked)) return false;
  return !cleanTry || a.failures > 0 || a.indexKeys.length > 0;
}

export function recordPinLoginMiss(
  tx: admin.firestore.Transaction,
  refs: Pick<PinLoginRefs, 'caller' | 'shared'>,
  a: PinLoginAttempts,
  shared: PinLoginSessionBudget[]
): void {
  a.failures += 1;
  shared.forEach((s, i) => {
    s.failures += 1;
    s.dayFailures += 1;
    tx.set(refs.shared[i], {
      ...s,
      expireAt: admin.firestore.Timestamp.fromMillis(
        Math.max(
          s.windowStart + 2 * PIN_LOGIN_WINDOW_MS,
          s.dayStart + PIN_LOGIN_SESSION_DAY_MS
        )
      ),
    });
  });
  tx.set(refs.caller, { ...a, expireAt: pinLoginExpireAt(a.windowStart) });
}

export interface PinLoginMatch {
  pseudonym: string;
  classId: string;
  orgId: string;
}

export type PinLoginDecision =
  | { outcome: 'minted'; match: PinLoginMatch }
  | { outcome: 'miss' }
  | { outcome: 'rate-limited' };

export async function decidePinLogin(
  db: admin.firestore.Firestore,
  refs: PinLoginRefs,
  indexRefs: readonly admin.firestore.DocumentReference[],
  callerUid: string,
  indexKey: string,
  rejoinOnly = false
): Promise<PinLoginDecision> {
  return db.runTransaction(async (tx) => {
    const n = refs.shared.length;
    const snaps = await Promise.all(
      [refs.caller, refs.claim, ...refs.shared, ...indexRefs].map((r) =>
        tx.get(r)
      )
    );
    const [callerSnap, claimSnap] = snaps;
    const sharedSnaps = snaps.slice(2, 2 + n);
    const indexSnaps = snaps.slice(2 + n);
    const now = Date.now();
    const a = readPinLoginAttempts(callerSnap.data(), now);
    const shared = sharedSnaps.map((snap) =>
      readPinLoginSession(snap.data(), now)
    );
    const callers = readPinLoginCallers(claimSnap.data());
    const blocked =
      (rejoinOnly && !callers.includes(callerUid)) ||
      pinLoginLimited(a, shared, callers, callerUid, indexKey);

    let match: PinLoginMatch | null = null;
    for (const indexSnap of indexSnaps) {
      if (!indexSnap.exists) continue;
      const entry = indexSnap.data() ?? {};
      const pseudonym =
        typeof entry.pseudonym === 'string' ? entry.pseudonym : '';
      const classId = typeof entry.classId === 'string' ? entry.classId : '';
      const orgId = typeof entry.orgId === 'string' ? entry.orgId : '';
      if (pseudonym && classId) {
        match = { pseudonym, classId, orgId };
        break;
      }
    }

    if (!match) {
      recordPinLoginMiss(tx, refs, a, shared);
      return { outcome: blocked ? 'rate-limited' : 'miss' };
    }

    if (
      blocked ||
      (!callers.includes(callerUid) &&
        callers.length >= PIN_LOGIN_MAX_CALLERS_PER_STUDENT)
    ) {
      return { outcome: 'rate-limited' };
    }
    if (!a.indexKeys.includes(indexKey)) a.indexKeys.push(indexKey);
    tx.set(refs.claim, {
      callerUids: callers.includes(callerUid)
        ? callers
        : [...callers, callerUid],
      expireAt: admin.firestore.Timestamp.fromMillis(
        now + PIN_LOGIN_CLAIM_TTL_MS
      ),
    });
    tx.set(refs.caller, { ...a, expireAt: pinLoginExpireAt(a.windowStart) });
    return { outcome: 'minted', match };
  });
}

interface PinLoginRequestData {
  kind?: unknown;
  sessionId?: unknown;
  code?: unknown;
  pin?: unknown;
  period?: unknown;
}

export const pinLoginV1 = onCall(
  {
    memory: '256MiB',
    secrets: [STUDENT_PSEUDONYM_HMAC_SECRET],
    invoker: 'public',
    cors: ALLOWED_ORIGINS,
  },
  async (request) => {
    await assertViewAsAllowed(request);
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    const callerUid = request.auth.uid;
    const data = (request.data ?? {}) as PinLoginRequestData;
    const kind =
      data.kind === 'quiz' || data.kind === 'video-activity' ? data.kind : null;
    const pin = typeof data.pin === 'string' ? data.pin.trim() : '';
    const period = typeof data.period === 'string' ? data.period : '';
    if (!kind) {
      throw new HttpsError('invalid-argument', 'kind is required.');
    }
    if (!pin) {
      throw new HttpsError('invalid-argument', 'pin is required.');
    }

    const db = admin.firestore();

    let sessionRef: admin.firestore.DocumentReference;
    if (kind === 'quiz') {
      const code =
        typeof data.code === 'string' ? normalizeQuizCode(data.code) : '';
      if (!code) {
        throw new HttpsError('invalid-argument', 'code is required for quiz.');
      }
      const codeMatch = await db
        .collection('quiz_sessions')
        .where('code', '==', code)
        .where('status', 'in', ['waiting', 'active', 'paused'])
        .limit(10)
        .get();
      if (codeMatch.empty) {
        const anyMatch = await db
          .collection('quiz_sessions')
          .where('code', '==', code)
          .limit(1)
          .get();
        console.warn('[pinLoginV1] fallback', {
          kind,
          reason: 'no-joinable-session',
          codeExisted: !anyMatch.empty,
          period,
        });
        return { matched: false, reason: 'no-joinable-session' };
      }
      const owner = await quizJoinCodeOwner(db, code);
      const owned = owner
        ? codeMatch.docs.filter((d) => d.data().teacherUid === owner)
        : codeMatch.docs;
      const wanted =
        typeof data.sessionId === 'string' && data.sessionId
          ? data.sessionId
          : null;
      const picked = wanted ? owned.find((d) => d.id === wanted) : owned[0];
      if (!picked) {
        console.warn('[pinLoginV1] fallback', {
          kind,
          reason: 'no-joinable-session',
          sessionId: wanted,
          period,
        });
        return { matched: false, reason: 'no-joinable-session' };
      }
      sessionRef = picked.ref;
    } else {
      const sessionId =
        typeof data.sessionId === 'string' ? data.sessionId : '';
      if (!sessionId || sessionId.includes('/')) {
        throw new HttpsError(
          'invalid-argument',
          'sessionId is required for video-activity.'
        );
      }
      sessionRef = db.collection('video_activity_sessions').doc(sessionId);
    }

    const sessionSnap = await sessionRef.get();
    if (!sessionSnap.exists) {
      console.warn('[pinLoginV1] fallback', {
        kind,
        reason: 'session-not-found',
        sessionId: sessionRef.id,
        period,
      });
      return { matched: false, reason: 'session-not-found' };
    }
    const sessionData = sessionSnap.data() ?? {};
    if (
      kind === 'video-activity' &&
      sessionData.status === 'ended' &&
      sessionData.sessionMode !== 'teacher'
    ) {
      console.warn('[pinLoginV1] fallback', {
        kind,
        reason: 'no-joinable-session',
        sessionId: sessionRef.id,
        period,
      });
      return { matched: false, reason: 'no-joinable-session' };
    }
    if (
      sessionData.allowAnonymousJoin === false &&
      sessionData.mode !== 'view-only'
    ) {
      console.warn('[pinLoginV1] rejected', {
        kind,
        reason: 'anonymous-join-disabled',
        sessionId: sessionRef.id,
      });
      throw new HttpsError(
        'permission-denied',
        'Sign in to join this activity.'
      );
    }
    const teacherUid =
      typeof sessionData.teacherUid === 'string' ? sessionData.teacherUid : '';
    if (!teacherUid) {
      console.warn('[pinLoginV1] fallback', {
        kind,
        reason: 'session-missing-teacher',
        sessionId: sessionRef.id,
        period,
      });
      return { matched: false, reason: 'session-missing-teacher' };
    }
    const rosterIds = Array.isArray(sessionData.rosterIds)
      ? sessionData.rosterIds.filter(
          (r: unknown): r is string => typeof r === 'string' && r.length > 0
        )
      : [];
    if (rosterIds.length === 0) {
      console.warn('[pinLoginV1] fallback', {
        kind,
        reason: 'no-rosters-on-session',
        sessionId: sessionRef.id,
        teacherUid,
        period,
      });
      return { matched: false, reason: 'no-rosters-on-session' };
    }

    const indexKey = pinIndexKey(period, pin);
    const rejoinOnly = !isBridgeablePin(pin);

    const attemptRefs = pinLoginRefs(
      db,
      sessionRef.id,
      callerUid,
      indexKey,
      teacherUid,
      rosterIds
    );
    const counters = await Promise.all(
      [attemptRefs.caller, attemptRefs.claim, ...attemptRefs.shared].map((r) =>
        r.get()
      )
    ).catch((err: unknown) => {
      console.error('[pinLoginV1] attempt check failed:', safeErr(err));
      return null;
    });
    if (
      rejoinOnly &&
      !readPinLoginCallers(counters?.[1].data()).includes(callerUid)
    ) {
      console.warn('[pinLoginV1] fallback', {
        kind,
        reason: 'short-pin',
        sessionId: sessionRef.id,
      });
      return { matched: false, reason: 'short-pin' };
    }
    const now = Date.now();
    if (
      !counters ||
      pinLoginLimited(
        readPinLoginAttempts(counters[0].data(), now),
        counters.slice(2).map((snap) => readPinLoginSession(snap.data(), now)),
        readPinLoginCallers(counters[1].data()),
        callerUid,
        indexKey
      )
    ) {
      console.warn('[pinLoginV1] fallback', {
        kind,
        reason: 'rate-limited',
        sessionId: sessionRef.id,
      });
      return { matched: false, reason: 'rate-limited' };
    }

    const indexRefs = rosterIds.map((rosterId) =>
      db
        .collection('users')
        .doc(teacherUid)
        .collection('rosters')
        .doc(rosterId)
        .collection(PIN_INDEX_SUBCOLLECTION)
        .doc(indexKey)
    );

    const decision = await decidePinLogin(
      db,
      attemptRefs,
      indexRefs,
      callerUid,
      indexKey,
      rejoinOnly
    ).catch((err: unknown): PinLoginDecision => {
      console.error('[pinLoginV1] attempt record failed:', safeErr(err));
      return { outcome: 'rate-limited' };
    });
    if (decision.outcome === 'rate-limited') {
      console.warn('[pinLoginV1] fallback', {
        kind,
        reason: 'rate-limited',
        sessionId: sessionRef.id,
      });
      return { matched: false, reason: 'rate-limited' };
    }

    if (decision.outcome === 'miss') {
      console.warn('[pinLoginV1] fallback', {
        kind,
        reason: 'no-index-entry',
        sessionId: sessionRef.id,
        teacherUid,
        rosterCount: rosterIds.length,
        period,
      });
      return { matched: false, reason: 'no-index-entry' };
    }
    const matched = decision.match;

    let customToken: string;
    try {
      customToken = await admin.auth().createCustomToken(matched.pseudonym, {
        studentRole: true,
        orgId: matched.orgId,
        classIds: [matched.classId],
        pinLogin: true,
        pinSessionId: sessionRef.id,
      });
    } catch (err) {
      console.error('[pinLoginV1] createCustomToken failed:', safeErr(err));
      throw new HttpsError('internal', 'Failed to mint auth token.');
    }

    return { matched: true, customToken };
  }
);

import {
  HttpsError,
  onCall,
  type CallableRequest,
} from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import type { DocumentSnapshot, Firestore } from 'firebase-admin/firestore';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import { ALLOWED_ORIGINS } from '../classlinkShared';
import {
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
  STUDENT_PSEUDONYM_HMAC_SECRET,
} from '../secrets';
import { assertViewAsAllowed } from '../viewAsGuard';
import {
  ASSIGNMENT_COLLECTION_BY_KIND,
  SESSION_COLLECTION_BY_KIND,
  STUDENT_ASSIGNMENT_ITEMS,
  STUDENT_ASSIGNMENT_KINDS,
  STUDENT_ASSIGNMENTS_ROOT,
  handleSetAssignmentTargets,
  sanitizeOverride,
  type AssignmentKind,
} from '../studentAssignmentTargets';
import {
  refKey,
  uidForRef,
  type StudentTargetRef,
  type TargetAuthorizationContext,
} from '../studentTargetDirectory';
import {
  SUPPORT_ACCOMMODATIONS_COLLECTION,
  SUPPORT_ACCOMMODATION_KEYS,
  SUPPORT_STAFF_GRANTS_COLLECTION,
  mergeSupportAccommodations,
  schoolYearOf,
  supportAccommodationsId,
  type SupportAccommodationKey,
  type SupportAccommodationsDoc,
  type SupportStaffGrant,
} from '../shared/supportStaff';
import {
  addLogEntry,
  assertSupportStaffFeature,
  liveGrant,
  loadStaffGrants,
} from './grants';
import { CLASS_LIVE_SECRETS, classLive, type ClassLive } from './classLive';
import {
  CASELOAD_KINDS,
  assignedInClass,
  loadTeacherSessions,
  pointerKey,
  sessionClassIdsIn,
  sessionTargetsClass,
  schoolYearStart,
  toMillis,
  type CaseloadKind,
} from './caseload';
import { teacherIssuerOrgs } from '../issuerClassId';
import {
  withAnswerChoicesApplied,
  type QuizChoiceSource,
} from './answerChoices';

const KEY_SET = new Set<string>(SUPPORT_ACCOMMODATION_KEYS);
const MAX_ID = 200;
const REFAN_POINTER_LIMIT = 300;
const REFAN_CONCURRENCY = 5;
const OVERRIDES_FIELD = 'overridesBySourcedId';

const isKey = (k: unknown): k is SupportAccommodationKey =>
  typeof k === 'string' && KEY_SET.has(k);

const idString = (v: unknown): string | null =>
  typeof v === 'string' && v.length > 0 && v.length <= MAX_ID ? v : null;

export function refForStudentKey(studentSourcedId: string): StudentTargetRef {
  return studentSourcedId.startsWith('test:')
    ? { kind: 'test', email: studentSourcedId.slice(5) }
    : { kind: 'classlink', sourcedId: studentSourcedId };
}

export function sanitizeStandingFields(
  raw: unknown
): Partial<Record<SupportAccommodationKey, unknown>> {
  const clean = (sanitizeOverride(raw) ?? {}) as Record<string, unknown>;
  const out: Partial<Record<SupportAccommodationKey, unknown>> = {};
  for (const key of SUPPORT_ACCOMMODATION_KEYS) {
    if (clean[key] !== undefined) out[key] = clean[key];
  }
  return out;
}

export function readAccommodationsDoc(
  data: unknown
): SupportAccommodationsDoc | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Partial<SupportAccommodationsDoc>;
  if (typeof d.studentSourcedId !== 'string') return null;
  const changes: SupportAccommodationsDoc['changes'] = {};
  for (const [k, v] of Object.entries(d.changes ?? {})) {
    if (
      isKey(k) &&
      v &&
      typeof v.byEmail === 'string' &&
      typeof v.at === 'number'
    ) {
      changes[k] = { byEmail: v.byEmail, at: v.at };
    }
  }
  return {
    studentSourcedId: d.studentSourcedId,
    classlinkClassId:
      typeof d.classlinkClassId === 'string' ? d.classlinkClassId : null,
    override: sanitizeStandingFields(d.override ?? {}),
    cleared: Array.isArray(d.cleared) ? d.cleared.filter(isKey) : [],
    changes,
    carriedIn: d.carriedIn === true,
    ...(d.startHold === true ? { startHold: true } : {}),
    ...(d.startHoldChange &&
    typeof d.startHoldChange.byEmail === 'string' &&
    typeof d.startHoldChange.at === 'number'
      ? {
          startHoldChange: {
            byEmail: d.startHoldChange.byEmail,
            at: d.startHoldChange.at,
          },
        }
      : {}),
    updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
    schoolYear: typeof d.schoolYear === 'string' ? d.schoolYear : '',
  };
}

export interface AccommodationsPatch {
  set: Partial<Record<SupportAccommodationKey, unknown>>;
  clear: SupportAccommodationKey[];
}

export function parsePatch(raw: unknown): AccommodationsPatch {
  const src = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<
    string,
    unknown
  >;
  const set = sanitizeStandingFields(src.set ?? {});
  const clear = (Array.isArray(src.clear) ? src.clear : [])
    .filter(isKey)
    .filter((k) => set[k] === undefined);
  return { set, clear: [...new Set(clear)] };
}

export function applyPatch(
  prev: SupportAccommodationsDoc | null,
  base: Pick<SupportAccommodationsDoc, 'studentSourcedId' | 'classlinkClassId'>,
  patch: AccommodationsPatch,
  actorEmail: string,
  now: number,
  carryIn = false
): { next: SupportAccommodationsDoc; changed: SupportAccommodationKey[] } {
  const isClass = base.classlinkClassId !== null;
  const override = { ...(prev?.override ?? {}) };
  const cleared = new Set(prev?.cleared ?? []);
  const changes = { ...(prev?.changes ?? {}) };
  const changed: SupportAccommodationKey[] = [];
  const stamp = (key: SupportAccommodationKey) => {
    changes[key] = { byEmail: actorEmail, at: now };
    changed.push(key);
  };
  for (const key of SUPPORT_ACCOMMODATION_KEYS) {
    const value = patch.set[key];
    if (value === undefined) continue;
    if (carryIn && (changes[key] || override[key] !== undefined)) continue;
    if (
      JSON.stringify(override[key]) === JSON.stringify(value) &&
      !cleared.has(key)
    )
      continue;
    override[key] = value;
    cleared.delete(key);
    stamp(key);
  }
  if (!carryIn) {
    for (const key of patch.clear) {
      const had = override[key] !== undefined;
      delete override[key];
      if (isClass && !cleared.has(key)) {
        cleared.add(key);
        stamp(key);
      } else if (had) {
        stamp(key);
      }
    }
  }
  return {
    next: {
      studentSourcedId: base.studentSourcedId,
      classlinkClassId: base.classlinkClassId,
      override,
      cleared: isClass ? [...cleared] : [],
      changes,
      carriedIn: isClass && (carryIn || prev?.carriedIn === true),
      ...(prev?.startHold ? { startHold: true } : {}),
      ...(prev?.startHoldChange
        ? { startHoldChange: prev.startHoldChange }
        : {}),
      updatedAt: now,
      schoolYear: schoolYearOf(now),
    },
    changed,
  };
}

async function loadSet(
  db: Firestore,
  studentSourcedId: string,
  classlinkClassId: string | null,
  now: number
): Promise<SupportAccommodationsDoc | null> {
  const snap = await db
    .collection(SUPPORT_ACCOMMODATIONS_COLLECTION)
    .doc(supportAccommodationsId(studentSourcedId, classlinkClassId))
    .get();
  const doc = readAccommodationsDoc(snap.data());
  return doc && doc.schoolYear === schoolYearOf(now) ? doc : null;
}

async function withRosters(
  db: Firestore,
  grants: SupportStaffGrant[]
): Promise<SupportStaffGrant[]> {
  const paths = [
    ...new Set(
      grants.map((g) => `users/${g.teacherUid}/rosters/${g.rosterId}`)
    ),
  ];
  if (paths.length === 0) return [];
  const snaps = await db.getAll(...paths.map((p) => db.doc(p)));
  const live = new Set(snaps.filter((s) => s.exists).map((s) => s.ref.path));
  return grants.filter((g) =>
    live.has(`users/${g.teacherUid}/rosters/${g.rosterId}`)
  );
}

export async function liveGrantsForStudent(
  db: Firestore,
  studentSourcedId: string,
  now: number
): Promise<SupportStaffGrant[]> {
  const snap = await db
    .collection(SUPPORT_STAFF_GRANTS_COLLECTION)
    .where('studentSourcedId', '==', studentSourcedId)
    .get();
  return withRosters(
    db,
    snap.docs
      .map((d) => liveGrant(d.data(), now))
      .filter((g): g is SupportStaffGrant => g !== null)
  );
}

export async function liveOnly(
  grants: SupportStaffGrant[],
  isLive: ClassLive
): Promise<SupportStaffGrant[]> {
  const checks = new Map<string, Promise<boolean>>();
  const keep = await Promise.all(
    grants.map((g) => {
      const k = `${g.teacherUid}\u0000${g.rosterId}\u0000${g.classlinkClassId}\u0000${g.studentSourcedId}`;
      const hit = checks.get(k) ?? isLive(g);
      checks.set(k, hit);
      return hit;
    })
  );
  return grants.filter((_, i) => keep[i]);
}

const pairKey = (teacherUid: string, classId: string) =>
  `${teacherUid}\u0000${classId}`;

async function hasStarted(
  db: Firestore,
  kind: AssignmentKind,
  sessionId: string,
  uid: string
): Promise<boolean> {
  const session = db
    .collection(SESSION_COLLECTION_BY_KIND[kind])
    .doc(sessionId);
  if (kind === 'mini-app') {
    const [byId, byField] = await Promise.all([
      session.collection('submissions').doc(uid).get(),
      session
        .collection('submissions')
        .where('studentUid', '==', uid)
        .limit(1)
        .get(),
    ]);
    return byId.exists || !byField.empty;
  }
  const sub = kind === 'flashcards' ? 'progress' : 'responses';
  return (await session.collection(sub).doc(uid).get()).exists;
}

const NO_NEW_TARGETS: TargetAuthorizationContext = {
  classIdBySourcedId: new Map(),
  classIdByTestEmail: new Map(),
  testClassAuthorized: false,
};

const addInClassContext = (
  ref: StudentTargetRef,
  classId: string
): TargetAuthorizationContext =>
  ref.kind === 'classlink'
    ? {
        ...NO_NEW_TARGETS,
        classIdBySourcedId: new Map([[ref.sourcedId, classId]]),
      }
    : {
        ...NO_NEW_TARGETS,
        classIdByTestEmail: new Map([[ref.email, classId]]),
        testClassAuthorized: true,
      };

export interface StandingOverrideDeps {
  hmacSecret: string;
  setTargets: typeof handleSetAssignmentTargets;
  onReadAloudGained?: (sessionId: string, locales: string[]) => Promise<void>;
}

export interface StandingOverrideTarget {
  teacherUid: string;
  kind: AssignmentKind;
  assignmentId: string;
  sessionId: string;
  assignment: DocumentSnapshot;
  ref: StudentTargetRef;
  addInClassId: string | null;
  targetMode: 'class' | 'students';
  override: Record<string, unknown>;
}

export async function fanStandingOverride(
  db: Firestore,
  deps: StandingOverrideDeps,
  target: StandingOverrideTarget
): Promise<boolean> {
  const key = refKey(target.ref);
  const sanitized = sanitizeOverride(target.override);
  const addInClassId = target.addInClassId;
  const res = await deps.setTargets(
    db,
    target.teacherUid,
    deps.hmacSecret,
    {
      assignmentId: target.assignmentId,
      kind: target.kind,
      sessionId: target.sessionId,
      add: addInClassId === null ? [] : [target.ref],
      remove: [],
      overridesBySourcedId: { [key]: sanitized },
      window: {},
      targetMode: target.targetMode,
    },
    () =>
      Promise.resolve(
        addInClassId === null
          ? NO_NEW_TARGETS
          : addInClassContext(target.ref, addInClassId)
      ),
    [],
    deps.onReadAloudGained
  );
  if (addInClassId !== null && res.skipped.length > 0) return false;
  if (target.assignment.exists) {
    await target.assignment.ref.update(
      new admin.firestore.FieldPath(OVERRIDES_FIELD, key),
      sanitized ?? admin.firestore.FieldValue.delete()
    );
  }
  return true;
}

export interface RefanDeps {
  hmacSecret: string;
  setTargets?: typeof handleSetAssignmentTargets;
  isLive: ClassLive;
  quizChoices?: (
    teacherUid: string,
    sessionId: string
  ) => Promise<QuizChoiceSource | null>;
}

export async function refanSupportAccommodations(
  db: Firestore,
  deps: RefanDeps,
  studentSourcedId: string,
  changed: SupportAccommodationKey[],
  now: number,
  onlyClassId: string | null
): Promise<{ updated: number; skippedStarted: number }> {
  const result = { updated: 0, skippedStarted: 0 };
  if (changed.length === 0) return result;
  const grants = await liveOnly(
    (await liveGrantsForStudent(db, studentSourcedId, now)).filter(
      (g) => onlyClassId === null || g.classlinkClassId === onlyClassId
    ),
    deps.isLive
  );
  const scope = new Set(
    grants.map((g) => pairKey(g.teacherUid, g.classlinkClassId))
  );
  if (scope.size === 0) return result;
  const ref = refForStudentKey(studentSourcedId);
  const uid = uidForRef(ref, deps.hmacSecret);
  const pointers = await db
    .collection(STUDENT_ASSIGNMENTS_ROOT)
    .doc(uid)
    .collection(STUDENT_ASSIGNMENT_ITEMS)
    .orderBy('createdAt', 'desc')
    .limit(REFAN_POINTER_LIMIT)
    .get();
  const pointerIds = new Set(pointers.docs.map((d) => d.id));
  const wide = await loadSet(db, studentSourcedId, null, now);
  const classSets = new Map<string, SupportAccommodationsDoc | null>();
  const setTargets = deps.setTargets ?? handleSetAssignmentTargets;
  const readAloudAfter = async (
    teacherUid: string,
    sessionId: string,
    locales: string[]
  ) => {
    const { prepareReadAloudAfterTargets } = await import('../quizReadAloud');
    await prepareReadAloudAfterTargets(sessionId, teacherUid, locales);
  };
  const withChoices = async (
    kind: AssignmentKind,
    teacherUid: string,
    sessionId: string,
    current: Record<string, unknown>,
    next: Record<string, unknown>
  ) =>
    kind === 'quiz' && deps.quizChoices
      ? withAnswerChoicesApplied(
          current,
          next,
          () =>
            deps.quizChoices?.(teacherUid, sessionId) ?? Promise.resolve(null)
        )
      : next;
  const fanDeps = (teacherUid: string): StandingOverrideDeps => ({
    hmacSecret: deps.hmacSecret,
    setTargets,
    onReadAloudGained: (sessionId, locales) =>
      readAloudAfter(teacherUid, sessionId, locales),
  });

  const work = pointers.docs.filter((d) => {
    const p = d.data();
    return (
      typeof p.teacherUid === 'string' &&
      typeof p.classId === 'string' &&
      typeof p.sessionId === 'string' &&
      typeof p.kind === 'string' &&
      (STUDENT_ASSIGNMENT_KINDS as readonly string[]).includes(p.kind) &&
      p.excluded !== true &&
      scope.has(pairKey(p.teacherUid, p.classId))
    );
  });

  const one = async (d: (typeof work)[number]) => {
    const p = d.data();
    const kind = p.kind as AssignmentKind;
    const classId = p.classId as string;
    if (await hasStarted(db, kind, p.sessionId as string, uid)) {
      result.skippedStarted += 1;
      return;
    }
    if (!classSets.has(classId)) {
      classSets.set(classId, await loadSet(db, studentSourcedId, classId, now));
    }
    const effective = mergeSupportAccommodations(wide, classSets.get(classId));
    const current = (p.override ?? {}) as Record<string, unknown>;
    const patched: Record<string, unknown> = { ...current };
    for (const k of changed) {
      if (effective[k] !== undefined) patched[k] = effective[k];
      else delete patched[k];
    }
    const next = await withChoices(
      kind,
      p.teacherUid as string,
      p.sessionId as string,
      current,
      patched
    );
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    const assignmentRef = db
      .collection('users')
      .doc(p.teacherUid as string)
      .collection(ASSIGNMENT_COLLECTION_BY_KIND[kind])
      .doc(d.id);
    const assignment = await assignmentRef.get();
    const targetMode: unknown = assignment.get('targetMode');
    if (targetMode !== 'class' && targetMode !== 'students') return;
    await fanStandingOverride(db, fanDeps(p.teacherUid as string), {
      teacherUid: p.teacherUid as string,
      kind,
      assignmentId: d.id,
      sessionId: p.sessionId as string,
      assignment,
      ref,
      addInClassId: null,
      targetMode,
      override: next,
    });
    result.updated += 1;
  };

  type KindSession = {
    kind: CaseloadKind;
    id: string;
    data: Record<string, unknown>;
  };
  const sessionsByTeacher = new Map<string, Promise<KindSession[]>>();
  const visited = new Set<string>();
  const issuerOrgs = teacherIssuerOrgs(db);
  const unstarted = async (g: SupportStaffGrant, s: KindSession) => {
    const assignmentId = pointerKey(s.kind, s.id, s.data);
    if (pointerIds.has(assignmentId)) return;
    if (s.data.individualTargeting === true) return;
    const issuerOrgId = await issuerOrgs(
      g.teacherUid,
      sessionClassIdsIn(s.data)
    );
    if (
      !sessionTargetsClass(s.data, g.classlinkClassId, g.rosterId, issuerOrgId)
    )
      return;
    const doneKey = `${g.teacherUid}\u0000${s.kind}\u0000${s.id}`;
    if (visited.has(doneKey)) return;
    visited.add(doneKey);
    const closeAt = toMillis(s.data.closeAt);
    if (
      s.data.status === 'ended' ||
      toMillis(s.data.endedAt) !== null ||
      (closeAt !== null && closeAt <= now)
    )
      return;
    const pointerSnap = await db
      .collection(STUDENT_ASSIGNMENTS_ROOT)
      .doc(uid)
      .collection(STUDENT_ASSIGNMENT_ITEMS)
      .doc(assignmentId)
      .get();
    const pointer = pointerSnap.exists ? pointerSnap.data() : undefined;
    if (!assignedInClass(s.kind, s.id, s.data, pointer, g, issuerOrgId)) return;
    if (await hasStarted(db, s.kind, s.id, uid)) {
      result.skippedStarted += 1;
      return;
    }
    if (!classSets.has(g.classlinkClassId)) {
      classSets.set(
        g.classlinkClassId,
        await loadSet(db, studentSourcedId, g.classlinkClassId, now)
      );
    }
    const effective = mergeSupportAccommodations(
      wide,
      classSets.get(g.classlinkClassId)
    );
    const current = (pointer?.override ?? {}) as Record<string, unknown>;
    const patched: Record<string, unknown> = { ...current };
    for (const k of new Set([...changed, ...Object.keys(effective)])) {
      const v = effective[k as SupportAccommodationKey];
      if (v !== undefined) patched[k] = v;
      else if (changed.includes(k as SupportAccommodationKey))
        delete patched[k];
    }
    const next = await withChoices(
      s.kind,
      g.teacherUid,
      s.id,
      current,
      patched
    );
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    const assignmentRef = db
      .collection('users')
      .doc(g.teacherUid)
      .collection(ASSIGNMENT_COLLECTION_BY_KIND[s.kind])
      .doc(assignmentId);
    const assignment = await assignmentRef.get();
    const mode: unknown = assignment.get('targetMode');
    const stored: unknown = assignment.get('targetStudents');
    if (mode === 'students') return;
    if (mode === undefined && Array.isArray(stored) && stored.length > 0)
      return;
    if (mode !== undefined && mode !== 'class') return;
    const fanned = await fanStandingOverride(db, fanDeps(g.teacherUid), {
      teacherUid: g.teacherUid,
      kind: s.kind,
      assignmentId,
      sessionId: s.id,
      assignment,
      ref,
      addInClassId: g.classlinkClassId,
      targetMode: 'class',
      override: next,
    });
    if (!fanned) return;
    result.updated += 1;
  };

  const classGrants = [
    ...new Map(
      grants.map((g) => [
        `${pairKey(g.teacherUid, g.classlinkClassId)}\u0000${g.rosterId}`,
        g,
      ])
    ).values(),
  ];
  const since = schoolYearStart(now);
  const unstartedJobs: Array<() => Promise<void>> = [];
  for (const g of classGrants) {
    if (!sessionsByTeacher.has(g.teacherUid)) {
      sessionsByTeacher.set(
        g.teacherUid,
        Promise.all(
          CASELOAD_KINDS.map(async (kind) =>
            (await loadTeacherSessions(db, kind, g.teacherUid, since)).map(
              (x) => ({ kind, ...x })
            )
          )
        ).then((lists) => lists.flat())
      );
    }
    unstartedJobs.push(async () => {
      for (const s of (await sessionsByTeacher.get(g.teacherUid)) ?? []) {
        await unstarted(g, s).catch((err: unknown) => {
          logger.warn('[supportAccommodations] re-fan skipped one session', {
            sessionId: s.id,
            error: err instanceof Error ? err.message : String(err),
          });
        });
      }
    });
  }

  for (let i = 0; i < work.length; i += REFAN_CONCURRENCY) {
    await Promise.all(
      work.slice(i, i + REFAN_CONCURRENCY).map((d) =>
        one(d).catch((err: unknown) => {
          logger.warn('[supportAccommodations] re-fan skipped one item', {
            assignmentId: d.id,
            error: err instanceof Error ? err.message : String(err),
          });
        })
      )
    );
  }
  for (let i = 0; i < unstartedJobs.length; i += REFAN_CONCURRENCY) {
    await Promise.all(
      unstartedJobs.slice(i, i + REFAN_CONCURRENCY).map((j) => j())
    );
  }
  return result;
}

export interface SupportCaller {
  uid: string;
  email: string;
}

export type ClientSet = Pick<
  SupportAccommodationsDoc,
  'override' | 'cleared' | 'changes' | 'carriedIn' | 'startHold'
>;

const toClient = (doc: SupportAccommodationsDoc | null): ClientSet | null =>
  doc
    ? {
        override: doc.override,
        cleared: doc.cleared,
        changes: doc.changes,
        carriedIn: doc.carriedIn,
        ...(doc.startHold ? { startHold: true } : {}),
      }
    : null;

export interface TeacherAccommodationsResult {
  classes: Record<
    string,
    Record<string, { wide: ClientSet | null; cls: ClientSet | null }>
  >;
}

export interface StaffAccommodationsResult {
  wide: ClientSet | null;
  classes: Array<{
    teacherUid: string;
    classlinkClassId: string;
    cls: ClientSet | null;
  }>;
}

async function getSets(
  db: Firestore,
  ids: Array<{ sid: string; classId: string | null }>,
  now: number
): Promise<Map<string, SupportAccommodationsDoc | null>> {
  const out = new Map<string, SupportAccommodationsDoc | null>();
  const unique = [
    ...new Map(
      ids.map((i) => [supportAccommodationsId(i.sid, i.classId), i])
    ).keys(),
  ];
  const col = db.collection(SUPPORT_ACCOMMODATIONS_COLLECTION);
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    if (chunk.length === 0) continue;
    const snaps = await db.getAll(...chunk.map((id) => col.doc(id)));
    snaps.forEach((s, j) => {
      const doc = readAccommodationsDoc(s.data());
      out.set(
        chunk[j],
        doc && doc.schoolYear === schoolYearOf(now) ? doc : null
      );
    });
  }
  return out;
}

export async function handleGetTeacherAccommodations(
  db: Firestore,
  caller: SupportCaller,
  now: number,
  isLive: ClassLive
): Promise<TeacherAccommodationsResult> {
  const snap = await db
    .collection(SUPPORT_STAFF_GRANTS_COLLECTION)
    .where('teacherUid', '==', caller.uid)
    .get();
  const grants = await liveOnly(
    snap.docs
      .map((d) => liveGrant(d.data(), now))
      .filter((g): g is SupportStaffGrant => g !== null),
    isLive
  );
  const pairs = new Map<string, { sid: string; classId: string }>();
  for (const g of grants) {
    pairs.set(pairKey(g.classlinkClassId, g.studentSourcedId), {
      sid: g.studentSourcedId,
      classId: g.classlinkClassId,
    });
  }
  const list = [...pairs.values()];
  const sets = await getSets(
    db,
    [
      ...list.map((p) => ({ sid: p.sid, classId: null })),
      ...list.map((p) => ({ sid: p.sid, classId: p.classId })),
    ],
    now
  );
  const classes: TeacherAccommodationsResult['classes'] = {};
  for (const p of list) {
    (classes[p.classId] ??= {})[p.sid] = {
      wide: toClient(sets.get(supportAccommodationsId(p.sid, null)) ?? null),
      cls: toClient(
        sets.get(supportAccommodationsId(p.sid, p.classId)) ?? null
      ),
    };
  }
  return { classes };
}

export async function handleGetStaffAccommodations(
  db: Firestore,
  caller: SupportCaller,
  studentSourcedId: string,
  now: number,
  isLive: ClassLive
): Promise<StaffAccommodationsResult> {
  const grants = await liveOnly(
    await withRosters(
      db,
      (await loadStaffGrants(db, caller.email, now)).filter(
        (g) => g.studentSourcedId === studentSourcedId
      )
    ),
    isLive
  );
  if (grants.length === 0) {
    throw new HttpsError('permission-denied', 'Not attached to this student.');
  }
  const pairs = [
    ...new Map(
      grants.map((g) => [pairKey(g.teacherUid, g.classlinkClassId), g])
    ).values(),
  ];
  const sets = await getSets(
    db,
    [
      { sid: studentSourcedId, classId: null },
      ...pairs.map((g) => ({
        sid: studentSourcedId,
        classId: g.classlinkClassId,
      })),
    ],
    now
  );
  return {
    wide: toClient(
      sets.get(supportAccommodationsId(studentSourcedId, null)) ?? null
    ),
    classes: pairs.map((g) => ({
      teacherUid: g.teacherUid,
      classlinkClassId: g.classlinkClassId,
      cls: toClient(
        sets.get(
          supportAccommodationsId(studentSourcedId, g.classlinkClassId)
        ) ?? null
      ),
    })),
  };
}

export interface SaveAccommodationsInput {
  studentSourcedId: string;
  classlinkClassId: string | null;
  teacherUid: string | null;
  patch: AccommodationsPatch;
  carryIn: boolean;
}

export function parseSaveInput(raw: unknown): SaveAccommodationsInput {
  const src = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<
    string,
    unknown
  >;
  const studentSourcedId = idString(src.studentSourcedId);
  if (!studentSourcedId) {
    throw new HttpsError('invalid-argument', 'Invalid student.');
  }
  const classlinkClassId =
    src.classlinkClassId === null ? null : idString(src.classlinkClassId);
  if (classlinkClassId === null && src.classlinkClassId !== null) {
    throw new HttpsError('invalid-argument', 'Invalid class.');
  }
  const teacherUid =
    src.teacherUid === undefined || src.teacherUid === null
      ? null
      : idString(src.teacherUid);
  if (teacherUid === null && src.teacherUid != null) {
    throw new HttpsError('invalid-argument', 'Invalid teacher.');
  }
  const carryIn = src.carryIn === true;
  if (carryIn && classlinkClassId === null) {
    throw new HttpsError('invalid-argument', 'Carry-in needs a class.');
  }
  return {
    studentSourcedId,
    classlinkClassId,
    teacherUid,
    patch: parsePatch(src),
    carryIn,
  };
}

export async function authorizeSave(
  db: Firestore,
  caller: SupportCaller,
  input: SaveAccommodationsInput,
  now: number,
  isLive: ClassLive
): Promise<{
  role: 'teacher' | 'staff';
  teacherUid: string | null;
  grants: SupportStaffGrant[];
}> {
  const grants = await liveGrantsForStudent(db, input.studentSourcedId, now);
  const actingTeacher =
    input.classlinkClassId !== null &&
    (input.teacherUid === null || input.teacherUid === caller.uid);
  if (actingTeacher) {
    const mine = await liveOnly(
      grants.filter(
        (g) =>
          g.teacherUid === caller.uid &&
          g.classlinkClassId === input.classlinkClassId
      ),
      isLive
    );
    const ok = mine.length > 0;
    if (!ok) {
      throw new HttpsError(
        'permission-denied',
        'No support staff for this student in your class.'
      );
    }
    return { role: 'teacher', teacherUid: caller.uid, grants };
  }
  if (input.carryIn) {
    throw new HttpsError('permission-denied', 'Only the teacher carries in.');
  }
  const mine = await liveOnly(
    grants.filter((g) => g.staffEmail === caller.email),
    isLive
  );
  const ok =
    input.classlinkClassId === null
      ? mine.length > 0
      : mine.some(
          (g) =>
            g.teacherUid === input.teacherUid &&
            g.classlinkClassId === input.classlinkClassId
        );
  if (!ok) {
    throw new HttpsError('permission-denied', 'Not attached to this student.');
  }
  return { role: 'staff', teacherUid: input.teacherUid, grants };
}

export async function handleSaveAccommodations(
  db: Firestore,
  caller: SupportCaller,
  input: SaveAccommodationsInput,
  now: number,
  refan: (changed: SupportAccommodationKey[]) => Promise<unknown>,
  isLive: ClassLive
): Promise<{ changed: SupportAccommodationKey[] }> {
  const auth = await authorizeSave(db, caller, input, now, isLive);
  const reached =
    input.classlinkClassId === null ? await liveOnly(auth.grants, isLive) : [];
  const ref = db
    .collection(SUPPORT_ACCOMMODATIONS_COLLECTION)
    .doc(
      supportAccommodationsId(input.studentSourcedId, input.classlinkClassId)
    );
  const wide = input.carryIn
    ? await loadSet(db, input.studentSourcedId, null, now)
    : null;
  const patch: AccommodationsPatch = wide
    ? {
        set: Object.fromEntries(
          Object.entries(input.patch.set).filter(
            ([k]) => !wide.changes[k as SupportAccommodationKey]
          )
        ),
        clear: [],
      }
    : input.patch;
  const changed = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const stored = readAccommodationsDoc(snap.data());
    const prev =
      stored && stored.schoolYear === schoolYearOf(now) ? stored : null;
    if (input.carryIn && prev?.carriedIn) return [];
    const { next, changed: keys } = applyPatch(
      prev,
      {
        studentSourcedId: input.studentSourcedId,
        classlinkClassId: input.classlinkClassId,
      },
      patch,
      caller.email,
      now,
      input.carryIn
    );
    if (keys.length === 0 && !(input.carryIn && !prev?.carriedIn)) return [];
    tx.set(ref, next);
    return keys;
  });
  if (changed.length === 0) return { changed };

  const classes =
    input.classlinkClassId === null
      ? [
          ...new Map(
            reached.map((g) => [pairKey(g.teacherUid, g.classlinkClassId), g])
          ).values(),
        ].map((g) => ({
          teacherUid: g.teacherUid,
          classlinkClassId: g.classlinkClassId,
        }))
      : [
          {
            teacherUid: auth.teacherUid,
            classlinkClassId: input.classlinkClassId,
          },
        ];
  const batch = db.batch();
  for (const c of classes) {
    addLogEntry(db, batch, {
      action: 'accommodations-changed',
      actorEmail: caller.email,
      at: now,
      staffEmail: auth.role === 'staff' ? caller.email : null,
      teacherUid: c.teacherUid,
      classlinkClassId: c.classlinkClassId,
      studentSourcedId: input.studentSourcedId,
      detail: {
        keys: changed.join(','),
        scope: input.classlinkClassId === null ? 'student' : 'class',
        carriedIn: input.carryIn,
      },
    });
  }
  await batch.commit();
  if (!input.carryIn) await refan(changed);
  return { changed };
}

async function supportCaller(
  db: Firestore,
  request: CallableRequest
): Promise<SupportCaller> {
  const token = request.auth?.token;
  if (!request.auth || !token?.email) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }
  if (token.studentRole === true || token.email_verified !== true) {
    throw new HttpsError('permission-denied', 'Staff account required.');
  }
  const email = token.email.trim().toLowerCase();
  await assertSupportStaffFeature(db, email, request.auth.uid);
  return { uid: request.auth.uid, email };
}

export const getSupportAccommodationsV1 = onCall(
  {
    memory: '256MiB',
    cors: ALLOWED_ORIGINS,
    secrets: CLASS_LIVE_SECRETS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const db = admin.firestore();
    const caller = await supportCaller(db, request);
    const raw = (request.data ?? {}) as Record<string, unknown>;
    const now = Date.now();
    if (raw.studentSourcedId === undefined) {
      return handleGetTeacherAccommodations(
        db,
        caller,
        now,
        classLive(db, { throwOnOutage: true })
      );
    }
    const sid = idString(raw.studentSourcedId);
    if (!sid) throw new HttpsError('invalid-argument', 'Invalid student.');
    return handleGetStaffAccommodations(db, caller, sid, now, classLive(db));
  }
);

function quizChoiceSource(
  db: Firestore
): NonNullable<RefanDeps['quizChoices']> {
  const cache = new Map<string, Promise<QuizChoiceSource | null>>();
  const read = async (teacherUid: string, sessionId: string) => {
    const ref = db.collection(SESSION_COLLECTION_BY_KIND.quiz).doc(sessionId);
    const session = (await ref.get()).data();
    if (session?.teacherUid !== teacherUid) return null;
    const { frozenQuizQuestions } = await import('./caseloadCallables');
    const { withQuizSessionContent } = await import('../quizSessionContent');
    const [keyed, full] = await Promise.all([
      frozenQuizQuestions(db, teacherUid, sessionId, session),
      withQuizSessionContent(ref, session),
    ]);
    const served: unknown = full.publicQuestions;
    return { keyed, served: Array.isArray(served) ? served : [] };
  };
  return (teacherUid, sessionId) => {
    const hit =
      cache.get(sessionId) ??
      read(teacherUid, sessionId).catch((err: unknown) => {
        logger.warn('[supportAccommodations] answer choices not applied', {
          sessionId,
          error: err instanceof Error ? err.message : String(err),
        });
        return null;
      });
    cache.set(sessionId, hit);
    return hit;
  };
}

export const saveSupportAccommodationsV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
    secrets: [
      STUDENT_PSEUDONYM_HMAC_SECRET,
      GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET,
      GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
      ...CLASS_LIVE_SECRETS,
    ],
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    const db = admin.firestore();
    const caller = await supportCaller(db, request);
    const input = parseSaveInput(request.data);
    const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
    if (!hmacSecret) {
      throw new HttpsError('internal', 'Server configuration missing.');
    }
    const now = Date.now();
    const isLive = classLive(db, { throwOnOutage: true });
    return handleSaveAccommodations(
      db,
      caller,
      input,
      now,
      (changed) =>
        refanSupportAccommodations(
          db,
          { hmacSecret, isLive, quizChoices: quizChoiceSource(db) },
          input.studentSourcedId,
          changed,
          now,
          input.classlinkClassId
        ).catch((err: unknown) => {
          logger.error('[supportAccommodations] re-fan failed', {
            error: err instanceof Error ? err.message : String(err),
          });
        }),
      isLive
    );
  }
);

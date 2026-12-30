import { HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { LANGUAGE_TAG_RE } from './languageTag';
import { ttsLanguageForTranslationLocale } from './quizReadAloudVoices';
import { storedClassId, withoutDistrictPrefixes } from './issuerClassId';
import type { StudentWindowsMarker } from './studentWindow';
import { ownTimesChanges, type OwnTimesChanges } from './quizOwnTimes';
import { quizPassChanges, type PassHold } from './quizStudentPasses';
import {
  MAX_STORED_TARGET_REFS,
  MAX_TARGET_REFS,
  parseRef,
  refKey,
  resolveTargets,
  targetRefsFromAssignment,
  uidForRef,
  type ResolvedTarget,
  type SkipReason,
  type StudentTargetRef,
  type TargetAuthorizationContext,
} from './studentTargetDirectory';

export {
  MAX_TAUGHT_CLASSES,
  MAX_TARGET_REFS,
  isTestClassAuthority,
  loadClassLinkMembership,
  loadOwnedRosterClasses,
  loadTargetDirectory,
  loadTestClassMembership,
  parseRef,
  refKey,
  resolveTargets,
  targetRefsFromAssignment,
  uidForRef,
  type StudentTargetRef,
  type TargetAuthorizationContext,
} from './studentTargetDirectory';

const LANGUAGE_TAG_MAX = 35;

export const STUDENT_ASSIGNMENT_KINDS = [
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
  'flashcards',
  'writing',
] as const;

export type AssignmentKind = (typeof STUDENT_ASSIGNMENT_KINDS)[number];

export const ASSIGNMENT_COLLECTION_BY_KIND: Record<AssignmentKind, string> = {
  quiz: 'quiz_assignments',
  'video-activity': 'video_activity_assignments',
  'guided-learning': 'guided_learning_assignments',
  'mini-app': 'miniapp_assignments',
  flashcards: 'flashcard_assignments',
  writing: 'writing_assignment_records',
};

const CLASS_GATED_KINDS: ReadonlySet<AssignmentKind> = new Set([
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
]);

export const SESSION_COLLECTION_BY_KIND: Record<AssignmentKind, string> = {
  quiz: 'quiz_sessions',
  'video-activity': 'video_activity_sessions',
  'guided-learning': 'guided_learning_sessions',
  'mini-app': 'mini_app_sessions',
  flashcards: 'flashcard_sessions',
  writing: 'writing_assignment_sessions',
};

export const STUDENT_ASSIGNMENTS_ROOT = 'student_assignments';
export const STUDENT_ASSIGNMENT_ITEMS = 'items';
export const MAX_STUDENT_TARGET_CLASSES = 100;
const POINTER_TX_CHUNK = 200;
const GET_ALL_CHUNK = 100;

export interface StudentOverride {
  timeMultiplier?: 1.5 | 2 | 'unlimited';
  questionIds?: string[];
  hiddenOptionIdsByQuestion?: Record<string, string[]>;
  rubricOverrideByQuestion?: Record<string, unknown>;
  tabWarningThreshold?: number | 'off';
  tabAwayLimit?: number | 'off';
  answerChoices?: 2 | 3;
  readAloud?: boolean;
  blockCopyPaste?: boolean;
  skipSchoolProfile?: boolean;
  spellingHelp?: boolean;
  speechToText?: boolean;
  openAt?: number;
  closeAt?: number;
  language?: string;
  supports?: QuizSupport[];
  modifiedQuestions?: boolean;
  modificationLevel?: 1 | 2;
  onPaper?: boolean;
}

export type QuizSupport =
  | { kind: 'text'; title: string; text: string }
  | { kind: 'link'; title: string; url: string }
  | { kind: 'drive'; title: string; fileId: string };

const MAX_SUPPORTS = 5;
const MAX_SUPPORT_TITLE = 80;
const MAX_SUPPORT_TEXT = 1000;
const MAX_SUPPORT_URL = 2000;
const DRIVE_FILE_ID_RE = /^[A-Za-z0-9_-]{10,200}$/;

const supportTitle = (raw: unknown): string | null =>
  typeof raw === 'string' && raw.trim()
    ? raw.trim().slice(0, MAX_SUPPORT_TITLE)
    : null;

const httpsUrl = (raw: unknown): string | null => {
  if (typeof raw !== 'string' || raw.length > MAX_SUPPORT_URL) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
};

export function sanitizeSupports(raw: unknown): QuizSupport[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: QuizSupport[] = [];
  for (const item of raw) {
    if (out.length >= MAX_SUPPORTS) break;
    if (typeof item !== 'object' || item === null) continue;
    const src = item as Record<string, unknown>;
    const title = supportTitle(src.title);
    if (!title) continue;
    if (src.kind === 'text' && typeof src.text === 'string' && src.text.trim())
      out.push({
        kind: 'text',
        title,
        text: src.text.trim().slice(0, MAX_SUPPORT_TEXT),
      });
    else if (src.kind === 'link') {
      const url = httpsUrl(src.url);
      if (url) out.push({ kind: 'link', title, url });
    } else if (
      src.kind === 'drive' &&
      typeof src.fileId === 'string' &&
      DRIVE_FILE_ID_RE.test(src.fileId)
    )
      out.push({ kind: 'drive', title, fileId: src.fileId });
  }
  return out.length > 0 ? out : undefined;
}

export interface AssignmentWindow {
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
}

export interface SetAssignmentTargetsResult {
  written: number;
  updated?: number;
  removed: number;
  skipped: { ref: StudentTargetRef; reason: SkipReason }[];
  skippedExclusions?: { ref: StudentTargetRef; reason: SkipReason }[];
}

export interface SetAssignmentTargetsInput {
  assignmentId: string;
  kind: AssignmentKind;
  sessionId: string;
  add: StudentTargetRef[];
  remove: StudentTargetRef[];
  overridesBySourcedId: Record<string, StudentOverride | null>;
  window: AssignmentWindow;
  targetMode?: 'class' | 'students';
  excludedTargets?: StudentTargetRef[];
  studentTargetClassIds?: string[];
}

export function excludedRefsFromAssignment(
  data: Record<string, unknown> | undefined
): StudentTargetRef[] {
  const raw = Array.isArray(data?.excludedTargets) ? data.excludedTargets : [];
  const refs: StudentTargetRef[] = [];
  for (const item of raw.slice(0, MAX_STORED_TARGET_REFS)) {
    const ref = parseRef(item);
    if (ref) refs.push(ref);
  }
  return refs;
}

export function pointerRefsFromAssignment(
  data: Record<string, unknown> | undefined
): StudentTargetRef[] {
  const byKey = new Map<string, StudentTargetRef>();
  for (const ref of targetRefsFromAssignment(data)) byKey.set(refKey(ref), ref);
  for (const ref of excludedRefsFromAssignment(data))
    byKey.set(refKey(ref), ref);
  return [...byKey.values()];
}

const MAX_OVERRIDE_QUESTIONS = 500;
const MAX_OVERRIDE_MAP_KEYS = 500;

function sanitizeStringList(raw: unknown, cap: number): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .slice(0, cap);
  return out.length > 0 ? out : undefined;
}

export function sanitizeOverride(raw: unknown): StudentOverride | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const src = raw as Record<string, unknown>;
  const out: StudentOverride = {};

  const tm = src.timeMultiplier;
  if (tm === 1.5 || tm === 2 || tm === 'unlimited') out.timeMultiplier = tm;

  if (
    typeof src.language === 'string' &&
    src.language.trim().length <= LANGUAGE_TAG_MAX &&
    LANGUAGE_TAG_RE.test(src.language.trim())
  ) {
    out.language = src.language.trim();
  }

  const questionIds = sanitizeStringList(
    src.questionIds,
    MAX_OVERRIDE_QUESTIONS
  );
  if (questionIds) out.questionIds = questionIds;

  if (
    typeof src.hiddenOptionIdsByQuestion === 'object' &&
    src.hiddenOptionIdsByQuestion !== null
  ) {
    const hidden: Record<string, string[]> = {};
    for (const [qId, value] of Object.entries(
      src.hiddenOptionIdsByQuestion as Record<string, unknown>
    ).slice(0, MAX_OVERRIDE_MAP_KEYS)) {
      const ids = sanitizeStringList(value, MAX_OVERRIDE_QUESTIONS);
      if (ids) hidden[qId] = ids;
    }
    if (Object.keys(hidden).length > 0) out.hiddenOptionIdsByQuestion = hidden;
  }

  if (
    typeof src.rubricOverrideByQuestion === 'object' &&
    src.rubricOverrideByQuestion !== null
  ) {
    const rubrics: Record<string, unknown> = {};
    for (const [qId, value] of Object.entries(
      src.rubricOverrideByQuestion as Record<string, unknown>
    ).slice(0, MAX_OVERRIDE_MAP_KEYS)) {
      if (typeof value === 'object' && value !== null) rubrics[qId] = value;
    }
    if (Object.keys(rubrics).length > 0) out.rubricOverrideByQuestion = rubrics;
  }

  const threshold = src.tabWarningThreshold;
  if (threshold === 'off') out.tabWarningThreshold = 'off';
  else if (
    typeof threshold === 'number' &&
    Number.isFinite(threshold) &&
    threshold >= 0
  )
    out.tabWarningThreshold = Math.floor(threshold);

  const awayLimit = src.tabAwayLimit;
  if (awayLimit === 'off') out.tabAwayLimit = 'off';
  else if (typeof awayLimit === 'number' && Number.isFinite(awayLimit))
    out.tabAwayLimit = Math.min(300, Math.max(5, Math.round(awayLimit)));

  if (src.answerChoices === 2 || src.answerChoices === 3)
    out.answerChoices = src.answerChoices;

  if (src.readAloud === true) out.readAloud = true;
  if (src.modifiedQuestions === true) out.modifiedQuestions = true;
  if (src.modifiedQuestions === true && src.modificationLevel === 2)
    out.modificationLevel = 2;
  if (src.onPaper === true) out.onPaper = true;
  const supports = sanitizeSupports(src.supports);
  if (supports) out.supports = supports;
  if (typeof src.blockCopyPaste === 'boolean')
    out.blockCopyPaste = src.blockCopyPaste;
  if (src.skipSchoolProfile === true) out.skipSchoolProfile = true;
  if (src.spellingHelp === true) out.spellingHelp = true;
  if (src.speechToText === true) out.speechToText = true;

  if (typeof src.openAt === 'number' && Number.isFinite(src.openAt))
    out.openAt = src.openAt;
  if (typeof src.closeAt === 'number' && Number.isFinite(src.closeAt))
    out.closeAt = src.closeAt;

  return Object.keys(out).length > 0 ? out : null;
}

function sanitizeWindowValue(
  window: Record<string, unknown>,
  key: 'openAt' | 'closeAt' | 'dueAt'
): number | null | undefined {
  if (!(key in window)) return undefined;
  const raw = window[key];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

function normalizeOverrideKey(key: string): string | null {
  if (key.startsWith('test:')) return `test:${key.slice(5).toLowerCase()}`;
  return key.startsWith('classlink:') ? key : null;
}

function refFromOverrideKey(key: string): StudentTargetRef {
  return key.startsWith('test:')
    ? { kind: 'test', email: key.slice(5) }
    : { kind: 'classlink', sourcedId: key.slice('classlink:'.length) };
}

function parseRefList(
  raw: unknown,
  skipped: SetAssignmentTargetsResult['skipped']
): StudentTargetRef[] {
  if (!Array.isArray(raw)) return [];
  const out: StudentTargetRef[] = [];
  for (const item of raw) {
    const ref = parseRef(item);
    if (!ref) {
      skipped.push({
        ref: { kind: 'classlink', sourcedId: '' },
        reason: 'malformed-ref',
      });
      continue;
    }
    if (out.length >= MAX_TARGET_REFS) {
      skipped.push({ ref, reason: 'over-limit' });
      continue;
    }
    out.push(ref);
  }
  return out;
}

export function parseSetAssignmentTargetsInput(raw: unknown): {
  input: SetAssignmentTargetsInput;
  skipped: SetAssignmentTargetsResult['skipped'];
} {
  const data = (raw ?? {}) as Record<string, unknown>;
  const assignmentId =
    typeof data.assignmentId === 'string' ? data.assignmentId : '';
  const sessionId = typeof data.sessionId === 'string' ? data.sessionId : '';
  const kind = data.kind;
  if (!assignmentId || assignmentId.length > 200) {
    throw new HttpsError('invalid-argument', 'Invalid assignmentId.');
  }
  if (!sessionId || sessionId.length > 200) {
    throw new HttpsError('invalid-argument', 'Invalid sessionId.');
  }
  if (
    typeof kind !== 'string' ||
    !(STUDENT_ASSIGNMENT_KINDS as readonly string[]).includes(kind)
  ) {
    throw new HttpsError('invalid-argument', 'Invalid kind.');
  }

  const skipped: SetAssignmentTargetsResult['skipped'] = [];
  const add = parseRefList(data.add, skipped);
  const remove = parseRefList(data.remove, skipped);

  const overridesBySourcedId: Record<string, StudentOverride | null> = {};
  if (
    typeof data.overridesBySourcedId === 'object' &&
    data.overridesBySourcedId !== null
  ) {
    for (const [key, value] of Object.entries(
      data.overridesBySourcedId as Record<string, unknown>
    ).slice(0, MAX_TARGET_REFS)) {
      const normalized = normalizeOverrideKey(key);
      if (!normalized) continue;
      if (value === null) {
        overridesBySourcedId[normalized] = null;
        continue;
      }
      const sanitized = sanitizeOverride(value);
      if (sanitized) overridesBySourcedId[normalized] = sanitized;
      else
        skipped.push({
          ref: refFromOverrideKey(normalized),
          reason: 'malformed-override',
        });
    }
  }

  const rawWindow = (
    typeof data.window === 'object' && data.window !== null ? data.window : {}
  ) as Record<string, unknown>;

  const targetMode =
    data.targetMode === 'class' || data.targetMode === 'students'
      ? data.targetMode
      : undefined;

  const excludedTargets = Array.isArray(data.excludedTargets)
    ? parseRefList(data.excludedTargets, skipped)
    : undefined;

  const studentTargetClassIds = parseClassIdList(data.studentTargetClassIds);
  if (studentTargetClassIds && studentTargetClassIds.length > 0) {
    if (targetMode !== 'class') {
      throw new HttpsError(
        'invalid-argument',
        "studentTargetClassIds needs targetMode 'class'."
      );
    }
  }

  return {
    input: {
      assignmentId,
      kind: kind as AssignmentKind,
      sessionId,
      add,
      remove,
      overridesBySourcedId,
      window: {
        openAt: sanitizeWindowValue(rawWindow, 'openAt'),
        closeAt: sanitizeWindowValue(rawWindow, 'closeAt'),
        dueAt: sanitizeWindowValue(rawWindow, 'dueAt'),
      },
      targetMode,
      ...(excludedTargets ? { excludedTargets } : {}),
      ...(studentTargetClassIds ? { studentTargetClassIds } : {}),
    },
    skipped,
  };
}

function parseClassIdList(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    throw new HttpsError('invalid-argument', 'Invalid studentTargetClassIds.');
  }
  const ids = raw.filter(
    (id): id is string =>
      typeof id === 'string' && id.length > 0 && id.length <= 200
  );
  return [...new Set(ids)].slice(0, MAX_STUDENT_TARGET_CLASSES);
}

function sessionClassIdsOf(
  snap: admin.firestore.DocumentSnapshot
): Set<string> {
  const out = new Set<string>();
  const classIds: unknown = snap.get('classIds');
  if (Array.isArray(classIds)) {
    for (const id of classIds) if (typeof id === 'string') out.add(id);
  }
  const legacy: unknown = snap.get('classId');
  if (typeof legacy === 'string' && legacy.length > 0) out.add(legacy);
  return out;
}

function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  const setA = new Set(a);
  return setA.size === new Set(b).size && b.every((id) => setA.has(id));
}

function withoutSupports(override: StudentOverride): StudentOverride {
  if (!override.supports) return override;
  const rest = { ...override };
  delete rest.supports;
  return rest;
}

function mergeWrite<T>(
  supplied: T | null | undefined
): T | admin.firestore.FieldValue | undefined {
  if (supplied === undefined) return undefined;
  return supplied === null ? admin.firestore.FieldValue.delete() : supplied;
}

function numberOrNull(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

export function effectivePointerWindowField(
  field: 'openAt' | 'closeAt',
  payload: number | null | undefined,
  assignmentLevel: number | null,
  effectiveOverride: StudentOverride | null | undefined,
  storedOverride: StudentOverride | null | undefined
): number | null | undefined {
  const shift = effectiveOverride?.[field];
  if (typeof shift === 'number' && Number.isFinite(shift)) return shift;
  if (payload !== undefined) return payload;
  const prior = storedOverride?.[field];
  return typeof prior === 'number' ? assignmentLevel : undefined;
}

export function computeSessionCloseAt(
  assignmentCloseAt: number | null,
  perStudentCloseAt: Iterable<number | undefined>
): number | null {
  if (assignmentCloseAt === null) return null;
  let max = assignmentCloseAt;
  for (const value of perStudentCloseAt) {
    if (typeof value === 'number' && Number.isFinite(value) && value > max) {
      max = value;
    }
  }
  return max;
}

export function studentWindowsMarker(
  assignmentCloseAt: number | null,
  sessionCloseAt: number | null
): StudentWindowsMarker {
  const classClose =
    assignmentCloseAt === null || sessionCloseAt === null
      ? sessionCloseAt
      : Math.min(assignmentCloseAt, sessionCloseAt);
  return { classCloseAt: classClose, closeAt: sessionCloseAt };
}

function sameStudentWindowsMarker(
  stored: unknown,
  next: StudentWindowsMarker
): boolean {
  if (typeof stored !== 'object' || stored === null) return false;
  const s = stored as Record<string, unknown>;
  return (
    (s.classCloseAt ?? null) === next.classCloseAt &&
    (s.closeAt ?? null) === next.closeAt
  );
}

interface PointerOp {
  uid: string;
  ref: admin.firestore.DocumentReference;
  payload?: Record<string, unknown>;
  requireExisting?: boolean;
}

async function commitPointerOps(
  db: admin.firestore.Firestore,
  ops: PointerOp[],
  callerUid: string,
  kind: AssignmentKind
): Promise<Set<string>> {
  const conflicts = new Set<string>();
  for (let i = 0; i < ops.length; i += POINTER_TX_CHUNK) {
    const chunk = ops.slice(i, i + POINTER_TX_CHUNK);
    const found = await db.runTransaction(async (tx) => {
      const snaps = await Promise.all(chunk.map((op) => tx.get(op.ref)));
      const lost = new Set<string>();
      chunk.forEach((op, index) => {
        const snap = snaps[index];
        if (snap.exists) {
          const foreign =
            snap.get('teacherUid') !== callerUid ||
            (typeof snap.get('kind') === 'string' && snap.get('kind') !== kind);
          if (foreign) {
            lost.add(op.uid);
            return;
          }
        }
        if (!op.payload) {
          if (snap.exists) tx.delete(op.ref);
        } else if (snap.exists || !op.requireExisting) {
          tx.set(op.ref, op.payload, { mergeFields: Object.keys(op.payload) });
        }
      });
      return lost;
    });
    for (const uid of found) conflicts.add(uid);
  }
  return conflicts;
}

async function readPointers(
  db: admin.firestore.Firestore,
  refs: admin.firestore.DocumentReference[],
  into: Map<string, Record<string, unknown>>
): Promise<void> {
  for (let i = 0; i < refs.length; i += GET_ALL_CHUNK) {
    const snaps = await db.getAll(...refs.slice(i, i + GET_ALL_CHUNK));
    for (const snap of snaps) {
      const data = snap.data();
      if (data) into.set(snap.ref.parent.parent?.id ?? '', data);
    }
  }
}

export function pointerKeyForSession(
  kind: AssignmentKind,
  sessionSnap: admin.firestore.DocumentSnapshot
): string {
  const own: unknown =
    kind === 'mini-app' ? sessionSnap.get('assignmentId') : null;
  return typeof own === 'string' && own ? own : sessionSnap.id;
}

const CLAIM_SCAN_PAGE = 500;

export const POINTER_KEY_CLAIMS_COLLECTION = 'assignment_key_claims';

export async function assertPointerKeyUnclaimed(
  db: admin.firestore.Firestore,
  callerUid: string,
  key: string,
  callerSession: admin.firestore.DocumentSnapshot
): Promise<(() => Promise<unknown>) | null> {
  const created = (snap: admin.firestore.DocumentSnapshot): number =>
    snap.createTime?.toMillis() ?? Number.POSITIVE_INFINITY;
  const anchor = created(callerSession);
  const foreignEarlier = (snap: admin.firestore.DocumentSnapshot): boolean =>
    snap.exists &&
    snap.get('teacherUid') !== callerUid &&
    created(snap) < anchor;
  const refuse = (): never => {
    throw new HttpsError(
      'permission-denied',
      'Assignment id belongs to another teacher.'
    );
  };
  const claimRef = db.collection(POINTER_KEY_CLAIMS_COLLECTION).doc(key);
  const claim = await claimRef.get();
  if (claim.exists) {
    if (claim.get('teacherUid') !== callerUid) refuse();
    return null;
  }
  const sessionSnaps = await db.getAll(
    ...STUDENT_ASSIGNMENT_KINDS.map((k) =>
      db.collection(SESSION_COLLECTION_BY_KIND[k]).doc(key)
    )
  );
  if (sessionSnaps.some(foreignEarlier)) refuse();
  let page = db
    .collection(SESSION_COLLECTION_BY_KIND['mini-app'])
    .where('assignmentId', '==', key)
    .select('teacherUid')
    .limit(CLAIM_SCAN_PAGE);
  for (;;) {
    const { docs } = await page.get();
    if (docs.some(foreignEarlier)) refuse();
    if (docs.length < CLAIM_SCAN_PAGE) break;
    page = page.startAfter(docs[docs.length - 1]);
  }
  return () => claimRef.set({ teacherUid: callerUid, claimedAt: Date.now() });
}

const RESPONSE_IN_LIMIT = 30;

async function writeQuizStudentPasses(
  db: admin.firestore.Firestore,
  sessionRef: admin.firestore.DocumentReference,
  assignmentRef: admin.firestore.DocumentReference,
  prior: ReadonlyMap<string, StudentOverride | null>,
  next: ReadonlyMap<string, StudentOverride | null>,
  classIdByUid: ReadonlyMap<string, string>,
  runCloseAt: number | null
): Promise<void> {
  if (next.size === 0) return;
  await db.runTransaction(async (tx) => {
    const session = await tx.get(sessionRef);
    const pa: unknown = session.get('periodAccess');
    if (typeof pa !== 'object' || pa === null || Object.keys(pa).length === 0)
      return;
    if (session.get('status') === 'ended') return;
    const record = (field: string): Record<string, unknown> => {
      const raw: unknown = session.get(field);
      return typeof raw === 'object' && raw !== null
        ? (raw as Record<string, unknown>)
        : {};
    };
    const now = Date.now();
    const { passes, hold, marks }: OwnTimesChanges =
      session.get('studentTimes') === true
        ? {
            ...quizPassChanges({
              prior,
              next,
              access: record('studentAccess'),
              accessFrom: record('studentAccessFrom'),
              hold:
                (session.get('passHold') as PassHold | null | undefined) ??
                null,
              now,
            }),
            marks: new Map(),
          }
        : ownTimesChanges({
            session: session.data() ?? {},
            next,
            classIdByUid,
            runCloseAt,
            now,
          });
    if (passes.size === 0 && marks.size === 0) return;
    const reopened: unknown = session.get('reopenedFor');
    const endedReopens = [...passes]
      .filter(
        ([uid, pass]) =>
          pass === null && Array.isArray(reopened) && reopened.includes(uid)
      )
      .map(([uid]) => uid);
    const reopenUnlocks: admin.firestore.DocumentReference[] = [];
    for (let i = 0; i < endedReopens.length; i += RESPONSE_IN_LIMIT) {
      const found = await tx.get(
        sessionRef
          .collection('responses')
          .where(
            'studentUid',
            'in',
            endedReopens.slice(i, i + RESPONSE_IN_LIMIT)
          )
      );
      for (const d of found.docs)
        if (d.get('unlocked') === true && d.get('unlockKind') === 'reopen')
          reopenUnlocks.push(d.ref);
    }
    const del = admin.firestore.FieldValue.delete();
    const FieldPath = admin.firestore.FieldPath;
    const studentAccess: Record<string, unknown> = {};
    const studentAccessFrom: Record<string, unknown> = {};
    const studentOwnTimes: Record<string, unknown> = {};
    const fields: admin.firestore.FieldPath[] = [];
    for (const [uid, mark] of marks) {
      studentOwnTimes[uid] = mark ?? del;
      fields.push(new FieldPath('studentOwnTimes', uid));
    }
    for (const [uid, pass] of passes) {
      studentAccess[uid] = pass ? pass.until : del;
      studentAccessFrom[uid] = pass ? pass.from : del;
      fields.push(
        new FieldPath('studentAccess', uid),
        new FieldPath('studentAccessFrom', uid)
      );
    }
    const reopenChange =
      endedReopens.length > 0
        ? {
            reopenedFor: admin.firestore.FieldValue.arrayRemove(
              ...endedReopens
            ),
          }
        : {};
    const holdChange = hold ? { passHold: hold } : {};
    const assignmentFields: admin.firestore.FieldPath[] = [];
    if (hold) {
      fields.push(new FieldPath('passHold'));
      assignmentFields.push(new FieldPath('passHold'));
    }
    if (endedReopens.length > 0) {
      fields.push(new FieldPath('reopenedFor'));
      assignmentFields.push(new FieldPath('reopenedFor'));
    }
    tx.set(
      sessionRef,
      {
        ...(passes.size > 0 ? { studentAccess, studentAccessFrom } : {}),
        ...(marks.size > 0 ? { studentOwnTimes } : {}),
        ...holdChange,
        ...reopenChange,
      },
      { mergeFields: fields }
    );
    if (assignmentFields.length > 0)
      tx.set(
        assignmentRef,
        { ...holdChange, ...reopenChange },
        { mergeFields: assignmentFields }
      );
    for (const ref of reopenUnlocks)
      tx.update(ref, { unlocked: false, unlockKind: del });
  });
}

export async function handleSetAssignmentTargets(
  db: admin.firestore.Firestore,
  callerUid: string,
  hmacSecret: string,
  input: SetAssignmentTargetsInput,
  loadContext: () => Promise<TargetAuthorizationContext>,
  preSkipped: SetAssignmentTargetsResult['skipped'] = [],
  onReadAloudGained?: (
    sessionId: string,
    translationLocales: string[]
  ) => Promise<void>
): Promise<SetAssignmentTargetsResult> {
  const assignmentRef = db
    .collection('users')
    .doc(callerUid)
    .collection(ASSIGNMENT_COLLECTION_BY_KIND[input.kind])
    .doc(input.assignmentId);
  const sessionRef = db
    .collection(SESSION_COLLECTION_BY_KIND[input.kind])
    .doc(input.sessionId);

  const [assignmentSnap, sessionSnap] = await Promise.all([
    assignmentRef.get(),
    sessionRef.get(),
  ]);
  if (!assignmentSnap.exists) {
    throw new HttpsError('not-found', 'Assignment not found.');
  }
  if (!sessionSnap.exists) {
    throw new HttpsError('not-found', 'Session not found.');
  }
  const sessionTeacherUid: unknown = sessionSnap.get('teacherUid');
  if (sessionTeacherUid !== callerUid) {
    throw new HttpsError('permission-denied', 'Not the owner of this session.');
  }
  if (input.assignmentId !== pointerKeyForSession(input.kind, sessionSnap)) {
    throw new HttpsError(
      'permission-denied',
      'Assignment does not belong to this session.'
    );
  }
  const recordKeyClaim = await assertPointerKeyUnclaimed(
    db,
    callerUid,
    input.assignmentId,
    sessionSnap
  );

  const storedNarrowed = (() => {
    const raw: unknown = sessionSnap.get('studentTargetClassIds');
    return Array.isArray(raw)
      ? raw.filter((id): id is string => typeof id === 'string')
      : [];
  })();
  const sessionClassIds = sessionClassIdsOf(sessionSnap);
  const inSessionForm = (id: string) => storedClassId(sessionClassIds, id);
  const narrowedClassIds = input.studentTargetClassIds && [
    ...new Set(input.studentTargetClassIds.map(inSessionForm)),
  ];
  if (narrowedClassIds?.some((id) => !sessionClassIds.has(id))) {
    throw new HttpsError(
      'failed-precondition',
      'studentTargetClassIds names a class this session does not target.'
    );
  }
  const narrowedDuringWrite =
    narrowedClassIds === undefined
      ? storedNarrowed
      : [...new Set([...storedNarrowed, ...narrowedClassIds])];

  const ctx = await loadContext();
  const excludedKeys = new Set((input.excludedTargets ?? []).map(refKey));
  const resolveInSession = (...args: Parameters<typeof resolveTargets>) => {
    const { resolved, skipped } = resolveTargets(...args);
    return {
      resolved: resolved.map((t) => ({
        ...t,
        classId: inSessionForm(t.classId),
      })),
      skipped,
    };
  };
  const excludedResolved = resolveInSession(
    input.excludedTargets ?? [],
    ctx,
    hmacSecret
  );
  const gateClassIds =
    CLASS_GATED_KINDS.has(input.kind) &&
    ![...sessionClassIds].some((id) => id.startsWith('schoology:'))
      ? withoutDistrictPrefixes(sessionClassIds)
      : undefined;
  const addResolved = resolveInSession(
    input.add.filter((ref) => !excludedKeys.has(refKey(ref))),
    ctx,
    hmacSecret,
    gateClassIds
  );

  const itemsPath = (uid: string) =>
    db
      .collection(STUDENT_ASSIGNMENTS_ROOT)
      .doc(uid)
      .collection(STUDENT_ASSIGNMENT_ITEMS)
      .doc(input.assignmentId);

  const pointerByUid = new Map<string, Record<string, unknown>>();
  const pointerReads = [
    ...new Set([
      ...addResolved.resolved.map((t) => t.uid),
      ...excludedResolved.resolved.map((t) => t.uid),
      ...input.remove.map((ref) => uidForRef(ref, hmacSecret)),
    ]),
  ].map(itemsPath);
  await readPointers(db, pointerReads, pointerByUid);
  const isForeign = (uid: string): boolean => {
    const pointer = pointerByUid.get(uid);
    if (!pointer) return false;
    return (
      pointer.teacherUid !== callerUid ||
      (typeof pointer.kind === 'string' && pointer.kind !== input.kind)
    );
  };
  const withoutForeign = (r: {
    resolved: ResolvedTarget[];
    skipped: SetAssignmentTargetsResult['skipped'];
  }) => ({
    resolved: r.resolved.filter((t) => !isForeign(t.uid)),
    skipped: [
      ...r.skipped,
      ...r.resolved
        .filter((t) => isForeign(t.uid))
        .map((t) => ({
          ref: t.ref,
          reason: 'not-in-teacher-classes' as const,
        })),
    ],
  });
  const addResult = withoutForeign(addResolved);
  const excludedResult = withoutForeign(excludedResolved);

  const removeKeys = new Set([...input.remove.map(refKey), ...excludedKeys]);
  const carriedByKey = new Map<string, StudentTargetRef>();
  for (const ref of targetRefsFromAssignment(assignmentSnap.data())) {
    const key = refKey(ref);
    if (!removeKeys.has(key)) carriedByKey.set(key, ref);
  }

  const admitted: ResolvedTarget[] = [];
  const overLimit: SetAssignmentTargetsResult['skipped'] = [];
  for (const target of addResult.resolved) {
    if (carriedByKey.has(target.key) || carriedByKey.size < MAX_TARGET_REFS) {
      carriedByKey.set(target.key, target.ref);
      admitted.push(target);
    } else {
      overLimit.push({ ref: target.ref, reason: 'over-limit' });
    }
  }

  const addedUids = new Set(admitted.map((t) => t.uid));
  const excludedUids = new Set(excludedResult.resolved.map((t) => t.uid));
  const removeUids = [
    ...new Set(input.remove.map((ref) => uidForRef(ref, hmacSecret))),
  ].filter((uid) => !addedUids.has(uid) && !excludedUids.has(uid));
  const deletableRemoveUids = removeUids.filter((uid) => !isForeign(uid));

  const admittedKeys = new Set(admitted.map((t) => t.key));
  const windowSupplied =
    input.window.openAt !== undefined ||
    input.window.closeAt !== undefined ||
    input.window.dueAt !== undefined;
  const refreshCandidates = [...carriedByKey.entries()]
    .filter(
      ([key]) =>
        !admittedKeys.has(key) &&
        (windowSupplied || key in input.overridesBySourcedId)
    )
    .map(([key, ref]) => ({ key, ref, uid: uidForRef(ref, hmacSecret) }))
    .filter((t) => !removeUids.includes(t.uid));
  await readPointers(
    db,
    refreshCandidates
      .filter((t) => !pointerByUid.has(t.uid))
      .map((t) => itemsPath(t.uid)),
    pointerByUid
  );
  const refreshTargets = refreshCandidates.filter(
    (t) => pointerByUid.has(t.uid) && !isForeign(t.uid)
  );
  const refreshKeys = new Set(refreshTargets.map((t) => t.key));
  const storedMirrorRaw: unknown = assignmentSnap.get('overridesByStudentUid');
  const storedMirrorUids = new Set(
    typeof storedMirrorRaw === 'object' && storedMirrorRaw !== null
      ? Object.keys(storedMirrorRaw)
      : []
  );
  const clearOnly: typeof refreshCandidates = [];
  const unbackedSkips: SetAssignmentTargetsResult['skipped'] = [];
  for (const t of refreshCandidates) {
    if (refreshKeys.has(t.key) || !(t.key in input.overridesBySourcedId))
      continue;
    if (
      input.overridesBySourcedId[t.key] === null &&
      storedMirrorUids.has(t.uid)
    )
      clearOnly.push(t);
    else unbackedSkips.push({ ref: t.ref, reason: 'not-in-teacher-classes' });
  }

  const explicitStudents = input.targetMode === 'students';
  const wantsIndividual =
    explicitStudents || (input.targetMode !== 'class' && carriedByKey.size > 0);

  const overrideChangesByUid = new Map<string, StudentOverride | null>();
  for (const target of [...admitted, ...refreshTargets, ...clearOnly]) {
    if (target.key in input.overridesBySourcedId) {
      overrideChangesByUid.set(
        target.uid,
        input.overridesBySourcedId[target.key]
      );
    }
  }

  const assignmentData = assignmentSnap.data() ?? {};

  const storedExcludedUids = new Set(
    excludedRefsFromAssignment(assignmentData).map((ref) =>
      uidForRef(ref, hmacSecret)
    )
  );
  const changedKeys = new Set([
    ...input.add.map(refKey),
    ...input.remove.map(refKey),
  ]);
  const finalExcludedUids = new Set(excludedUids);
  for (const ref of excludedRefsFromAssignment(assignmentData)) {
    if (changedKeys.has(refKey(ref))) continue;
    finalExcludedUids.add(uidForRef(ref, hmacSecret));
  }
  const inactiveUids = new Set([...finalExcludedUids, ...removeUids]);

  const assignmentWindow = {
    openAt: numberOrNull(assignmentData.openAt),
    closeAt: numberOrNull(assignmentData.closeAt),
  };

  const sessionCloseAtNow = numberOrNull(sessionSnap.get('closeAt'));
  const assignmentCloseAt =
    input.window.closeAt !== undefined
      ? input.window.closeAt
      : assignmentWindow.closeAt;
  const effectiveCloseAtByUid = new Map<string, number | undefined>();
  const effectiveOverrideByUid = new Map<string, StudentOverride | null>();
  const priorOverrideByUid = new Map<string, StudentOverride | null>();
  const storedMirrorByUid = new Map<string, StudentOverride | null>();
  const storedMirror: unknown = assignmentData.overridesByStudentUid;
  if (typeof storedMirror === 'object' && storedMirror !== null) {
    for (const [uid, value] of Object.entries(
      storedMirror as Record<string, StudentOverride | null | undefined>
    )) {
      const stored = value ?? null;
      storedMirrorByUid.set(uid, stored);
      if (storedExcludedUids.has(uid)) priorOverrideByUid.set(uid, null);
      else priorOverrideByUid.set(uid, stored);
      if (inactiveUids.has(uid)) continue;
      effectiveCloseAtByUid.set(
        uid,
        numberOrNull(stored?.closeAt) ?? undefined
      );
      effectiveOverrideByUid.set(uid, stored);
    }
  }
  for (const target of admitted) {
    if (!storedExcludedUids.has(target.uid)) continue;
    if (target.key in input.overridesBySourcedId) continue;
    const stored = storedMirrorByUid.get(target.uid);
    if (stored) overrideChangesByUid.set(target.uid, stored);
  }
  for (const target of excludedResult.resolved) {
    if (!(target.key in input.overridesBySourcedId)) continue;
    overrideChangesByUid.set(
      target.uid,
      input.overridesBySourcedId[target.key] ?? null
    );
  }
  for (const uid of removeUids) overrideChangesByUid.set(uid, null);
  for (const [uid, value] of overrideChangesByUid) {
    if (inactiveUids.has(uid)) continue;
    effectiveCloseAtByUid.set(uid, numberOrNull(value?.closeAt) ?? undefined);
    effectiveOverrideByUid.set(uid, value);
  }
  const readAloudForAll = sessionSnap.get('readAloudAll') === true;
  const readAloudLocales = new Set<string>();
  for (const override of effectiveOverrideByUid.values()) {
    const language = override?.language;
    if (typeof language !== 'string' || !language) continue;
    if (!ttsLanguageForTranslationLocale(language)) continue;
    if (readAloudForAll || override?.readAloud === true)
      readAloudLocales.add(language);
  }
  const voicedLocaleGained = [...overrideChangesByUid].some(([uid, value]) => {
    if (!readAloudForAll) return false;
    if (inactiveUids.has(uid)) return false;
    const language = value?.language;
    if (typeof language !== 'string' || !language) return false;
    if (!ttsLanguageForTranslationLocale(language)) return false;
    return priorOverrideByUid.get(uid)?.language !== language;
  });
  const desiredSessionCloseAt = computeSessionCloseAt(
    assignmentCloseAt,
    effectiveCloseAtByUid.values()
  );
  const writesSessionCloseAt =
    (input.window.closeAt !== undefined ||
      overrideChangesByUid.size > 0 ||
      excludedUids.size > 0) &&
    desiredSessionCloseAt !== sessionCloseAtNow;

  const sessionUpdate: Record<string, unknown> = {};
  if (wantsIndividual) sessionUpdate.individualTargeting = true;
  if (!sameIdSet(narrowedDuringWrite, storedNarrowed)) {
    sessionUpdate.studentTargetClassIds = narrowedDuringWrite;
  }
  if (writesSessionCloseAt) {
    sessionUpdate.closeAt =
      desiredSessionCloseAt === null
        ? admin.firestore.FieldValue.delete()
        : desiredSessionCloseAt;
  }
  const marker = studentWindowsMarker(
    assignmentCloseAt,
    writesSessionCloseAt ? desiredSessionCloseAt : sessionCloseAtNow
  );
  if (!sameStudentWindowsMarker(sessionSnap.get('studentWindows'), marker)) {
    sessionUpdate.studentWindows = marker;
  }
  if (Object.keys(sessionUpdate).length > 0) {
    await sessionRef.set(sessionUpdate, { merge: true });
  }

  const existingByUid = new Map<
    string,
    Record<string, unknown> & { override?: StudentOverride | null }
  >();
  const existingExcludedByUid = new Map<string, Record<string, unknown>>();
  const readRefs = [...admitted, ...refreshTargets, ...excludedResult.resolved]
    .filter((t) => !pointerByUid.has(t.uid))
    .map((t) => itemsPath(t.uid));
  const latestByUid = new Map(pointerByUid);
  await readPointers(db, readRefs, latestByUid);
  for (const [uid, data] of latestByUid) {
    existingByUid.set(uid, data);
    if (excludedUids.has(uid)) existingExcludedByUid.set(uid, data);
  }

  const mutableFields = (key: string, uid: string): Record<string, unknown> => {
    const overrideChanged = key in input.overridesBySourcedId;
    const storedOverride = existingByUid.get(uid)?.override ?? undefined;
    const effectiveOverride = overrideChanged
      ? input.overridesBySourcedId[key]
      : storedOverride;
    const fields: Record<string, unknown> = {};
    for (const field of ['openAt', 'closeAt'] as const) {
      const value = mergeWrite(
        effectivePointerWindowField(
          field,
          input.window[field],
          assignmentWindow[field],
          effectiveOverride,
          storedOverride
        )
      );
      if (value !== undefined) fields[field] = value;
    }
    const dueAt = mergeWrite(input.window.dueAt);
    if (dueAt !== undefined) fields.dueAt = dueAt;
    const override = mergeWrite(
      overrideChanged ? input.overridesBySourcedId[key] : undefined
    );
    if (override !== undefined) fields.override = override;
    return fields;
  };

  const now = Date.now();
  const ops: PointerOp[] = [];
  for (const target of admitted) {
    const storedCreatedAt = existingByUid.get(target.uid)?.createdAt;
    const payload: Record<string, unknown> = {
      kind: input.kind,
      sessionId: input.sessionId,
      teacherUid: callerUid,
      classId: target.classId,
      createdAt: typeof storedCreatedAt === 'number' ? storedCreatedAt : now,
      updatedAt: now,
      excluded: admin.firestore.FieldValue.delete(),
      ...mutableFields(target.key, target.uid),
    };
    ops.push({ uid: target.uid, ref: itemsPath(target.uid), payload });
  }
  for (const target of excludedResult.resolved) {
    const storedCreatedAt = existingExcludedByUid.get(target.uid)?.createdAt;
    const overrideWrite =
      target.key in input.overridesBySourcedId
        ? mergeWrite(input.overridesBySourcedId[target.key] ?? null)
        : undefined;
    const payload: Record<string, unknown> = {
      kind: input.kind,
      sessionId: input.sessionId,
      teacherUid: callerUid,
      classId: target.classId,
      excluded: true,
      ...(overrideWrite !== undefined ? { override: overrideWrite } : {}),
      createdAt: typeof storedCreatedAt === 'number' ? storedCreatedAt : now,
      updatedAt: now,
    };
    ops.push({ uid: target.uid, ref: itemsPath(target.uid), payload });
  }
  let updated = 0;
  for (const target of refreshTargets) {
    const existing = existingByUid.get(target.uid);
    if (!existing || existing.teacherUid !== callerUid) continue;
    const fields = mutableFields(target.key, target.uid);
    if (Object.keys(fields).length === 0) continue;
    const payload = { ...fields, updatedAt: now };
    updated += 1;
    ops.push({
      uid: target.uid,
      ref: itemsPath(target.uid),
      payload,
      requireExisting: true,
    });
  }
  for (const uid of deletableRemoveUids) {
    ops.push({ uid, ref: itemsPath(uid) });
  }
  const conflicts = await commitPointerOps(db, ops, callerUid, input.kind);
  const landed = admitted.filter((t) => !conflicts.has(t.uid));
  const landedExcluded = excludedResult.resolved.filter(
    (t) => !conflicts.has(t.uid)
  );
  const conflictSkips: SetAssignmentTargetsResult['skipped'] = [
    ...admitted,
    ...excludedResult.resolved,
  ]
    .filter((t) => conflicts.has(t.uid))
    .map((t) => ({ ref: t.ref, reason: 'not-in-teacher-classes' as const }));

  const overridesByStudentUid: Record<
    string,
    StudentOverride | admin.firestore.FieldValue
  > = {};
  for (const [uid, value] of overrideChangesByUid) {
    if (conflicts.has(uid)) continue;
    overridesByStudentUid[uid] =
      value === null
        ? admin.firestore.FieldValue.delete()
        : withoutSupports(value);
  }
  const servedLanguageByStudentUid: Record<string, string> = {};
  for (const [uid, value] of overrideChangesByUid) {
    const language = value?.language ?? storedMirrorByUid.get(uid)?.language;
    if (language) servedLanguageByStudentUid[uid] = language;
  }

  const excludedChangeKeys = new Set([
    ...input.add.map(refKey),
    ...input.remove.map(refKey),
  ]);
  const resolvedExcludedKeys = new Set(landedExcluded.map((t) => t.key));
  const resolveFinalExcluded = (
    freshData: Record<string, unknown> | undefined
  ): StudentTargetRef[] => {
    const byKey = new Map<string, StudentTargetRef>();
    for (const ref of excludedRefsFromAssignment(freshData)) {
      const key = refKey(ref);
      if (excludedChangeKeys.has(key) || resolvedExcludedKeys.has(key))
        continue;
      byKey.set(key, ref);
    }
    for (const target of landedExcluded) byKey.set(target.key, target.ref);
    return [...byKey.values()];
  };

  const finalRefs = await db.runTransaction(async (tx) => {
    const fresh = await tx.get(assignmentRef);
    const byKey = new Map<string, StudentTargetRef>();
    for (const ref of targetRefsFromAssignment(fresh.data())) {
      const key = refKey(ref);
      if (!removeKeys.has(key)) byKey.set(key, ref);
    }
    for (const target of landed) byKey.set(target.key, target.ref);
    const refs = [...byKey.values()];
    const data: Record<string, unknown> = {
      targetStudents: refs,
      targetMode: input.targetMode ?? (refs.length > 0 ? 'students' : 'class'),
      ...(input.excludedTargets
        ? { excludedTargets: resolveFinalExcluded(fresh.data()) }
        : {}),
      ...(narrowedClassIds !== undefined
        ? { studentTargetClassIds: narrowedClassIds }
        : {}),
      ...(Object.keys(overridesByStudentUid).length > 0
        ? { overridesByStudentUid }
        : {}),
      ...(Object.keys(servedLanguageByStudentUid).length > 0
        ? { servedLanguageByStudentUid }
        : {}),
    };
    const perUidKeys = ['overridesByStudentUid', 'servedLanguageByStudentUid'];
    const mergeFields: (string | admin.firestore.FieldPath)[] = Object.keys(
      data
    ).filter((k) => !perUidKeys.includes(k));
    for (const key of perUidKeys) {
      for (const uid of Object.keys((data[key] as object | undefined) ?? {})) {
        mergeFields.push(new admin.firestore.FieldPath(key, uid));
      }
    }
    tx.set(assignmentRef, data, { mergeFields });
    return refs;
  });

  if (input.kind === 'quiz') {
    const next = new Map<string, StudentOverride | null>();
    for (const [uid, value] of overrideChangesByUid)
      if (!conflicts.has(uid))
        next.set(uid, inactiveUids.has(uid) ? null : value);
    for (const uid of inactiveUids) if (!next.has(uid)) next.set(uid, null);
    const classIdByUid = new Map<string, string>();
    for (const [uid, pointer] of existingByUid)
      if (typeof pointer.classId === 'string')
        classIdByUid.set(uid, pointer.classId);
    for (const t of landed) classIdByUid.set(t.uid, t.classId);
    await writeQuizStudentPasses(
      db,
      sessionRef,
      assignmentRef,
      priorOverrideByUid,
      next,
      classIdByUid,
      assignmentCloseAt
    );
  }

  const clearsIndividual =
    input.targetMode === 'class' ||
    (!explicitStudents && finalRefs.length === 0);

  const teardown: Record<string, unknown> = {};
  if (clearsIndividual) teardown.individualTargeting = false;
  if (
    narrowedClassIds !== undefined &&
    !sameIdSet(narrowedClassIds, narrowedDuringWrite)
  ) {
    teardown.studentTargetClassIds =
      narrowedClassIds.length > 0
        ? narrowedClassIds
        : admin.firestore.FieldValue.delete();
  }
  if (Object.keys(teardown).length > 0) {
    await sessionRef.set(teardown, { merge: true });
  }

  const readAloudGained =
    input.kind === 'quiz' &&
    ([...overrideChangesByUid].some(
      ([uid, v]) =>
        v?.readAloud === true &&
        !inactiveUids.has(uid) &&
        priorOverrideByUid.get(uid)?.readAloud !== true
    ) ||
      voicedLocaleGained);
  if (readAloudGained && onReadAloudGained) {
    await onReadAloudGained(input.sessionId, [...readAloudLocales]);
  }
  if (recordKeyClaim) await recordKeyClaim();

  return {
    written: landed.length,
    updated,
    removed: deletableRemoveUids.filter((uid) => !conflicts.has(uid)).length,
    skipped: [
      ...preSkipped,
      ...addResult.skipped,
      ...excludedResult.skipped,
      ...conflictSkips,
      ...overLimit,
      ...unbackedSkips,
    ],
    ...(excludedResult.skipped.length > 0
      ? { skippedExclusions: excludedResult.skipped }
      : {}),
  };
}

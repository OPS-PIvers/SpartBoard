import type * as admin from '../firebaseAdmin';
import {
  DEFAULT_ATTEMPT_POLICY,
  DEFAULT_GRADEBOOK_SETTINGS,
  DEFAULT_PROFICIENCY_SCALE,
  parseCourseProficiency,
  withCourseProficiency,
  GRADEBOOK_COLLECTIONS,
  ORG_GRADEBOOK_SETTINGS_ID,
  PLC_GRADEBOOK_META_ID,
  buildStudentGradeEntry,
  buildStudentStandards,
  flagsRemovedByScore,
  isScoredMiniAppRow,
  isSessionRow,
  missingAfter,
  sessionStudentUids,
  unopenedRow,
  parseScale,
  resolveScale,
  storedScale,
  type AttemptPolicy,
  type GradebookColumnConfig,
  type GradebookMark,
  type GradebookSettingsBody,
  type ProficiencyScale,
  type StudentGradeEntry,
  type StudentStandardEntry,
} from '../gradebookCore';
import { legacyRowId } from './gradeRowMath';
import { GRADE_INDEX, stableStringify } from './gradeIndex';
import type { IndexRow } from './types';
import type { ClassStudents } from './projectMemberAuthority';
import { RosterUnavailableError } from './rosterUnavailable';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

export const STUDENT_GRADES = GRADEBOOK_COLLECTIONS.studentGrades;
export const GRADEBOOK_MARKS = GRADEBOOK_COLLECTIONS.marks;
export const GRADEBOOK_COLUMNS = GRADEBOOK_COLLECTIONS.columns;

const asRecord = (v: unknown): Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Doc) : {};
const asString = (v: unknown): string => (typeof v === 'string' ? v : '');
const asStrings = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];
const finite = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

export function parseMark(raw: unknown): GradebookMark | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = asRecord(raw);
  const override = asRecord(r.override);
  const comment = asRecord(r.comment);
  const points = finite(override.points);
  const text = asString(comment.text);
  const publish = r.publishOverride;
  return {
    kind: r.kind as GradebookMark['kind'],
    sessionId: asString(r.sessionId),
    studentUid: asString(r.studentUid),
    ownerUid: asString(r.ownerUid),
    editorUids: asStrings(r.editorUids),
    rosterIds: asStrings(r.rosterIds),
    override: points !== null ? { points, at: finite(override.at) ?? 0 } : null,
    comment: text
      ? { text, shared: comment.shared === true, at: finite(comment.at) ?? 0 }
      : null,
    flags: asStrings(r.flags),
    suppressedAuto: asStrings(r.suppressedAuto),
    publishOverride:
      publish === 'published' || publish === 'unpublished' ? publish : null,
    updatedAt: finite(r.updatedAt) ?? 0,
  };
}

const POLICIES: AttemptPolicy[] = ['latest', 'highest', 'average'];

export function parseColumn(raw: unknown): GradebookColumnConfig | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = asRecord(raw);
  const policy = asString(r.attemptPolicy) as AttemptPolicy;
  const max = finite(r.maxPointsOverride);
  return {
    kind: r.kind as GradebookColumnConfig['kind'],
    sessionId: asString(r.sessionId),
    ownerUid: asString(r.ownerUid),
    editorUids: asStrings(r.editorUids),
    category: asString(r.category) || null,
    countsTowardOverall: r.countsTowardOverall !== false,
    maxPointsOverride: max !== null && max > 0 ? max : null,
    attemptPolicy: POLICIES.includes(policy) ? policy : DEFAULT_ATTEMPT_POLICY,
    targets: Array.isArray(r.targets)
      ? (r.targets as GradebookColumnConfig['targets'])
      : [],
    hiddenInRosterIds: asStrings(r.hiddenInRosterIds),
    updatedAt: finite(r.updatedAt) ?? 0,
  };
}

export function parseSettings(raw: unknown): GradebookSettingsBody {
  if (typeof raw !== 'object' || raw === null)
    return DEFAULT_GRADEBOOK_SETTINGS;
  const r = asRecord(raw);
  const d = DEFAULT_GRADEBOOK_SETTINGS;
  const vis = asRecord(r.studentVisibility);
  const bool = (v: unknown, fallback: boolean): boolean =>
    typeof v === 'boolean' ? v : fallback;
  return {
    ...d,
    ...(r as Partial<GradebookSettingsBody>),
    flags: Array.isArray(r.flags)
      ? (r.flags as GradebookSettingsBody['flags'])
      : d.flags,
    autoFlags: bool(r.autoFlags, d.autoFlags),
    studentVisibility: {
      scores: bool(vis.scores, d.studentVisibility.scores),
      flags: bool(vis.flags, d.studentVisibility.flags),
      comments: bool(vis.comments, d.studentVisibility.comments),
      standards: bool(vis.standards, d.studentVisibility.standards),
    },
  };
}

const isId = (v: string): boolean => v.length > 0 && !v.includes('/');

export function configPathFor(
  ownerUid: string,
  configRef: unknown
): string | null {
  const r = asRecord(configRef);
  const source = asString(r.source);
  const configId = asString(r.configId);
  const plcId = asString(r.plcId);
  if (source === 'personal' && isId(configId))
    return `users/${ownerUid}/${GRADEBOOK_COLLECTIONS.userSettings}/${configId}`;
  if (source === 'district' && isId(configId))
    return `${GRADEBOOK_COLLECTIONS.districtConfigs}/${configId}`;
  if (source === 'plc' && isId(plcId))
    return `plcs/${plcId}/meta/${PLC_GRADEBOOK_META_ID}`;
  return null;
}

export interface ClassSettings {
  settings: GradebookSettingsBody;
  scale: ProficiencyScale;
}

export async function loadClassSettings(
  db: Firestore,
  ownerUid: string,
  rosterId: string | null
): Promise<ClassSettings> {
  let settings = DEFAULT_GRADEBOOK_SETTINGS;
  if (rosterId) {
    const cls = await db
      .doc(`users/${ownerUid}/${GRADEBOOK_COLLECTIONS.userClasses}/${rosterId}`)
      .get();
    const path = configPathFor(ownerUid, cls.data()?.configRef);
    if (path) {
      const cfg = await db.doc(path).get();
      if (cfg.exists) settings = parseSettings(cfg.data());
    }
    settings = withCourseProficiency(
      settings,
      parseCourseProficiency(cls.data()?.proficiency)
    );
  }
  if (!settings.studentVisibility.standards)
    return { settings, scale: DEFAULT_PROFICIENCY_SCALE };
  const org = await db.doc(`admin_settings/${ORG_GRADEBOOK_SETTINGS_ID}`).get();
  const district = parseScale(org.data()) ?? DEFAULT_PROFICIENCY_SCALE;
  let plcCutoffs: { proficient: number; approaching: number } | null = null;
  if (settings.scale.source === 'plc' && isId(settings.scale.plcId)) {
    const lt = await db
      .doc(`plcs/${settings.scale.plcId}/meta/learningTargets`)
      .get();
    const c = asRecord(lt.data()?.masteryCutoffs);
    const proficient = finite(c.proficient);
    const approaching = finite(c.approaching);
    if (proficient !== null && approaching !== null)
      plcCutoffs = { proficient, approaching };
  }
  return {
    settings,
    scale: resolveScale(settings.scale, district, plcCutoffs),
  };
}

interface RowInputs {
  row: IndexRow;
  mark: GradebookMark | null;
  column: GradebookColumnConfig | null;
}

async function loadRowInputs(db: Firestore, row: IndexRow): Promise<RowInputs> {
  const [markSnap, columnSnap] = await Promise.all([
    db
      .collection(GRADEBOOK_MARKS)
      .doc(legacyRowId(row.sessionId, row.studentUid))
      .get(),
    db.collection(GRADEBOOK_COLUMNS).doc(row.sessionId).get(),
  ]);
  const mark = parseMark(markSnap.data());
  const column = parseColumn(columnSnap.data());
  return {
    row,
    mark: mark?.ownerUid === row.ownerUid ? mark : null,
    column: column?.ownerUid === row.ownerUid ? column : null,
  };
}

export function studentStandards(
  inputs: RowInputs[],
  settings: GradebookSettingsBody,
  scale: ProficiencyScale,
  now: number
): StudentStandardEntry[] {
  return buildStudentStandards(inputs, settings, scale, now);
}

const REPROJECT_CHUNK = 10;

const projectionPath = (studentUid: string, classId: string): string =>
  `${STUDENT_GRADES}/${studentUid}/${GRADEBOOK_COLLECTIONS.studentClasses}/${classId}`;

interface ProjectionTarget {
  studentUid: string;
  classId: string;
  ownerUid: string;
}

interface ProjectionExtra {
  standards: StudentStandardEntry[] | null;
  scale: ProficiencyScale;
  untrusted?: ReadonlySet<string>;
}

const isVouched = (e: unknown): boolean => asRecord(e).vouched === true;

const cutoffsOf = (s: ProficiencyScale) => {
  const { proficient, approaching } = storedScale(s);
  return { proficient, approaching };
};

export async function writeProjectionEntry(
  db: Firestore,
  target: ProjectionTarget,
  sessionId: string,
  entry: StudentGradeEntry | null,
  extra: ProjectionExtra,
  now: number
): Promise<boolean> {
  const ref = db.doc(projectionPath(target.studentUid, target.classId));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data() ?? {};
    const docOwner = asString(data.ownerUid);
    const ownerOf = (e: unknown): string => asString(asRecord(e).ownerUid);
    const entries = { ...asRecord(data.entries) };
    let changed = false;
    const untrusted = extra.untrusted ?? new Set<string>();
    for (const [id, e] of Object.entries(entries)) {
      if (!untrusted.has(ownerOf(e)) || isVouched(e)) continue;
      delete entries[id];
      changed = true;
    }
    const prev = entries[sessionId] as Doc | undefined;
    if (prev && ownerOf(prev) && ownerOf(prev) !== target.ownerUid)
      return changed ? commitEntries(tx, ref, entries, now) : false;
    if (entry === null) {
      if (prev) {
        delete entries[sessionId];
        changed = true;
      }
    } else {
      const owned = { ...entry, ownerUid: target.ownerUid, vouched: true };
      const { updatedAt: _u, ...prevRest } = prev ?? {};
      void _u;
      const prevBody = {
        ...prevRest,
        ownerUid: ownerOf(prev) || target.ownerUid,
        vouched: true,
      };
      if (!prev || stableStringify(prevBody) !== stableStringify(owned)) {
        entries[sessionId] = { ...owned, updatedAt: now };
        changed = true;
      } else if (prev && (!ownerOf(prev) || !isVouched(prev))) {
        entries[sessionId] = {
          ...prev,
          ownerUid: target.ownerUid,
          vouched: true,
        };
        changed = true;
      }
    }
    const keepOwner =
      snap.exists &&
      docOwner !== '' &&
      docOwner !== target.ownerUid &&
      !untrusted.has(docOwner) &&
      Object.values(entries).some((e) => ownerOf(e) === docOwner);
    if (
      !keepOwner &&
      snap.exists &&
      (docOwner !== target.ownerUid ||
        stableStringify(data.standards ?? null) !==
          stableStringify(extra.standards))
    )
      changed = true;
    if (
      !keepOwner &&
      snap.exists &&
      (stableStringify(data.cutoffs ?? null) !==
        stableStringify(cutoffsOf(extra.scale)) ||
        stableStringify(data.levels ?? null) !==
          stableStringify(extra.scale.levels))
    )
      changed = true;
    if (!changed) return false;
    if (Object.keys(entries).length === 0) tx.delete(ref);
    else if (keepOwner) tx.update(ref, { entries, updatedAt: now });
    else
      tx.set(ref, {
        studentUid: target.studentUid,
        classId: target.classId,
        ownerUid: target.ownerUid,
        entries,
        standards: extra.standards,
        levelNames: storedScale(extra.scale).levelNames,
        levels: extra.scale.levels,
        cutoffs: cutoffsOf(extra.scale),
        updatedAt: now,
      });
    return true;
  });
}

function commitEntries(
  tx: admin.firestore.Transaction,
  ref: admin.firestore.DocumentReference,
  entries: Doc,
  now: number
): true {
  if (Object.keys(entries).length === 0) tx.delete(ref);
  else tx.update(ref, { entries, updatedAt: now });
  return true;
}

export async function dropProjectionEntry(
  db: Firestore,
  target: ProjectionTarget,
  sessionId: string,
  now: number,
  keepVouched = false
): Promise<boolean> {
  const ref = db.doc(projectionPath(target.studentUid, target.classId));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const entries = { ...asRecord(snap.data()?.entries) };
    const prev = entries[sessionId];
    if (asString(asRecord(prev).ownerUid) !== target.ownerUid) return false;
    if (keepVouched && isVouched(prev)) return false;
    delete entries[sessionId];
    return commitEntries(tx, ref, entries, now);
  });
}

export type ClassEnrollmentCheck = (
  ownerUid: string,
  classId: string,
  studentUid: string
) => Promise<boolean>;

const ENROLLMENT_CACHE_MS = 90_000;
const enrollmentCache = new Map<
  string,
  { at: number; students: Promise<ClassStudents> }
>();
let enrollmentOverride: ClassEnrollmentCheck | null = null;

export function __resetClassEnrollmentCache(): void {
  enrollmentCache.clear();
}

export function __setClassEnrollmentCheck(
  check: ClassEnrollmentCheck | null
): void {
  enrollmentOverride = check;
}

export function defaultClassEnrollment(db: Firestore): ClassEnrollmentCheck {
  if (enrollmentOverride) return enrollmentOverride;
  return async (ownerUid, classId, studentUid) => {
    const key = `${ownerUid}\n${classId}`;
    const now = Date.now();
    let entry = enrollmentCache.get(key);
    if (!entry || now - entry.at > ENROLLMENT_CACHE_MS) {
      const students = import('./projectMemberAuthority').then((m) =>
        m.loadTaughtClassStudentUids(db, ownerUid, classId)
      );
      const stored = { at: now, students };
      entry = stored;
      enrollmentCache.set(key, stored);
      void students.catch(() => {
        if (enrollmentCache.get(key) === stored) enrollmentCache.delete(key);
      });
    }
    const { uids, degraded } = await entry.students;
    if (degraded && enrollmentCache.get(key) === entry)
      enrollmentCache.delete(key);
    if (uids.has(studentUid)) return true;
    if (degraded) throw degraded;
    return false;
  };
}

async function untrustedOwners(
  db: Firestore,
  row: IndexRow & { classId: string },
  enrolled: ClassEnrollmentCheck
): Promise<Set<string>> {
  const snap = await db.doc(projectionPath(row.studentUid, row.classId)).get();
  const data = snap.data() ?? {};
  const owners = new Set([
    asString(data.ownerUid),
    ...Object.values(asRecord(data.entries)).map((e) =>
      asString(asRecord(e).ownerUid)
    ),
  ]);
  owners.delete('');
  owners.delete(row.ownerUid);
  const out = new Set<string>();
  for (const owner of owners) {
    const ok = await enrolled(owner, row.classId, row.studentUid).catch(
      () => true
    );
    if (!ok) out.add(owner);
  }
  return out;
}

async function markedUnopenedRows(
  db: Firestore,
  studentUid: string,
  opened: ReadonlySet<string>
): Promise<IndexRow[]> {
  const marks = await db
    .collection(GRADEBOOK_MARKS)
    .where('studentUid', '==', studentUid)
    .get();
  const rows = await Promise.all(
    marks.docs
      .map((d) => parseMark(d.data()))
      .filter((m) => m?.override && !opened.has(m.sessionId))
      .map((m) => loadUnopenedRow(db, m?.sessionId ?? '', studentUid, m))
  );
  return rows.filter((r): r is IndexRow => r !== null);
}

async function loadSessionRow(
  db: Firestore,
  sessionId: string
): Promise<IndexRow | null> {
  const snap = await rowsForSession(db, sessionId)
    .where('studentUid', '==', '')
    .get();
  return (snap.docs[0]?.data() as IndexRow | undefined) ?? null;
}

const scoredMaxOf = (rows: readonly IndexRow[]): number | null =>
  rows.find((r) => isScoredMiniAppRow(r) && r.max)?.max ?? null;

export async function loadUnopenedRow(
  db: Firestore,
  sessionId: string,
  studentUid: string,
  mark: GradebookMark | null
): Promise<IndexRow | null> {
  const session = await loadSessionRow(db, sessionId);
  if (!session) return null;
  const rows =
    session.kind === 'mini-app'
      ? (await rowsForSession(db, sessionId).get()).docs.map(
          (d) => d.data() as IndexRow
        )
      : [];
  return deriveUnopened(session, studentUid, mark, scoredMaxOf(rows));
}

function deriveUnopened(
  session: IndexRow | null,
  studentUid: string,
  mark: GradebookMark | null,
  scoredMax: number | null
): IndexRow | null {
  return unopenedRow(session, studentUid, {
    mark,
    scoredMax,
  }) as IndexRow | null;
}

const isPastDue = (session: IndexRow | null, row: IndexRow): boolean => {
  const deadline = missingAfter(row);
  return (
    deadline !== null &&
    session?.missedAt !== undefined &&
    deadline <= session.missedAt
  );
};

async function marksForSession(
  db: Firestore,
  session: IndexRow
): Promise<Map<string, GradebookMark>> {
  const snap = await db
    .collection(GRADEBOOK_MARKS)
    .where('sessionId', '==', session.sessionId)
    .get();
  const out = new Map<string, GradebookMark>();
  for (const d of snap.docs) {
    const mark = parseMark(d.data());
    if (mark?.studentUid && mark.ownerUid === session.ownerUid)
      out.set(mark.studentUid, mark);
  }
  return out;
}

async function inChunks<T>(
  items: readonly T[],
  run: (item: T) => Promise<void>
): Promise<void> {
  for (let i = 0; i < items.length; i += REPROJECT_CHUNK)
    await Promise.all(items.slice(i, i + REPROJECT_CHUNK).map(run));
}

const signature = (session: IndexRow | null, row: IndexRow | null): string => {
  if (!row) return '';
  const { updatedAt: _u, ...rest } = row;
  void _u;
  return `${isPastDue(session, row)}${stableStringify(rest)}`;
};

export async function projectSessionRow(
  db: Firestore,
  after: IndexRow | null,
  before: IndexRow | null,
  now = Date.now(),
  enrolled: ClassEnrollmentCheck = defaultClassEnrollment(db)
): Promise<void> {
  const session = after ?? before;
  if (!session) return;
  const [rowSnap, marks] = await Promise.all([
    rowsForSession(db, session.sessionId).get(),
    marksForSession(db, session),
  ]);
  const opened = new Map(
    rowSnap.docs
      .map((d) => d.data() as IndexRow)
      .filter((r) => !isSessionRow(r) && r.kind === session.kind)
      .map((r) => [r.studentUid, r])
  );
  const scoredMax = scoredMaxOf([...opened.values()]);
  const uids = new Set([
    ...(before ? sessionStudentUids(before) : []),
    ...(after ? sessionStudentUids(after) : []),
    ...marks.keys(),
  ]);
  await inChunks([...uids], async (uid) => {
    const real = opened.get(uid);
    if (real) {
      if (
        real.submittedAt === null &&
        isPastDue(after, real) !== isPastDue(before, real)
      )
        await projectRow(db, real, null, now, enrolled);
      return;
    }
    const mark = marks.get(uid) ?? null;
    const next = deriveUnopened(after, uid, mark, scoredMax);
    const last = deriveUnopened(before, uid, mark, scoredMax);
    if (signature(after, next) === signature(before, last)) return;
    const shown = (s: IndexRow | null, r: IndexRow | null): boolean =>
      r !== null && (mark !== null || isPastDue(s, r));
    if (!shown(after, next) && !shown(before, last)) return;
    await projectRow(db, shown(after, next) ? next : null, last, now, enrolled);
  });
}

async function shownUnopenedRows(
  db: Firestore,
  session: IndexRow,
  opened: readonly IndexRow[]
): Promise<IndexRow[]> {
  const mine = opened.filter((r) => r.sessionId === session.sessionId);
  const skip = new Set(mine.map((r) => r.studentUid));
  const marks = await marksForSession(db, session);
  const scoredMax = scoredMaxOf(mine);
  return [...new Set([...sessionStudentUids(session), ...marks.keys()])]
    .filter((uid) => !skip.has(uid))
    .flatMap((uid) => {
      const mark = marks.get(uid) ?? null;
      const row = deriveUnopened(session, uid, mark, scoredMax);
      return row && (mark || isPastDue(session, row)) ? [row] : [];
    });
}

async function classStandards(
  db: Firestore,
  row: IndexRow,
  settings: GradebookSettingsBody,
  scale: ProficiencyScale,
  own: RowInputs | null,
  now: number
): Promise<StudentStandardEntry[] | null> {
  if (!settings.studentVisibility.standards) return null;
  const rows = await db
    .collection(GRADE_INDEX)
    .where('studentUid', '==', row.studentUid)
    .get();
  const classRows = rows.docs
    .map((d) => d.data() as IndexRow)
    .filter(
      (r) =>
        r.classId === row.classId &&
        r.ownerUid === row.ownerUid &&
        r.sessionId !== row.sessionId
    );
  const opened = new Set(rows.docs.map((d) => asString(d.data().sessionId)));
  opened.add(row.sessionId);
  const unopened = (
    await markedUnopenedRows(db, row.studentUid, opened)
  ).filter((r) => r.classId === row.classId && r.ownerUid === row.ownerUid);
  const others = await Promise.all(
    [...classRows, ...unopened].map((r) => loadRowInputs(db, r))
  );
  return studentStandards(
    own ? [own, ...others] : others,
    settings,
    scale,
    now
  );
}

export async function removeFlagsOnScore(
  db: Firestore,
  rowId: string,
  after: IndexRow | null,
  before: IndexRow | null,
  now = Date.now()
): Promise<void> {
  if (after?.state !== 'scored' || before?.state === 'scored') return;
  const ref = db.collection(GRADEBOOK_MARKS).doc(rowId);
  const first = parseMark((await ref.get()).data());
  if (!first || first.flags.length === 0) return;
  const { settings } = await loadClassSettings(
    db,
    after.ownerUid,
    after.rosterId
  );
  await db.runTransaction(async (tx) => {
    const mark = parseMark((await tx.get(ref)).data());
    if (!mark || mark.ownerUid !== after.ownerUid) return;
    const removed = flagsRemovedByScore(mark, settings.flags);
    if (removed.length === 0) return;
    const flags = mark.flags.filter((f) => !removed.includes(f));
    tx.update(ref, { flags, updatedAt: now });
    tx.set(ref.collection(GRADEBOOK_COLLECTIONS.history).doc(), {
      ownerUid: mark.ownerUid,
      byUid: 'system',
      at: now,
      field: 'flags',
      before: { flags: mark.flags, suppressedAuto: mark.suppressedAuto },
      after: { flags, suppressedAuto: mark.suppressedAuto },
      batchId: null,
    });
  });
}

const retryable = (err: unknown): RosterUnavailableError =>
  err instanceof RosterUnavailableError ? err : new RosterUnavailableError(err);

export async function projectRow(
  db: Firestore,
  after: IndexRow | null,
  before: IndexRow | null,
  now = Date.now(),
  lookup: ClassEnrollmentCheck = defaultClassEnrollment(db)
): Promise<void> {
  const written = after ?? before;
  if (!written || isSessionRow(written)) return;
  const enrolled: ClassEnrollmentCheck = (owner, classId, student) =>
    lookup(owner, classId, student).catch((err: unknown) => {
      throw retryable(err);
    });
  const targetOf = (r: IndexRow & { classId: string }): ProjectionTarget => ({
    studentUid: r.studentUid,
    classId: r.classId,
    ownerUid: r.ownerUid,
  });
  if (
    before?.classId &&
    (!after ||
      after.classId !== before.classId ||
      after.ownerUid !== before.ownerUid)
  ) {
    const left = { ...before, classId: before.classId };
    if (!(await enrolled(left.ownerUid, left.classId, left.studentUid))) {
      await dropProjectionEntry(db, targetOf(left), left.sessionId, now);
    } else {
      await removeEntry(db, left, now);
    }
  }
  if (!after?.classId) return;
  const row = { ...after, classId: after.classId };
  if (!(await enrolled(row.ownerUid, row.classId, row.studentUid))) {
    await dropProjectionEntry(db, targetOf(row), row.sessionId, now, true);
    return;
  }
  const untrusted = await untrustedOwners(db, row, enrolled);
  const [inputs, { settings, scale }] = await Promise.all([
    loadRowInputs(db, row),
    loadClassSettings(db, row.ownerUid, row.rosterId),
  ]);
  const entry = buildStudentGradeEntry(
    row,
    inputs.mark,
    inputs.column,
    settings,
    now
  );
  const standards = await classStandards(db, row, settings, scale, inputs, now);
  await writeProjectionEntry(
    db,
    targetOf(row),
    row.sessionId,
    entry,
    { standards, scale, untrusted },
    now
  );
}

async function removeEntry(
  db: Firestore,
  before: IndexRow & { classId: string },
  now: number
): Promise<void> {
  const { settings, scale } = await loadClassSettings(
    db,
    before.ownerUid,
    before.rosterId
  );
  await writeProjectionEntry(
    db,
    {
      studentUid: before.studentUid,
      classId: before.classId,
      ownerUid: before.ownerUid,
    },
    before.sessionId,
    null,
    {
      standards: await classStandards(db, before, settings, scale, null, now),
      scale,
    },
    now
  );
}

export async function reprojectRows(
  db: Firestore,
  query: admin.firestore.Query,
  keep: (row: IndexRow) => boolean = () => true,
  enrolled: ClassEnrollmentCheck = defaultClassEnrollment(db)
): Promise<number> {
  const snap = await query.get();
  const stored = snap.docs.map((d) => d.data() as IndexRow);
  const opened = stored.filter((r) => !isSessionRow(r));
  const unopened: IndexRow[] = [];
  for (const session of stored.filter(isSessionRow))
    unopened.push(...(await shownUnopenedRows(db, session, opened)));
  const rows = [...opened, ...unopened].filter(keep);
  const byStudent = new Map<string, IndexRow[]>();
  for (const r of rows) {
    byStudent.set(r.studentUid, [...(byStudent.get(r.studentUid) ?? []), r]);
  }
  await inChunks([...byStudent.values()], async (group) => {
    for (const r of group) await projectRow(db, r, null, Date.now(), enrolled);
  });
  return rows.length;
}

export const rowsForSession = (
  db: Firestore,
  sessionId: string
): admin.firestore.Query =>
  db.collection(GRADE_INDEX).where('sessionId', '==', sessionId);

export const rowsForClass = (
  db: Firestore,
  ownerUid: string,
  rosterId: string
): admin.firestore.Query =>
  db
    .collection(GRADE_INDEX)
    .where('ownerUid', '==', ownerUid)
    .where('rosterIds', 'array-contains', rosterId);

export const inRoster =
  (rosterId: string) =>
  (row: IndexRow): boolean =>
    row.rosterId === rosterId;

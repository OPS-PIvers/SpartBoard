// Support notes (CASELOAD_REDESIGN.md C13 to C17): pointers in Firestore, text only ever in the writer's Drive.
import { HttpsError } from 'firebase-functions/v2/https';
import type { Firestore } from 'firebase-admin/firestore';
import { isDistrictStaffToken } from '../districtStaff';
import { addLogEntry, assertSupportStaffFeature, liveGrant } from './grants';
import type { ClassLive } from './classLive';
import {
  SUPPORT_NOTES_COLLECTION,
  SUPPORT_NOTES_FEATURE_ID,
  SUPPORT_NOTES_SEEN_COLLECTION,
  SUPPORT_NOTE_MAX_TEXT,
  SUPPORT_STAFF_GRANTS_COLLECTION,
  schoolYearOf,
  supportNoteClassKey,
  type SaveSupportNoteInput,
  type SupportNotePointer,
  type SupportNoteRow,
  type SupportNotesResult,
  type SupportNotesUnread,
  type SupportStaffGrant,
} from './shared.gen';

export interface NotesCaller {
  uid: string;
  email: string;
}

/** What a callable knows about the request's ID token. */
export interface NotesAuth {
  uid: string;
  token: {
    email?: string;
    email_verified?: boolean;
    studentRole?: unknown;
    pinLogin?: unknown;
  };
}

export type OwnFileCheck = 'ok' | 'needs-drive' | 'invalid';

export interface NotesDeps {
  now: number;
  isLive: ClassLive;
  /** A teacher's display name at read time; never stored. */
  teacherName: (uid: string) => Promise<string>;
  /** The note file's text read with its writer's stored token; null when the file or the access is gone. */
  readNote: (writerUid: string, driveFileId: string) => Promise<string | null>;
  /** The caller's own file: theirs, plain text, not in the trash and shared with nobody. */
  checkOwnFile: (uid: string, driveFileId: string) => Promise<OwnFileCheck>;
  driveConnected: (uid: string) => Promise<boolean>;
  /** View as: pointers are listed, but no text is read and nothing is marked opened. */
  viewAs?: boolean;
}

const ID = /^(?!\.\.?$)(?!.*__)[^/]{1,200}$/;
const FILE_ID = /^[A-Za-z0-9_-]{10,200}$/;
const MAX_NOTES = 200;
const MAX_TEACHERS = 50;
const READ_CONCURRENCY = 5;

const bad = (message: string): never => {
  throw new HttpsError('invalid-argument', message);
};

function readId(v: unknown, label: string): string {
  if (typeof v !== 'string' || !ID.test(v)) bad(`Missing ${label}.`);
  return v as string;
}

/** Signed-in district staff who pass both `support-staff` and `support-notes` (C24). */
export async function assertNotesCaller(
  db: Firestore,
  auth: NotesAuth | null | undefined
): Promise<NotesCaller> {
  if (!auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (!(await isDistrictStaffToken(db, auth.token))) {
    throw new HttpsError('permission-denied', 'Staff account required.');
  }
  const email = String(auth.token.email).trim().toLowerCase();
  await assertSupportStaffFeature(db, email, auth.uid);
  const { isGlobalFeatureGranted } = await import('../featureGrant');
  if (
    !(await isGlobalFeatureGranted(
      db,
      SUPPORT_NOTES_FEATURE_ID,
      email,
      auth.uid
    ))
  ) {
    throw new HttpsError('permission-denied', 'Support notes are not on.');
  }
  return { uid: auth.uid, email };
}

/** The Classes the caller reaches one student through: as Support staff, and as the Class's teacher. */
interface Scope {
  staffKeys: Set<string>;
  taughtKeys: Set<string>;
}

const keyOf = (g: Pick<SupportStaffGrant, 'teacherUid' | 'classlinkClassId'>) =>
  supportNoteClassKey(g.teacherUid, g.classlinkClassId);
const teacherOf = (classKey: string) =>
  classKey.slice(0, classKey.indexOf('/'));
const emptyScope = (s: Scope) => s.staffKeys.size + s.taughtKeys.size === 0;

function addToScope(scope: Scope, g: SupportStaffGrant, caller: NotesCaller) {
  if (g.staffEmail === caller.email) scope.staffKeys.add(keyOf(g));
  if (g.teacherUid === caller.uid) scope.taughtKeys.add(keyOf(g));
}

/** Keeps grants whose roster doc exists and whose Class ClassLink still lists the teacher and student on. */
async function liveOnly(
  db: Firestore,
  grants: SupportStaffGrant[],
  isLive: ClassLive
): Promise<SupportStaffGrant[]> {
  const checks = new Map<string, Promise<boolean>>();
  const keep = await Promise.all(
    grants.map((g) => {
      const k = [
        g.teacherUid,
        g.rosterId,
        g.classlinkClassId,
        g.studentSourcedId,
      ].join('\u0000');
      const hit =
        checks.get(k) ??
        db
          .doc(`users/${g.teacherUid}/rosters/${g.rosterId}`)
          .get()
          .then((roster) => roster.exists && isLive(g));
      checks.set(k, hit);
      return hit;
    })
  );
  return grants.filter((_, i) => keep[i]);
}

const mine = (g: SupportStaffGrant, caller: NotesCaller) =>
  g.staffEmail === caller.email || g.teacherUid === caller.uid;

async function studentScope(
  db: Firestore,
  caller: NotesCaller,
  studentSourcedId: string,
  deps: Pick<NotesDeps, 'now' | 'isLive'>
): Promise<Scope> {
  const snap = await db
    .collection(SUPPORT_STAFF_GRANTS_COLLECTION)
    .where('studentSourcedId', '==', studentSourcedId)
    .get();
  const grants = snap.docs
    .map((d) => liveGrant(d.data(), deps.now))
    .filter((g): g is SupportStaffGrant => g !== null && mine(g, caller));
  const scope: Scope = { staffKeys: new Set(), taughtKeys: new Set() };
  for (const g of await liveOnly(db, grants, deps.isLive))
    addToScope(scope, g, caller);
  return scope;
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

function readPointer(data: unknown): SupportNotePointer | null {
  if (typeof data !== 'object' || data === null) return null;
  const p = data as Partial<SupportNotePointer>;
  if (
    typeof p.driveFileId !== 'string' ||
    typeof p.writerUid !== 'string' ||
    typeof p.writerEmail !== 'string' ||
    typeof p.studentSourcedId !== 'string' ||
    typeof p.at !== 'number' ||
    typeof p.schoolYear !== 'string'
  )
    return null;
  return {
    driveFileId: p.driveFileId,
    writerUid: p.writerUid,
    writerEmail: p.writerEmail,
    studentSourcedId: p.studentSourcedId,
    classKeys: strings(p.classKeys),
    readerUids: strings(p.readerUids),
    replyTo: typeof p.replyTo === 'string' ? p.replyTo : null,
    at: p.at,
    schoolYear: p.schoolYear,
  };
}

/** C16: the writer, Support staff with a live grant in one of the note's Classes, or a chosen teacher who still teaches one. */
export function canReadNote(
  note: SupportNotePointer,
  caller: NotesCaller,
  scope: Scope,
  now: number
): boolean {
  if (note.schoolYear !== schoolYearOf(now) || emptyScope(scope)) return false;
  if (note.writerUid === caller.uid) return true;
  if (note.classKeys.some((k) => scope.staffKeys.has(k))) return true;
  return (
    note.readerUids.includes(caller.uid) &&
    note.classKeys.some((k) => scope.taughtKeys.has(k))
  );
}

export function parseSaveNoteInput(raw: unknown): SaveSupportNoteInput {
  const data = (raw ?? {}) as Record<string, unknown>;
  const driveFileId = data.driveFileId;
  if (typeof driveFileId !== 'string' || !FILE_ID.test(driveFileId))
    bad('Missing note file.');
  const input: SaveSupportNoteInput = {
    studentSourcedId: readId(data.studentSourcedId, 'student'),
    driveFileId: driveFileId as string,
  };
  if (data.replyTo !== undefined) input.replyTo = readId(data.replyTo, 'note');
  if (data.teacherUids !== undefined) {
    const list = data.teacherUids;
    if (!Array.isArray(list) || list.length === 0 || list.length > MAX_TEACHERS)
      bad('Select at least one teacher.');
    input.teacherUids = [
      ...new Set((list as unknown[]).map((x) => readId(x, 'teacher'))),
    ];
  }
  return input;
}

const notesCol = (db: Firestore) => db.collection(SUPPORT_NOTES_COLLECTION);

/** Records a pointer to a note the caller has already saved in their own Drive (C15). */
export async function handleSaveSupportNote(
  db: Firestore,
  auth: NotesAuth | null | undefined,
  raw: unknown,
  deps: NotesDeps
): Promise<{ id: string }> {
  const caller = await assertNotesCaller(db, auth);
  const input = parseSaveNoteInput(raw);
  const scope = await studentScope(db, caller, input.studentSourcedId, deps);
  if (emptyScope(scope)) {
    throw new HttpsError('permission-denied', 'Not attached to this student.');
  }

  let classKeys: string[];
  let readerUids: string[];
  if (input.replyTo) {
    const parent = readPointer(
      (await notesCol(db).doc(input.replyTo).get()).data()
    );
    if (
      !parent ||
      parent.replyTo !== null ||
      parent.studentSourcedId !== input.studentSourcedId ||
      !canReadNote(parent, caller, scope, deps.now)
    ) {
      throw new HttpsError(
        'permission-denied',
        'You can’t reply to this note.'
      );
    }
    // C14: a reply goes to the same readers.
    ({ classKeys, readerUids } = parent);
  } else {
    const reach = [...new Set([...scope.staffKeys, ...scope.taughtKeys])];
    const teachers = new Set(reach.map(teacherOf));
    const chosen = new Set(input.teacherUids ?? teachers);
    for (const uid of chosen)
      if (!teachers.has(uid)) bad('That teacher can’t read this note.');
    // The caller's own Classes always carry their note to the Support staff there.
    if (scope.taughtKeys.size > 0) chosen.add(caller.uid);
    classKeys = reach.filter((k) => chosen.has(teacherOf(k))).sort();
    readerUids = [...chosen].sort();
  }

  const check = await deps.checkOwnFile(caller.uid, input.driveFileId);
  if (check === 'needs-drive') {
    throw new HttpsError('failed-precondition', 'Connect Google Drive first.', {
      reason: 'needs-drive',
    });
  }
  if (check !== 'ok') bad('That file can’t be used as a note.');

  const pointer: SupportNotePointer = {
    driveFileId: input.driveFileId,
    writerUid: caller.uid,
    writerEmail: caller.email,
    studentSourcedId: input.studentSourcedId,
    classKeys,
    readerUids,
    replyTo: input.replyTo ?? null,
    at: deps.now,
    schoolYear: schoolYearOf(deps.now),
  };
  const ref = notesCol(db).doc();
  const batch = db.batch();
  batch.create(ref, pointer);
  // C21: the log says a note was written, never what it says.
  for (const key of classKeys) {
    addLogEntry(db, batch, {
      action: 'note-written',
      actorEmail: caller.email,
      at: deps.now,
      staffEmail: null,
      teacherUid: teacherOf(key),
      classlinkClassId: key.slice(key.indexOf('/') + 1),
      studentSourcedId: input.studentSourcedId,
      detail: { noteId: ref.id, reply: input.replyTo !== undefined },
    });
  }
  await batch.commit();
  return { id: ref.id };
}

async function inBatches<T, R>(
  items: T[],
  size: number,
  run: (item: T) => Promise<R>
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...(await Promise.all(items.slice(i, i + size).map(run))));
  }
  return out;
}

/** One student's notes and replies the caller may read, with each file's text read from its writer's Drive (C16). */
export async function handleListSupportNotes(
  db: Firestore,
  auth: NotesAuth | null | undefined,
  raw: unknown,
  deps: NotesDeps
): Promise<SupportNotesResult> {
  const caller = await assertNotesCaller(db, auth);
  const sid = readId(
    (raw as { studentSourcedId?: unknown } | null)?.studentSourcedId,
    'student'
  );
  const scope = await studentScope(db, caller, sid, deps);
  if (emptyScope(scope)) {
    throw new HttpsError('permission-denied', 'Not attached to this student.');
  }
  const snap = await notesCol(db).where('studentSourcedId', '==', sid).get();
  const visible = snap.docs
    .map((d) => ({ id: d.id, p: readPointer(d.data()) }))
    .filter(
      (n): n is { id: string; p: SupportNotePointer } =>
        n.p !== null && canReadNote(n.p, caller, scope, deps.now)
    )
    .sort((a, b) => a.p.at - b.p.at)
    .slice(-MAX_NOTES);

  const notes = await inBatches(
    visible,
    READ_CONCURRENCY,
    async ({ id, p }): Promise<SupportNoteRow> => {
      const text = deps.viewAs
        ? null
        : await deps.readNote(p.writerUid, p.driveFileId).catch(() => null);
      return {
        id,
        replyTo: p.replyTo,
        writerEmail: p.writerEmail,
        mine: p.writerUid === caller.uid,
        at: p.at,
        readerUids: p.readerUids,
        text: text === null ? null : text.slice(0, SUPPORT_NOTE_MAX_TEXT),
      };
    }
  );

  const teacherUids = [
    ...new Set(
      [...scope.staffKeys, ...scope.taughtKeys]
        .map(teacherOf)
        .filter((uid) => uid !== caller.uid)
    ),
  ].sort();
  const named = [
    ...new Set([...teacherUids, ...notes.flatMap((n) => n.readerUids)]),
  ];
  const names = await Promise.all(named.map((uid) => deps.teacherName(uid)));
  if (!deps.viewAs) await markNotesOpened(db, caller.email, sid, deps.now);
  return {
    notes,
    teacherUids,
    teacherNames: Object.fromEntries(named.map((uid, i) => [uid, names[i]])),
    driveConnected: deps.viewAs ? false : await deps.driveConnected(caller.uid),
  };
}

const seenRef = (db: Firestore, email: string) =>
  db.collection(SUPPORT_NOTES_SEEN_COLLECTION).doc(email);

/** C17: the caller opened this student's notes, which clears the marker. */
export async function markNotesOpened(
  db: Firestore,
  readerEmail: string,
  studentSourcedId: string,
  now: number
): Promise<void> {
  const ref = seenRef(db, readerEmail);
  const year = schoolYearOf(now);
  // A new school year starts the map over.
  const sameYear = (await ref.get()).get('schoolYear') === year;
  await ref.set(
    { readerEmail, schoolYear: year, seen: { [studentSourcedId]: now } },
    { merge: sameYear }
  );
}

/** C17: unread notes per student, for the rail dots and the sidebar counts. */
export async function handleSupportNotesUnread(
  db: Firestore,
  auth: NotesAuth | null | undefined,
  deps: Pick<NotesDeps, 'now' | 'isLive'>
): Promise<SupportNotesUnread> {
  const caller = await assertNotesCaller(db, auth);
  const grantsCol = db.collection(SUPPORT_STAFF_GRANTS_COLLECTION);
  const [asStaff, asTeacher, seenSnap] = await Promise.all([
    grantsCol.where('staffEmail', '==', caller.email).get(),
    grantsCol.where('teacherUid', '==', caller.uid).get(),
    seenRef(db, caller.email).get(),
  ]);
  const grants = [...asStaff.docs, ...asTeacher.docs]
    .map((d) => liveGrant(d.data(), deps.now))
    .filter((g): g is SupportStaffGrant => g !== null);
  const out: SupportNotesUnread = { caseload: {}, supports: {} };
  const classKeys = [...new Set(grants.map(keyOf))];
  if (classKeys.length === 0) return out;

  const seenData = seenSnap.data();
  const seen =
    seenData?.schoolYear === schoolYearOf(deps.now) &&
    typeof seenData.seen === 'object' &&
    seenData.seen !== null
      ? (seenData.seen as Record<string, unknown>)
      : {};
  const lastOpened = (sid: string) =>
    typeof seen[sid] === 'number' ? seen[sid] : 0;

  const pointers = new Map<string, SupportNotePointer>();
  for (let i = 0; i < classKeys.length; i += 30) {
    const snap = await notesCol(db)
      .where('classKeys', 'array-contains-any', classKeys.slice(i, i + 30))
      .get();
    for (const d of snap.docs) {
      const p = readPointer(d.data());
      if (
        p &&
        p.writerUid !== caller.uid &&
        p.at > lastOpened(p.studentSourcedId)
      )
        pointers.set(d.id, p);
    }
  }
  if (pointers.size === 0) return out;

  // Only students with something new pay for the live Class check.
  const students = new Set(
    [...pointers.values()].map((p) => p.studentSourcedId)
  );
  const live = await liveOnly(
    db,
    grants.filter((g) => students.has(g.studentSourcedId)),
    deps.isLive
  );
  const scopes = new Map<string, Scope>();
  for (const g of live) {
    const scope = scopes.get(g.studentSourcedId) ?? {
      staffKeys: new Set<string>(),
      taughtKeys: new Set<string>(),
    };
    addToScope(scope, g, caller);
    scopes.set(g.studentSourcedId, scope);
  }
  for (const p of pointers.values()) {
    const scope = scopes.get(p.studentSourcedId);
    if (!scope || !canReadNote(p, caller, scope, deps.now)) continue;
    const sid = p.studentSourcedId;
    if (p.classKeys.some((k) => scope.staffKeys.has(k)))
      out.caseload[sid] = (out.caseload[sid] ?? 0) + 1;
    else out.supports[sid] = (out.supports[sid] ?? 0) + 1;
  }
  return out;
}

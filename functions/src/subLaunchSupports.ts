import type * as admin from './firebaseAdmin';
import {
  SUPPORT_ACCOMMODATIONS_COLLECTION,
  SUPPORT_STAFF_GRANTS_COLLECTION,
  mergeSupportAccommodations,
  schoolYearOf,
  supportAccommodationsId,
  type SupportAccommodationsDoc,
} from './supportStaff/shared.gen';
import { liveGrant } from './supportStaff/grants';
import type { StudentTargetRef } from './studentTargetDirectory';

export const QUIZ_READ_ALOUD_FEATURE = 'quiz-read-aloud';

const CARRIED_SUPPORT_KEYS = ['readAloud', 'language'] as const;

export function savedReadAloudAll(quizMeta: unknown): boolean {
  if (!quizMeta || typeof quizMeta !== 'object') return false;
  const behavior = (quizMeta as { behavior?: unknown }).behavior;
  if (!behavior || typeof behavior !== 'object') return false;
  const options = (behavior as { sessionOptions?: unknown }).sessionOptions;
  return (
    !!options &&
    typeof options === 'object' &&
    (options as { readAloudAll?: unknown }).readAloudAll === true
  );
}

const stringList = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? raw.filter((id): id is string => typeof id === 'string')
    : [];

export function stimulusReadAloudText(
  questions: unknown,
  stimuli: unknown
): Record<string, string> {
  const referenced = new Set<string>();
  for (const raw of Array.isArray(questions) ? questions : []) {
    if (!raw || typeof raw !== 'object') continue;
    const q = raw as Record<string, unknown>;
    const level2 = q.modifiedLevel2 as { stimulusIds?: unknown } | undefined;
    for (const id of [
      ...stringList(q.stimulusIds),
      ...stringList(q.modifiedStimulusIds),
      ...stringList(level2?.stimulusIds),
    ])
      referenced.add(id);
  }
  const out: Record<string, string> = {};
  for (const raw of Array.isArray(stimuli) ? stimuli : []) {
    if (!raw || typeof raw !== 'object') continue;
    const s = raw as Record<string, unknown>;
    if (typeof s.id !== 'string' || !referenced.has(s.id)) continue;
    if (out[s.id] !== undefined) continue;
    if (s.type === 'text') {
      const passage = s.passage as { readAloud?: unknown } | undefined;
      if (passage && !passage.readAloud) continue;
      const text = typeof s.text === 'string' ? s.text.trim() : '';
      if (text) out[s.id] = text;
      continue;
    }
    if (s.type !== 'image' && s.type !== 'pdf') continue;
    const text =
      typeof s.readAloudText === 'string' ? s.readAloudText.trim() : '';
    if (text) out[s.id] = text;
  }
  return out;
}

export interface CarriedSupport {
  ref: StudentTargetRef;
  classId: string;
  override: { readAloud?: true; language?: string };
}

export function studentRefFor(studentSourcedId: string): StudentTargetRef {
  return studentSourcedId.startsWith('test:')
    ? { kind: 'test', email: studentSourcedId.slice(5) }
    : { kind: 'classlink', sourcedId: studentSourcedId };
}

function currentSet(
  data: unknown,
  now: number
): Pick<SupportAccommodationsDoc, 'override' | 'cleared' | 'changes'> | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Partial<SupportAccommodationsDoc>;
  if (d.schoolYear !== schoolYearOf(now)) return null;
  const override =
    d.override && typeof d.override === 'object' ? d.override : {};
  return {
    override,
    cleared: Array.isArray(d.cleared) ? d.cleared : [],
    changes: d.changes && typeof d.changes === 'object' ? d.changes : {},
  };
}

export function carriedOverride(
  merged: Record<string, unknown>,
  readAloudOn: boolean
): CarriedSupport['override'] | null {
  const out: CarriedSupport['override'] = {};
  for (const key of CARRIED_SUPPORT_KEYS) {
    const value = merged[key];
    if (key === 'readAloud' && value === true && readAloudOn)
      out.readAloud = true;
    if (
      key === 'language' &&
      typeof value === 'string' &&
      value.length > 0 &&
      value.length <= 35
    )
      out.language = value;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export async function loadCarriedSupports(
  db: admin.firestore.Firestore,
  hostUid: string,
  classIds: readonly string[],
  rosterIds: readonly string[],
  now: number,
  readAloudOn: boolean
): Promise<CarriedSupport[]> {
  const classes = new Set(classIds);
  const rosters = new Set(rosterIds);
  const snap = await db
    .collection(SUPPORT_STAFF_GRANTS_COLLECTION)
    .where('teacherUid', '==', hostUid)
    .get();
  const pairs = new Map<string, { sid: string; classId: string }>();
  for (const d of snap.docs) {
    const g = liveGrant(d.data(), now);
    if (!g || g.teacherUid !== hostUid) continue;
    if (!classes.has(g.classlinkClassId) || !rosters.has(g.rosterId)) continue;
    const pair = `${g.studentSourcedId}\u0000${g.classlinkClassId}`;
    if (!pairs.has(pair))
      pairs.set(pair, { sid: g.studentSourcedId, classId: g.classlinkClassId });
  }
  const list = [...pairs.values()];
  if (list.length === 0) return [];
  const col = db.collection(SUPPORT_ACCOMMODATIONS_COLLECTION);
  const ids = [
    ...new Set(
      list.flatMap((p) => [
        supportAccommodationsId(p.sid, null),
        supportAccommodationsId(p.sid, p.classId),
      ])
    ),
  ];
  const sets = new Map<string, ReturnType<typeof currentSet>>();
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const snaps = await db.getAll(...chunk.map((id) => col.doc(id)));
    snaps.forEach((s, j) => sets.set(chunk[j], currentSet(s.data(), now)));
  }
  const seen = new Set<string>();
  const out: CarriedSupport[] = [];
  for (const p of list) {
    if (seen.has(p.sid)) continue;
    const merged = mergeSupportAccommodations(
      sets.get(supportAccommodationsId(p.sid, null)),
      sets.get(supportAccommodationsId(p.sid, p.classId))
    ) as Record<string, unknown>;
    const override = carriedOverride(merged, readAloudOn);
    if (!override) continue;
    seen.add(p.sid);
    out.push({ ref: studentRefFor(p.sid), classId: p.classId, override });
  }
  return out;
}

export function readAloudLocalesFor(
  supports: readonly CarriedSupport[],
  readAloudAll: boolean
): string[] {
  return [
    ...new Set(
      supports
        .filter((s) => readAloudAll || s.override.readAloud === true)
        .map((s) => s.override.language)
        .filter((l): l is string => !!l)
    ),
  ];
}

export interface CarryQuizSupportsArgs {
  hostUid: string;
  sessionId: string;
  classIds: readonly string[];
  rosterIds: readonly string[];
  readAloudAll: boolean;
  readAloudOn: boolean;
  now: number;
}

export interface CarryQuizSupportsDeps {
  hmacSecret: string;
  setTargets: typeof import('./studentAssignmentTargets').handleSetAssignmentTargets;
  sanitize: typeof import('./studentAssignmentTargets').sanitizeOverride;
  prepareReadAloud: (
    sessionId: string,
    hostUid: string,
    locales: string[]
  ) => Promise<void>;
}

export async function carryQuizSupports(
  db: admin.firestore.Firestore,
  args: CarryQuizSupportsArgs,
  deps: CarryQuizSupportsDeps
): Promise<{ carried: number }> {
  const supports = await loadCarriedSupports(
    db,
    args.hostUid,
    args.classIds,
    args.rosterIds,
    args.now,
    args.readAloudOn
  );
  let carried = 0;
  if (supports.length > 0) {
    const overridesBySourcedId: Record<
      string,
      ReturnType<CarryQuizSupportsDeps['sanitize']>
    > = {};
    const classIdBySourcedId = new Map<string, string>();
    const classIdByTestEmail = new Map<string, string>();
    const add: StudentTargetRef[] = [];
    const { refKey } = await import('./studentTargetDirectory');
    for (const s of supports) {
      const override = deps.sanitize(s.override);
      if (!override) continue;
      overridesBySourcedId[refKey(s.ref)] = override;
      if (s.ref.kind === 'classlink')
        classIdBySourcedId.set(s.ref.sourcedId, s.classId);
      else if (s.ref.kind === 'test')
        classIdByTestEmail.set(s.ref.email, s.classId);
      add.push(s.ref);
    }
    if (add.length > 0) {
      const res = await deps.setTargets(
        db,
        args.hostUid,
        deps.hmacSecret,
        {
          assignmentId: args.sessionId,
          kind: 'quiz',
          sessionId: args.sessionId,
          add,
          remove: [],
          overridesBySourcedId,
          window: {},
          targetMode: 'class',
        },
        () =>
          Promise.resolve({
            classIdBySourcedId,
            classIdByTestEmail,
            testClassAuthorized: classIdByTestEmail.size > 0,
          })
      );
      carried = add.length - res.skipped.length;
    }
  }
  const wantsReadAloud =
    args.readAloudOn &&
    (args.readAloudAll || supports.some((s) => s.override.readAloud === true));
  if (wantsReadAloud) {
    await deps.prepareReadAloud(
      args.sessionId,
      args.hostUid,
      readAloudLocalesFor(supports, args.readAloudAll)
    );
  }
  return { carried };
}

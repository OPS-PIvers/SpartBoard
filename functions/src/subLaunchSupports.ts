import type * as admin from './firebaseAdmin';
import {
  SUPPORT_ACCOMMODATIONS_COLLECTION,
  SUPPORT_STAFF_GRANTS_COLLECTION,
  mergeSupportAccommodations,
  schoolYearOf,
  supportAccommodationsId,
  type SupportAccommodationsDoc,
  type SupportStaffGrant,
} from './supportStaff/shared.gen';
import { liveGrant } from './supportStaff/grants';
import type { ClassLive } from './supportStaff/classLive';
import type { StudentTargetRef } from './studentTargetDirectory';
import type { handleSetAssignmentTargets } from './studentAssignmentTargets';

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

export const LIVE_CHECK_BUDGET_MS = 10_000;

async function withinLiveCheckBudget<T>(check: Promise<T[]>): Promise<T[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<T[]>((resolve) => {
    timer = setTimeout(() => resolve([]), LIVE_CHECK_BUDGET_MS);
  });
  try {
    return await Promise.race([check, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

export async function loadCarriedSupports(
  db: admin.firestore.Firestore,
  hostUid: string,
  classIds: readonly string[],
  rosterIds: readonly string[],
  now: number,
  readAloudOn: boolean,
  isLive: ClassLive
): Promise<CarriedSupport[]> {
  const classes = new Set(classIds);
  const rosters = new Set(rosterIds);
  const snap = await db
    .collection(SUPPORT_STAFF_GRANTS_COLLECTION)
    .where('teacherUid', '==', hostUid)
    .get();
  const inLaunch: SupportStaffGrant[] = [];
  for (const d of snap.docs) {
    const g = liveGrant(d.data(), now);
    if (!g || g.teacherUid !== hostUid) continue;
    if (!classes.has(g.classlinkClassId) || !rosters.has(g.rosterId)) continue;
    inLaunch.push(g);
  }
  if (inLaunch.length === 0) return [];
  const { liveOnly, readAccommodationsDoc, refForStudentKey } =
    await import('./supportStaff/accommodations');
  const pairs = new Map<string, { sid: string; classId: string }>();
  for (const g of await withinLiveCheckBudget(liveOnly(inLaunch, isLive))) {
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
  const sets = new Map<string, SupportAccommodationsDoc | null>();
  const year = schoolYearOf(now);
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const snaps = await db.getAll(...chunk.map((id) => col.doc(id)));
    snaps.forEach((s, j) => {
      const doc = readAccommodationsDoc(s.data());
      sets.set(chunk[j], doc && doc.schoolYear === year ? doc : null);
    });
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
    out.push({ ref: refForStudentKey(p.sid), classId: p.classId, override });
  }
  return out;
}

export interface CarryQuizSupportsArgs {
  hostUid: string;
  sessionId: string;
  classIds: readonly string[];
  rosterIds: readonly string[];
  readAloudAll: boolean;
  readAloudOn: boolean;
  now: number;
  applyTranslations?: (
    studentsByLocale: Record<string, number>,
    readAloudPlanned: boolean
  ) => Promise<void>;
}

export function studentsByLocaleOf(
  carried: readonly CarriedSupport[]
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of carried) {
    const locale = s.override.language;
    if (locale) out[locale] = (out[locale] ?? 0) + 1;
  }
  return out;
}

export interface CarryQuizSupportsDeps {
  hmacSecret: string;
  setTargets: typeof handleSetAssignmentTargets;
  isLive: ClassLive;
  prepareReadAloud: (sessionId: string, hostUid: string) => Promise<void>;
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
    args.readAloudOn,
    deps.isLive
  );
  let carried = 0;
  const fannedSupports: CarriedSupport[] = [];
  if (supports.length > 0) {
    const { fanStandingOverride } =
      await import('./supportStaff/accommodations');
    const assignment = await db
      .collection('users')
      .doc(args.hostUid)
      .collection('quiz_assignments')
      .doc(args.sessionId)
      .get();
    for (const s of supports) {
      const fanned = await fanStandingOverride(
        db,
        { hmacSecret: deps.hmacSecret, setTargets: deps.setTargets },
        {
          teacherUid: args.hostUid,
          kind: 'quiz',
          assignmentId: args.sessionId,
          sessionId: args.sessionId,
          assignment,
          ref: s.ref,
          addInClassId: s.classId,
          targetMode: 'class',
          override: s.override,
        }
      ).catch((err: unknown) => {
        console.error('[subLaunch] one student’s supports were not carried', {
          sessionId: args.sessionId,
          error: err instanceof Error ? err.message : String(err),
        });
        return false;
      });
      if (fanned) {
        carried += 1;
        fannedSupports.push(s);
      }
    }
  }
  const wantsReadAloud =
    args.readAloudOn &&
    (args.readAloudAll || supports.some((s) => s.override.readAloud === true));
  const studentsByLocale = studentsByLocaleOf(fannedSupports);
  if (args.applyTranslations && Object.keys(studentsByLocale).length > 0)
    await args
      .applyTranslations(studentsByLocale, wantsReadAloud)
      .catch((err: unknown) => {
        console.error('[subLaunch] translations were not carried', {
          sessionId: args.sessionId,
          error: err instanceof Error ? err.message : String(err),
        });
      });
  if (wantsReadAloud) await deps.prepareReadAloud(args.sessionId, args.hostUid);
  return { carried };
}

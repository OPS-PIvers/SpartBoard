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

export const ROSTER_SUPPORTS_KEY_ID = 'roster_supports';
const MAX_ROSTER_SUPPORT_KEY = 200;

export interface RosterStandingSupport {
  sid: string;
  rosterId: string;
  classId: string;
  override: { readAloud?: boolean; language?: string };
}

function standingFields(
  raw: unknown
): RosterStandingSupport['override'] | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const out: RosterStandingSupport['override'] = {};
  if (typeof r.readAloud === 'boolean') out.readAloud = r.readAloud;
  if (
    typeof r.language === 'string' &&
    r.language.length > 0 &&
    r.language.length <= 35
  )
    out.language = r.language;
  return Object.keys(out).length > 0 ? out : null;
}

export function rosterStandingSupportsOf(
  data: unknown,
  classIdByRosterId: ReadonlyMap<string, string>
): RosterStandingSupport[] {
  if (!data || typeof data !== 'object') return [];
  const byRosterId = (data as { byRosterId?: unknown }).byRosterId;
  if (!byRosterId || typeof byRosterId !== 'object') return [];
  const out: RosterStandingSupport[] = [];
  for (const [rosterId, students] of Object.entries(
    byRosterId as Record<string, unknown>
  )) {
    const classId = classIdByRosterId.get(rosterId);
    if (!classId || !students || typeof students !== 'object') continue;
    for (const [sid, raw] of Object.entries(
      students as Record<string, unknown>
    )) {
      if (sid.length === 0 || sid.length > MAX_ROSTER_SUPPORT_KEY) continue;
      const override = standingFields(raw);
      if (override) out.push({ sid, rosterId, classId, override });
    }
  }
  return out;
}

export async function loadRosterStandingSupports(
  db: admin.firestore.Firestore,
  hostUid: string,
  shareId: string,
  rosterIds: readonly string[],
  classIds: readonly string[]
): Promise<RosterStandingSupport[]> {
  const launched = new Set(classIds);
  const [keySnap, ...rosterSnaps] = await Promise.all([
    db
      .doc(`shared_collections/${shareId}/keys/${ROSTER_SUPPORTS_KEY_ID}`)
      .get(),
    ...rosterIds.map((id) => db.doc(`users/${hostUid}/rosters/${id}`).get()),
  ]);
  if (!keySnap.exists) return [];
  const classIdByRosterId = new Map<string, string>();
  rosterSnaps.forEach((snap, i) => {
    const data = snap.data();
    const classId: unknown = data?.classlinkClassId ?? data?.testClassId;
    if (typeof classId === 'string' && launched.has(classId))
      classIdByRosterId.set(rosterIds[i], classId);
  });
  return rosterStandingSupportsOf(keySnap.data(), classIdByRosterId);
}

const pairOf = (sid: string, classId: string) => `${sid}\u0000${classId}`;

async function liveRosterSupports(
  hostUid: string,
  fromRosters: readonly RosterStandingSupport[],
  isLive: ClassLive
): Promise<RosterStandingSupport[]> {
  const keep = await Promise.all(
    fromRosters.map((s) =>
      isLive({
        teacherUid: hostUid,
        rosterId: s.rosterId,
        classlinkClassId: s.classId,
        studentSourcedId: s.sid,
      })
    )
  );
  return fromRosters.filter((_, i) => keep[i]);
}

async function liveGrantPairs(
  inLaunch: SupportStaffGrant[],
  isLive: ClassLive
): Promise<{ sid: string; classId: string }[]> {
  if (inLaunch.length === 0) return [];
  const { liveOnly } = await import('./supportStaff/accommodations');
  const pairs = new Map<string, { sid: string; classId: string }>();
  for (const g of await withinLiveCheckBudget(liveOnly(inLaunch, isLive))) {
    const pair = pairOf(g.studentSourcedId, g.classlinkClassId);
    if (!pairs.has(pair))
      pairs.set(pair, { sid: g.studentSourcedId, classId: g.classlinkClassId });
  }
  return [...pairs.values()];
}

function withRosterFile(
  merged: Record<string, unknown>,
  cls: SupportAccommodationsDoc | null | undefined,
  file: RosterStandingSupport | undefined
): Record<string, unknown> {
  if (!file || cls?.carriedIn) return merged;
  const out = { ...merged };
  for (const [key, value] of Object.entries(file.override)) {
    if (!cls?.changes?.[key as keyof SupportAccommodationsDoc['changes']])
      out[key] = value;
  }
  return out;
}

export async function loadCarriedSupports(
  db: admin.firestore.Firestore,
  hostUid: string,
  classIds: readonly string[],
  rosterIds: readonly string[],
  now: number,
  readAloudOn: boolean,
  isLive: ClassLive,
  fromRosters: readonly RosterStandingSupport[] = []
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
  const inRosters = fromRosters.filter(
    (s) => classes.has(s.classId) && rosters.has(s.rosterId)
  );
  if (inLaunch.length === 0 && inRosters.length === 0) return [];
  const [list, liveFile] = await Promise.all([
    liveGrantPairs(inLaunch, isLive),
    inRosters.length === 0
      ? Promise.resolve([])
      : withinLiveCheckBudget(liveRosterSupports(hostUid, inRosters, isLive)),
  ]);
  if (list.length === 0 && liveFile.length === 0) return [];
  const { readAccommodationsDoc, refForStudentKey } =
    await import('./supportStaff/accommodations');
  const fileByPair = new Map<string, RosterStandingSupport>();
  for (const s of liveFile) {
    const pair = pairOf(s.sid, s.classId);
    if (!fileByPair.has(pair)) fileByPair.set(pair, s);
  }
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
  const handledPairs = new Set<string>();
  const out: CarriedSupport[] = [];
  for (const p of list) {
    const pair = pairOf(p.sid, p.classId);
    handledPairs.add(pair);
    if (seen.has(p.sid)) continue;
    const cls = sets.get(supportAccommodationsId(p.sid, p.classId));
    const merged = withRosterFile(
      mergeSupportAccommodations(
        sets.get(supportAccommodationsId(p.sid, null)),
        cls
      ),
      cls,
      fileByPair.get(pair)
    );
    const override = carriedOverride(merged, readAloudOn);
    if (!override) continue;
    seen.add(p.sid);
    out.push({ ref: refForStudentKey(p.sid), classId: p.classId, override });
  }
  for (const [pair, s] of fileByPair) {
    if (handledPairs.has(pair) || seen.has(s.sid)) continue;
    const override = carriedOverride(s.override, readAloudOn);
    if (!override) continue;
    seen.add(s.sid);
    out.push({ ref: refForStudentKey(s.sid), classId: s.classId, override });
  }
  return out;
}

export interface CarryQuizSupportsArgs {
  hostUid: string;
  sessionId: string;
  shareId?: string;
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
  const fromRosters = args.shareId
    ? await loadRosterStandingSupports(
        db,
        args.hostUid,
        args.shareId,
        args.rosterIds,
        args.classIds
      ).catch((err: unknown) => {
        console.error('[subLaunch] class list supports were not read', {
          sessionId: args.sessionId,
          error: err instanceof Error ? err.message : String(err),
        });
        return [];
      })
    : [];
  const supports = await loadCarriedSupports(
    db,
    args.hostUid,
    args.classIds,
    args.rosterIds,
    args.now,
    args.readAloudOn,
    deps.isLive,
    fromRosters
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

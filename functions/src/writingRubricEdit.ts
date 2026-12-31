import { HttpsError } from 'firebase-functions/v2/https';
import {
  FieldValue,
  type DocumentReference,
  type Firestore,
} from 'firebase-admin/firestore';
import { rescoreWritingResponse, WRITING_RESPONSES } from './writingResponses';
import {
  rubricExamplesByCriterion,
  stripRubricExamples,
} from './shared/rubricExamples';
import type { RescoreRubric } from './shared/rubricRescore';

type Data = Record<string, unknown>;

const TEXT_MAX = 5_000;
const LEVELS_MIN = 2;
const LEVELS_MAX = 6;
const POINTS_MAX = 1_000;
const RUBRIC_MAX_BYTES = 200_000;
const RESCORE_BATCH = 20;

const isObj = (v: unknown): v is Data => typeof v === 'object' && v !== null;
const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);
const isText = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= TEXT_MAX;

export interface EditedLevel {
  id: string;
  label: string;
  points: number;
  description?: string;
}

export interface EditedCriterion {
  id: string;
  name: string;
  description?: string;
  levels: EditedLevel[];
  guide?: { examples?: string[] };
}

export interface EditedRubric {
  id: string;
  title: string;
  description?: string;
  criteria: EditedCriterion[];
  totalPoints?: number;
  scale?: number[];
  createdAt: number;
  updatedAt: number;
}

export function savedRubricOf(raw: unknown): RescoreRubric | null {
  if (!isObj(raw) || !Array.isArray(raw.criteria)) return null;
  const criteria: RescoreRubric['criteria'] = [];
  for (const c of raw.criteria) {
    if (!isObj(c) || typeof c.id !== 'string' || !Array.isArray(c.levels))
      return null;
    const levels: RescoreRubric['criteria'][number]['levels'] = [];
    for (const l of c.levels) {
      if (!isObj(l) || typeof l.id !== 'string' || !isNum(l.points))
        return null;
      levels.push({ id: l.id, points: l.points });
    }
    criteria.push({ id: c.id, levels });
  }
  return {
    criteria,
    ...(isNum(raw.totalPoints) ? { totalPoints: raw.totalPoints } : {}),
    ...(Array.isArray(raw.scale) && raw.scale.every(isNum)
      ? { scale: raw.scale }
      : {}),
  };
}

const bad = (): never => {
  throw new HttpsError('invalid-argument', 'rubric is invalid.');
};

function editedLevel(raw: unknown): EditedLevel {
  if (
    !isObj(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    !isText(raw.label) ||
    !isNum(raw.points) ||
    raw.points < 0 ||
    raw.points > POINTS_MAX
  )
    return bad();
  if (raw.description !== undefined && !isText(raw.description)) return bad();
  return {
    id: raw.id,
    label: raw.label,
    points: raw.points,
    ...(typeof raw.description === 'string' && raw.description
      ? { description: raw.description }
      : {}),
  };
}

function editedCriterion(raw: unknown): EditedCriterion {
  if (
    !isObj(raw) ||
    typeof raw.id !== 'string' ||
    !isText(raw.name) ||
    !Array.isArray(raw.levels) ||
    raw.levels.length < LEVELS_MIN ||
    raw.levels.length > LEVELS_MAX
  )
    return bad();
  if (raw.description !== undefined && !isText(raw.description)) return bad();
  const levels = raw.levels.map(editedLevel);
  if (new Set(levels.map((l) => l.id)).size !== levels.length) return bad();
  const examples =
    isObj(raw.guide) && Array.isArray(raw.guide.examples)
      ? raw.guide.examples.filter(isText)
      : null;
  return {
    id: raw.id,
    name: raw.name,
    ...(typeof raw.description === 'string' && raw.description
      ? { description: raw.description }
      : {}),
    levels,
    ...(raw.guide !== undefined ? { guide: examples ? { examples } : {} } : {}),
  };
}

export function editedWritingRubric(
  raw: unknown,
  saved: Data,
  now: number
): EditedRubric {
  if (!isObj(raw) || !Array.isArray(raw.criteria)) return bad();
  const savedCriteria = Array.isArray(saved.criteria) ? saved.criteria : [];
  const savedIds = savedCriteria.map((c) =>
    isObj(c) && typeof c.id === 'string' ? c.id : ''
  );
  const criteria = raw.criteria.map(editedCriterion);
  const ids = criteria.map((c) => c.id);
  if (
    ids.length !== savedIds.length ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) => savedIds.includes(id))
  )
    throw new HttpsError(
      'invalid-argument',
      'An edited rubric keeps the same categories.'
    );
  if (!isText(raw.title)) return bad();
  if (raw.description !== undefined && !isText(raw.description)) return bad();
  const totalPoints = raw.totalPoints;
  if (
    totalPoints !== undefined &&
    !(
      isNum(totalPoints) &&
      Number.isInteger(totalPoints) &&
      totalPoints >= 1 &&
      totalPoints <= POINTS_MAX * 100
    )
  )
    return bad();
  const scale = raw.scale;
  if (
    scale !== undefined &&
    !(
      Array.isArray(scale) &&
      scale.length <= POINTS_MAX * LEVELS_MAX + 1 &&
      scale.every((p) => isNum(p) && p >= 0 && p <= 100)
    )
  )
    return bad();
  const rubric: EditedRubric = {
    id: typeof saved.id === 'string' ? saved.id : '',
    title: raw.title,
    ...(typeof raw.description === 'string' && raw.description
      ? { description: raw.description }
      : {}),
    criteria,
    ...(isNum(totalPoints) ? { totalPoints } : {}),
    ...(Array.isArray(scale) && scale.every(isNum) ? { scale } : {}),
    createdAt: isNum(saved.createdAt) ? saved.createdAt : now,
    updatedAt: now,
  };
  if (Buffer.byteLength(JSON.stringify(rubric), 'utf8') > RUBRIC_MAX_BYTES)
    throw new HttpsError('invalid-argument', 'rubric is too long.');
  return rubric;
}

function examplesAfterEdit(
  edited: EditedRubric,
  saved: unknown
): Record<string, string[]> {
  const sent = rubricExamplesByCriterion(edited);
  const kept = isObj(saved) ? saved : {};
  const out: Record<string, string[]> = {};
  for (const c of edited.criteria) {
    if (!c.guide) continue;
    const old = kept[c.id];
    const next = c.guide.examples
      ? sent[c.id]
      : Array.isArray(old)
        ? old.filter(isText)
        : undefined;
    if (next?.length) out[c.id] = next;
  }
  return out;
}

const PENDING_FIELD = 'rubricRescorePending';
const PENDING_MAX = 10;

const pointsKey = (r: RescoreRubric): string =>
  JSON.stringify([
    r.totalPoints ?? null,
    r.scale ?? null,
    r.criteria.map((c) => [c.id, c.levels.map((l) => [l.id, l.points])]),
  ]);

export function pendingRubricsOf(raw: unknown): RescoreRubric[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(savedRubricOf)
    .filter((r): r is RescoreRubric => r !== null)
    .slice(-PENDING_MAX);
}

const sameList = (a: RescoreRubric[], b: RescoreRubric[]): boolean =>
  a.length === b.length && a.every((r, i) => pointsKey(r) === pointsKey(b[i]));

const withRubric = (
  list: RescoreRubric[],
  added: RescoreRubric[]
): RescoreRubric[] => {
  const out: RescoreRubric[] = [];
  for (const r of [...list, ...added])
    if (!out.some((o) => pointsKey(o) === pointsKey(r))) out.push(r);
  return out.slice(-PENDING_MAX);
};

export async function editWritingRubric(
  db: Firestore,
  refs: { session: DocumentReference; record: DocumentReference },
  callerUid: string,
  raw: unknown,
  now: number
): Promise<{ updated: true; rubricSaved: true; scoresFailed: number }> {
  const { before, after } = await db.runTransaction(async (tx) => {
    const [snap, recordSnap] = await Promise.all([
      tx.get(refs.session),
      tx.get(refs.record),
    ]);
    if (!snap.exists)
      throw new HttpsError('not-found', 'Assignment not found.');
    const session: Data = snap.data() ?? {};
    if (session.teacherUid !== callerUid)
      throw new HttpsError('permission-denied', 'Not your assignment.');
    const grading = isObj(session.grading) ? session.grading : {};
    const saved = grading.rubricSnapshot;
    const savedRubric = savedRubricOf(saved);
    if (grading.mode !== 'rubric' || !isObj(saved) || !savedRubric)
      throw new HttpsError(
        'failed-precondition',
        'This assignment has no rubric.'
      );
    const edited = editedWritingRubric(raw, saved, now);
    const before = withRubric(pendingRubricsOf(session[PENDING_FIELD]), [
      savedRubric,
    ]);
    tx.update(refs.session, {
      grading: { ...grading, rubricSnapshot: stripRubricExamples(edited) },
      [PENDING_FIELD]: before,
      rubricRefreshedAt: now,
      updatedAt: now,
    });
    const savedExamples: unknown = recordSnap.data()?.rubricExamples;
    const examples = examplesAfterEdit(edited, savedExamples);
    const hasExamples = Object.keys(examples).length > 0;
    if (recordSnap.exists && (hasExamples || savedExamples !== undefined))
      tx.update(refs.record, {
        rubricExamples: hasExamples ? examples : FieldValue.delete(),
        updatedAt: now,
      });
    return { before, after: edited };
  });
  const responses = await refs.session.collection(WRITING_RESPONSES).get();
  let scoresFailed = 0;
  for (let i = 0; i < responses.docs.length; i += RESCORE_BATCH) {
    const results = await Promise.allSettled(
      responses.docs
        .slice(i, i + RESCORE_BATCH)
        .map((d) =>
          rescoreWritingResponse(
            db,
            refs.session.id,
            d.id,
            { before, after },
            now
          )
        )
    );
    scoresFailed += results.filter((r) => r.status === 'rejected').length;
  }
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(refs.session);
    if (!snap.exists) return;
    const pending = pendingRubricsOf(snap.data()?.[PENDING_FIELD]);
    const handled = new Set(before.map(pointsKey));
    const next =
      scoresFailed > 0
        ? withRubric(pending, before)
        : pending.filter((r) => !handled.has(pointsKey(r)));
    if (sameList(next, pending)) return;
    tx.update(refs.session, {
      [PENDING_FIELD]: next.length > 0 ? next : FieldValue.delete(),
    });
  });
  return { updated: true, rubricSaved: true, scoresFailed };
}

/**
 * Grade doc backfill (docs/plans/shipped/GRADEBOOK.md D37, AB-581).
 *
 * Copies the grade fields on every submitted quiz, video activity and guided
 * learning response into its `grades/{responseKey}` doc, built the way the
 * live writers build it (quizGradeDoc in functions/src/quizGradeDocs.ts,
 * vaGradeDoc in utils/videoActivityGradeDocs.ts, glGradeDoc in
 * utils/guidedLearningGradeDocs.ts) and stamped with quizGradeStamp, so the
 * readers' freshness check accepts it. scripts/backfill-grade-docs.test.ts
 * keeps these builders equal to the writers'.
 *
 * Every submitted response is rebuilt from the response, even when its grade
 * doc looks fresh: a quiz grade doc written before AB-617 can hold a stale
 * score at the same attempt. A doc that already matches and passes the
 * freshness check is left alone, so a second run writes nothing.
 *
 * Usage:
 *   node scripts/backfill-grade-docs.mjs --project dev            # dry run
 *   node scripts/backfill-grade-docs.mjs --project dev --apply    # write
 *   node scripts/backfill-grade-docs.mjs --project dev --kind quiz --after <sessionId>
 *   scripts/cloud-run.sh scripts/backfill-grade-docs.mjs          # dev, cloud session
 *   CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-grade-docs.mjs
 *
 * Resumable: each page of sessions logs the `--kind <kind> --after <id>` to
 * resume from. Writes carry a precondition on the grade doc as it was read,
 * so a teacher grading during the run wins and the response is counted as
 * changed meanwhile.
 *
 * Credentials: dev uses `gcloud auth application-default login`; prod uses
 * FIREBASE_SERVICE_ACCOUNT (JSON) or scripts/service-account-key.json.
 */

import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { FieldPath, FieldValue, getFirestore } from 'firebase-admin/firestore';
import { existsSync, readFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import {
  quizGradeApplies,
  quizGradeStamp,
} from '../functions/src/shared/readQuizGrade.ts';

const PROJECTS = { dev: 'spartboard-dev', prod: 'spartboard' };
const SESSION_PAGE = 100;
const GRADES = 'grades';
const RESPONSES = 'responses';

const isRecord = (v) =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const millis = (v) =>
  isRecord(v) && typeof v.toMillis === 'function'
    ? finite(v.toMillis())
    : finite(v);

const showsResponses = (visibility) =>
  visibility === 'score-and-responses' ||
  visibility === 'score-responses-and-answers';

export function gradeShowsResponses(status, resultsOverride, visibility, now) {
  if (status !== 'completed') return false;
  const override =
    isRecord(resultsOverride) &&
    !(
      typeof resultsOverride.expiresAt === 'number' &&
      resultsOverride.expiresAt <= now
    )
      ? resultsOverride
      : null;
  if (override?.mode === 'hidden') return false;
  return (
    showsResponses(visibility) ||
    (override?.mode === 'shown' && showsResponses(override.visibility))
  );
}

function quizVerdicts(answers) {
  if (!Array.isArray(answers)) return null;
  const out = {};
  for (const a of answers)
    if (
      isRecord(a) &&
      typeof a.questionId === 'string' &&
      typeof a.answer === 'string' &&
      typeof a.isCorrect === 'boolean'
    )
      out[a.questionId] = a.isCorrect;
  return Object.keys(out).length > 0 ? out : null;
}

/** functions/src/quizGradeDocs.ts quizGradeDoc, for submitted responses only. */
export function quizBackfillDoc(response, classVisibility, now) {
  if (response.status !== 'completed') return null;
  const shows = gradeShowsResponses(
    response.status,
    response.resultsOverride,
    classVisibility,
    now
  );
  const isCorrect = shows ? quizVerdicts(response.answers) : null;
  const grading =
    shows &&
    isRecord(response.grading) &&
    Object.keys(response.grading).length > 0
      ? response.grading
      : null;
  const attempt = response.completedAttempts;
  return {
    ...(typeof response.score === 'number' ? { score: response.score } : {}),
    ...(response.scorePoints ? { scorePoints: response.scorePoints } : {}),
    ...(isCorrect ? { isCorrect } : {}),
    ...(grading ? { grading } : {}),
    attempt: typeof attempt === 'number' ? attempt : 0,
    updatedAt: quizGradeStamp(response, now),
  };
}

function currentShortAnswerGrading(response) {
  const grading = response.grading;
  if (!isRecord(grading)) return undefined;
  const answers = Array.isArray(response.answers) ? response.answers : [];
  const kept = Object.entries(grading).filter(
    ([questionId, grade]) =>
      grade?.answeredAt === undefined ||
      answers.some(
        (a) => a?.questionId === questionId && a.answeredAt === grade.answeredAt
      )
  );
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/** utils/videoActivityGradeDocs.ts vaGradeDoc as restoreVaResults calls it, for submitted responses only. */
export function vaBackfillDoc(response, classVisibility, now) {
  if (response.completedAt == null) return null;
  const shows = gradeShowsResponses(
    'completed',
    response.resultsOverride,
    classVisibility,
    now
  );
  const verdicts = {};
  if (shows) {
    const seen = new Set();
    for (const a of Array.isArray(response.answers) ? response.answers : []) {
      if (!isRecord(a) || seen.has(a.questionId)) continue;
      seen.add(a.questionId);
      if (typeof a.isCorrect === 'boolean')
        verdicts[a.questionId] = a.isCorrect;
    }
  }
  const grading = shows ? currentShortAnswerGrading(response) : undefined;
  return {
    ...(typeof response.score === 'number' ? { score: response.score } : {}),
    ...(Object.keys(verdicts).length > 0 ? { isCorrect: verdicts } : {}),
    ...(grading ? { grading } : {}),
    ...(response.verdictsWithheld === true ? { verdictsWithheld: true } : {}),
    attempt: response.completedAttempts ?? 0,
    updatedAt: quizGradeStamp({ submittedAt: response.completedAt }, now),
  };
}

/** functions/src/shared/readGuidedLearningGrade.ts glSubmittedAt. */
export function glSubmittedAt(response) {
  const completedAt = millis(response.completedAt);
  if (completedAt === null) return null;
  const turnedInAt = isRecord(response.turnIn)
    ? millis(response.turnIn.at)
    : null;
  return Math.max(completedAt, turnedInAt ?? completedAt);
}

/** utils/guidedLearningGradeDocs.ts glGradeDoc, for scored, submitted responses only. */
export function glBackfillDoc(response, now) {
  const score = finite(response.score);
  if (score === null || glSubmittedAt(response) === null) return null;
  return {
    score,
    attempt: 0,
    updatedAt: quizGradeStamp({ submittedAt: glSubmittedAt(response) }, now),
  };
}

function submissionOf(kind, response) {
  if (kind === 'quiz') return response;
  if (kind === 'video-activity')
    return {
      status: 'completed',
      completedAttempts: response.completedAttempts,
      submittedAt: millis(response.completedAt) ?? response.completedAt,
    };
  return { status: 'completed', submittedAt: glSubmittedAt(response) };
}

export const KINDS = {
  quiz: {
    collection: 'quiz_sessions',
    build: (response, session, now) =>
      quizBackfillDoc(response, session.scoreVisibility, now),
  },
  'video-activity': {
    collection: 'video_activity_sessions',
    build: (response, session, now) =>
      vaBackfillDoc(response, session.scoreVisibility ?? 'none', now),
  },
  'guided-learning': {
    collection: 'guided_learning_sessions',
    build: (response, _session, now) => glBackfillDoc(response, now),
  },
};

function sameValue(a, b) {
  if (a === b) return true;
  if (isRecord(a) && typeof a.toMillis === 'function')
    return isRecord(b) && millis(a) === millis(b);
  if (Array.isArray(a))
    return (
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => sameValue(v, b[i]))
    );
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && sameValue(a[k], b[k]))
  );
}

export function sameGrade(existing, next) {
  if (!isRecord(existing)) return false;
  const { updatedAt: _a, ...left } = existing;
  const { updatedAt: _b, ...right } = next;
  return sameValue(left, right);
}

/** What one session needs: a write per submitted response whose grade doc is missing, different or stale. */
export function planSession(kind, session, responses, grades, now) {
  const plan = { writes: [], same: 0, notSubmitted: 0 };
  for (const r of responses) {
    const next = KINDS[kind].build(r.data, session, now);
    if (!next) {
      plan.notSubmitted++;
      continue;
    }
    const existing = grades.get(r.id);
    const current = existing?.data;
    if (
      current &&
      sameGrade(current, next) &&
      quizGradeApplies(submissionOf(kind, r.data), current)
    ) {
      plan.same++;
      continue;
    }
    plan.writes.push({
      id: r.id,
      data: next,
      existing: existing ?? null,
    });
  }
  return plan;
}

const CHANGED_MEANWHILE = new Set([5, 6, 9]);
const MAX_ATTEMPTS = 5;
const MAX_WRITES_PER_SECOND = 50;

export const retryWrite = (err) =>
  !CHANGED_MEANWHILE.has(err?.code) &&
  (err?.failedAttempts ?? 0) < MAX_ATTEMPTS;

function replacement(existing, next) {
  const removed = Object.keys(existing.data).filter((k) => !(k in next));
  return {
    ...next,
    ...Object.fromEntries(removed.map((k) => [k, FieldValue.delete()])),
  };
}

export function emptyTotals() {
  return {
    sessions: 0,
    responses: 0,
    notSubmitted: 0,
    same: 0,
    create: 0,
    replace: 0,
    wrote: 0,
    changedMeanwhile: 0,
    failed: 0,
  };
}

async function writePlan(db, sessionRef, writes, totals, log) {
  const writer = db.bulkWriter({
    throttling: {
      initialOpsPerSecond: MAX_WRITES_PER_SECOND,
      maxOpsPerSecond: MAX_WRITES_PER_SECOND,
    },
  });
  writer.onWriteError(retryWrite);
  const pending = writes.map((w) => {
    const ref = sessionRef.collection(GRADES).doc(w.id);
    const op = w.existing
      ? writer.update(ref, replacement(w.existing, w.data), {
          lastUpdateTime: w.existing.updateTime,
        })
      : writer.create(ref, w.data);
    return op.then(
      () => {
        totals.wrote++;
      },
      (err) => {
        if (CHANGED_MEANWHILE.has(err?.code)) totals.changedMeanwhile++;
        else {
          totals.failed++;
          log(`  ${ref.path}: ${err?.message ?? err}`);
        }
      }
    );
  });
  await writer.close();
  await Promise.all(pending);
}

/** Walks the sessions of each kind in id order; with apply, writes what planSession finds. */
export async function runBackfill(db, opts) {
  const {
    apply = false,
    kinds = Object.keys(KINDS),
    after = null,
    now = () => Date.now(),
    log = console.log,
    pageSize = SESSION_PAGE,
  } = opts ?? {};
  /** @type {Record<string, ReturnType<typeof emptyTotals>>} */
  const byKind = {};
  for (const kind of kinds) {
    const totals = emptyTotals();
    byKind[kind] = totals;
    let cursor = after;
    for (;;) {
      let query = db
        .collection(KINDS[kind].collection)
        .orderBy(FieldPath.documentId())
        .select('scoreVisibility')
        .limit(pageSize);
      if (cursor) query = query.startAfter(cursor);
      const page = await query.get();
      if (page.empty) break;
      for (const s of page.docs) {
        const [responseSnap, gradeSnap] = await Promise.all([
          s.ref.collection(RESPONSES).get(),
          s.ref.collection(GRADES).get(),
        ]);
        const grades = new Map(
          gradeSnap.docs.map((g) => [
            g.id,
            { data: g.data(), updateTime: g.updateTime },
          ])
        );
        const responses = responseSnap.docs.map((r) => ({
          id: r.id,
          data: r.data(),
        }));
        const plan = planSession(kind, s.data(), responses, grades, now());
        totals.sessions++;
        totals.responses += responses.length;
        totals.notSubmitted += plan.notSubmitted;
        totals.same += plan.same;
        for (const w of plan.writes)
          w.existing ? totals.replace++ : totals.create++;
        if (apply && plan.writes.length > 0)
          await writePlan(db, s.ref, plan.writes, totals, log);
      }
      cursor = page.docs[page.docs.length - 1].id;
      log(
        `  ${kind}: ${totals.sessions} sessions so far; resume with --kind ${kind} --after ${cursor}`
      );
      if (page.docs.length < pageSize) break;
    }
    log(
      `${kind}: ${totals.responses} responses in ${totals.sessions} sessions. ` +
        `${totals.create} new grade docs, ${totals.replace} replaced, ` +
        `${totals.same} already right, ${totals.notSubmitted} not submitted.` +
        (apply
          ? ` Wrote ${totals.wrote}; ${totals.changedMeanwhile} changed meanwhile; ${totals.failed} failed.`
          : '')
    );
  }
  return byKind;
}

export function parseArgs(argv, env = {}) {
  /** @type {{ apply: boolean, project: string | null, kind: string | null, after: string | null, projectId: string | null }} */
  const args = {
    apply: false,
    project: null,
    kind: null,
    after: null,
    projectId: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--project') args.project = argv[++i] ?? null;
    else if (a === '--kind') args.kind = argv[++i] ?? null;
    else if (a === '--after') args.after = argv[++i] ?? null;
    else throw new Error(`Unknown argument ${a}.`);
  }
  const fromFlag = args.project
    ? (PROJECTS[args.project] ?? args.project)
    : null;
  const cloudRun = cloudRunProject(env);
  if (fromFlag && cloudRun && fromFlag !== cloudRun)
    throw new Error(
      `--project ${fromFlag} does not match cloud-run's ${cloudRun}.`
    );
  args.projectId = fromFlag ?? cloudRun;
  if (!args.projectId) throw new Error('Pass --project dev|prod.');
  if (args.kind && !KINDS[args.kind])
    throw new Error(
      `Unknown --kind ${args.kind}; use ${Object.keys(KINDS).join(', ')}.`
    );
  if (args.after && !args.kind) throw new Error('--after needs --kind.');
  return args;
}

function cloudRunProject(env) {
  try {
    const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT ?? '');
    return account?.type === 'cloud-proxy'
      ? (env.GOOGLE_CLOUD_PROJECT ?? null)
      : null;
  } catch {
    return null;
  }
}

function credential(projectId) {
  if (process.env.FIREBASE_SERVICE_ACCOUNT)
    return cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT));
  const keyPath = join(
    dirname(fileURLToPath(import.meta.url)),
    'service-account-key.json'
  );
  if (projectId === 'spartboard' && existsSync(keyPath))
    return cert(JSON.parse(readFileSync(keyPath, 'utf8')));
  return applicationDefault();
}

export function exitCode(byKind, apply) {
  const failed = Object.values(byKind).reduce((n, t) => n + t.failed, 0);
  return apply && failed > 0 ? 1 : 0;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2), process.env);
  } catch (err) {
    console.error(err.message);
    console.error(
      'Usage: node scripts/backfill-grade-docs.mjs --project dev|prod [--apply] [--kind quiz|video-activity|guided-learning [--after <sessionId>]]'
    );
    process.exit(1);
  }
  initializeApp({
    credential: credential(args.projectId),
    projectId: args.projectId,
  });
  const db = getFirestore();
  console.log(
    `${args.projectId}: ${args.apply ? 'writing' : 'dry run, nothing written'}.`
  );
  const byKind = await runBackfill(db, {
    apply: args.apply,
    kinds: args.kind ? [args.kind] : Object.keys(KINDS),
    after: args.after,
  });
  if (!args.apply) {
    console.log('Dry run: nothing changed. Re-run with --apply to write.');
    return;
  }
  if (exitCode(byKind, args.apply) !== 0) {
    console.log('Some writes failed; fix them and re-run.');
    process.exit(1);
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

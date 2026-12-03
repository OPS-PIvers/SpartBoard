// One-off (security): move scoring-guide example responses off Writing sessions made before assignWritingV1 stopped copying them; dry run unless --apply.

import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join, resolve } from 'path';

const isObj = (v) => typeof v === 'object' && v !== null;

/** What one session needs: the stripped rubric and the examples for the record; null when it holds no examples. */
export function planSession(session) {
  const grading = session?.grading;
  const rubric = isObj(grading) ? grading.rubricSnapshot : null;
  if (
    grading?.mode !== 'rubric' ||
    !isObj(rubric) ||
    !Array.isArray(rubric.criteria)
  )
    return null;
  if (!rubric.criteria.some((c) => isObj(c?.guide) && 'examples' in c.guide))
    return null;
  const examples = {};
  for (const c of rubric.criteria) {
    const list = Array.isArray(c?.guide?.examples) ? c.guide.examples : [];
    const kept = list
      .filter((e) => typeof e === 'string')
      .map((e) => e.trim())
      .filter(Boolean);
    if (typeof c?.id === 'string' && kept.length > 0) examples[c.id] = kept;
  }
  return {
    rubric: {
      ...rubric,
      criteria: rubric.criteria.map((c) =>
        isObj(c) && c.guide !== undefined ? { ...c, guide: {} } : c
      ),
    },
    examples,
  };
}

/** True when every example the session holds is still in the library item, so stripping a record-less session loses nothing. */
export function libraryKeepsExamples(examples, item) {
  const rubric = item?.grading?.rubricSnapshot;
  const criteria = Array.isArray(rubric?.criteria) ? rubric.criteria : [];
  return Object.entries(examples).every(([id, list]) => {
    const row = criteria.find((c) => isObj(c) && c.id === id);
    const kept = Array.isArray(row?.guide?.examples)
      ? row.guide.examples
          .filter((e) => typeof e === 'string')
          .map((e) => e.trim())
      : [];
    return list.every((e) => kept.includes(e));
  });
}

const PROJECTS = { dev: 'spartboard-dev', prod: 'spartboard' };

/** The project id for --project (dev|prod aliases); throws when GOOGLE_CLOUD_PROJECT names a different one. */
export function resolveProject(arg, envProject) {
  if (!arg) return null;
  const project = PROJECTS[arg] ?? arg;
  if (envProject && envProject !== project)
    throw new Error(
      `--project ${project} disagrees with GOOGLE_CLOUD_PROJECT=${envProject}; refusing to run.`
    );
  return project;
}

function parseArgs(argv) {
  const args = { apply: false, project: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--project') args.project = argv[++i] ?? null;
    else if (a === '--help' || a === '-h') args.help = true;
  }
  return args;
}

function credential(project) {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    return cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT));
  }
  if (project === 'spartboard') {
    const keyPath = join(
      dirname(fileURLToPath(import.meta.url)),
      'service-account-key.json'
    );
    try {
      return cert(JSON.parse(readFileSync(keyPath, 'utf8')));
    } catch {
      // Fall through to ADC.
    }
  }
  return applicationDefault();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.project) {
    console.log(
      'Usage: node scripts/backfill-writing-rubric-examples.mjs --project dev|prod|<id> [--apply]'
    );
    process.exit(args.help ? 0 : 1);
  }
  args.project = resolveProject(args.project, process.env.GOOGLE_CLOUD_PROJECT);

  initializeApp({
    credential: credential(args.project),
    projectId: args.project,
  });
  const db = getFirestore();

  const snap = await db
    .collection('writing_assignment_sessions')
    .where('grading.mode', '==', 'rubric')
    .get();
  const plans = [];
  for (const d of snap.docs) {
    const plan = planSession(d.data());
    if (!plan) continue;
    const teacherUid = d.get('teacherUid');
    const recordRef =
      typeof teacherUid === 'string' && teacherUid
        ? db
            .collection('users')
            .doc(teacherUid)
            .collection('writing_assignment_records')
            .doc(d.id)
        : null;
    const record = recordRef ? await recordRef.get() : null;
    let skip = null;
    if (!record?.exists && Object.keys(plan.examples).length > 0) {
      // No record to hold the examples: strip only if the library item still has them.
      const itemId = d.get('itemId');
      const item =
        typeof teacherUid === 'string' &&
        teacherUid &&
        typeof itemId === 'string' &&
        itemId
          ? await db
              .collection('users')
              .doc(teacherUid)
              .collection('writing_assignments')
              .doc(itemId)
              .get()
          : null;
      if (!item?.exists || !libraryKeepsExamples(plan.examples, item.data()))
        skip =
          'no record and the library item lacks these examples: left as is';
    }
    plans.push({ ref: d.ref, recordRef, record, plan, skip });
  }

  console.log(
    `${args.project}: ${snap.size} rubric Writing sessions, ${plans.length} with example responses to move.`
  );
  for (const p of plans) {
    const rows = Object.keys(p.plan.examples).length;
    const where = p.skip
      ? `SKIPPED (${p.skip})`
      : p.record?.exists
        ? p.record.get('rubricExamples')
          ? 'record already has them'
          : `${rows} rows to the record`
        : 'no record: stripped only, the library item keeps the examples';
    console.log(`  ${p.ref.path}  ${where}`);
  }

  if (!args.apply) {
    console.log('Dry run: nothing changed. Re-run with --apply to apply.');
    return;
  }
  let wrote = 0;
  let failed = 0;
  for (const p of plans) {
    if (p.skip) continue;
    try {
      const batch = db.batch();
      if (
        p.record?.exists &&
        !p.record.get('rubricExamples') &&
        Object.keys(p.plan.examples).length > 0
      )
        batch.set(
          p.recordRef,
          { rubricExamples: p.plan.examples },
          { merge: true }
        );
      batch.update(p.ref, { 'grading.rubricSnapshot': p.plan.rubric });
      await batch.commit();
      wrote++;
    } catch (err) {
      failed++;
      console.error(`  ${p.ref.path}: ${err?.message ?? err}`);
    }
  }
  console.log(
    `Updated ${wrote} of ${plans.length} sessions; ${failed} failed.`
  );
  if (failed > 0) process.exit(1);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

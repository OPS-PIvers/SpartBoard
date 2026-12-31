/**
 * Web tour health backfill (docs/plans/shipped/WEB_TOUR_HEALTH_ALERTS.md H11).
 *
 * Writes `building_guided_learning_tours/{setId}/stats/health` for every
 * published web tour from the runs of its published version, with the counting
 * rule `tourRunCounter` uses (functions/src/shared/tour/webTourHealthRule.ts). Steps
 * already alerted for that version are kept. A tour whose summary is already
 * current is left alone, so a second run writes nothing.
 *
 * Usage:
 *   node scripts/backfill-web-tour-health.mjs --project dev            # dry run
 *   node scripts/backfill-web-tour-health.mjs --project dev --apply    # write
 *   scripts/cloud-run.sh scripts/backfill-web-tour-health.mjs --project dev
 *   CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/backfill-web-tour-health.mjs --project prod
 *
 * Credentials: dev uses `gcloud auth application-default login`; prod uses
 * FIREBASE_SERVICE_ACCOUNT (JSON) or scripts/service-account-key.json.
 */

import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { existsSync, readFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { isDeepStrictEqual } from 'util';
import {
  healthCountsOf,
  stepStateOf,
} from '../functions/src/shared/tour/webTourHealthRule.ts';

const PROJECTS = { dev: 'spartboard-dev', prod: 'spartboard' };
const TOURS = 'building_guided_learning_tours';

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

/** The summary to write, or null when the stored one already matches. */
export function planHealth(version, runs, stored) {
  const next = {
    ...healthCountsOf(runs, version),
    alerted:
      stored?.v === version && Array.isArray(stored.alerted)
        ? stored.alerted
        : [],
  };
  if (stored) {
    const { updatedAt: _updatedAt, ...kept } = stored;
    if (isDeepStrictEqual(kept, next)) return null;
  }
  return next;
}

/** Reads one published tour's summary and runs in a transaction, and writes the summary when `apply`. */
export async function backfillTour(db, tourRef, apply) {
  const healthRef = tourRef.collection('stats').doc('health');
  return db.runTransaction(
    async (tx) => {
      const [tour] = await tx.getAll(tourRef, { fieldMask: ['publishedAt'] });
      const version = tour.data()?.publishedAt;
      if (!Number.isInteger(version)) return null;
      const stored = (await tx.get(healthRef)).data();
      const runs = await tx.get(
        tourRef
          .collection('runs')
          .where('v', '==', version)
          .select('v', 'surface', 'done', 'misses', 'weak')
      );
      const next = planHealth(
        version,
        runs.docs.map((d) => d.data()),
        stored
      );
      if (next && apply) tx.set(healthRef, { ...next, updatedAt: Date.now() });
      return { next };
    },
    apply ? undefined : { readOnly: true }
  );
}

const failingSteps = (summary) =>
  Object.values(summary.steps).filter(
    (s) => stepStateOf(s.misses, s.weak) !== 'ok'
  ).length;

function credential(project) {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    return cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT));
  }
  const keyPath = join(
    dirname(fileURLToPath(import.meta.url)),
    'service-account-key.json'
  );
  if (project === 'spartboard' && existsSync(keyPath))
    return cert(JSON.parse(readFileSync(keyPath, 'utf8')));
  return applicationDefault();
}

async function main() {
  const argv = process.argv.slice(2);
  const apply = argv.includes('--apply');
  const at = argv.indexOf('--project');
  const project = resolveProject(
    at < 0 ? null : argv[at + 1],
    process.env.GOOGLE_CLOUD_PROJECT
  );
  const unknown = argv.filter(
    (a, i) => a !== '--apply' && a !== '--project' && i !== at + 1
  );
  if (!project || unknown.length > 0) {
    console.log(
      'Usage: node scripts/backfill-web-tour-health.mjs --project dev|prod|<id> [--apply]'
    );
    process.exit(1);
  }

  initializeApp({ credential: credential(project), projectId: project });
  const db = getFirestore();
  const tours = await db
    .collection(TOURS)
    .where('set.surface', '==', 'web')
    .select('publishedAt')
    .get();

  console.log(`${project}: ${tours.size} published web tours.`);
  let changed = 0;
  let failed = 0;
  for (const tour of tours.docs) {
    const path = `${tour.ref.path}/stats/health`;
    try {
      const result = await backfillTour(db, tour.ref, apply);
      if (!result) {
        console.log(`  ${path}  SKIPPED (no published version)`);
        continue;
      }
      if (!result.next) {
        console.log(`  ${path}  already current`);
        continue;
      }
      changed++;
      const { runs, done } = result.next;
      console.log(
        `  ${path}  ${apply ? 'written' : 'to write'}: ${runs} runs, ${done} finished, ${failingSteps(result.next)} failing steps`
      );
    } catch (err) {
      failed++;
      console.error(`  ${path}: ${err?.message ?? err}`);
    }
  }
  console.log(
    apply
      ? `Wrote ${changed} summaries; ${failed} failed.`
      : `Dry run: ${changed} summaries to write, nothing changed; ${failed} failed. Re-run with --apply to write.`
  );
  if (failed > 0) process.exit(1);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

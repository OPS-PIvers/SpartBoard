/**
 * One-off (AB-523, AB-533): stamps `orgId: 'orono'` on building Guided Learning
 * docs saved before districts, so the Orono list rules can be pinned to
 * `orgId == 'orono'`. Covers `building_guided_learning_index`,
 * `building_guided_learning` and `building_guided_learning_tours`.
 *
 * With --web-tours it covers `building_web_tours`, the tours' public links
 * (`admin_settings/tour_public_links/tours`) and `freshservice_articles`
 * instead (AB-922, AB-937).
 *
 * With --library-and-shares it covers `district_library`, `shared_boards` and
 * `shared_collections` instead (AB-514).
 *
 * It only fills in a missing orgId and touches no other field. An index entry
 * or tour with no orgId whose set belongs to another district is listed and
 * left alone. `_meta` and `_lock` docs are skipped.
 *
 * Usage:
 *   node scripts/stamp-building-gl-district.mjs --project dev            # dry run
 *   node scripts/stamp-building-gl-district.mjs --project dev --apply    # write
 *   scripts/cloud-run.sh scripts/stamp-building-gl-district.mjs          # dev, cloud session
 *   CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/stamp-building-gl-district.mjs
 *
 * Run it only where the release with AB-523 is live: an older client drops the
 * stamp from a tour when it republishes it, and shows a stamped live tour as
 * changed since its last publish. Safe to run again; a stamped doc is skipped.
 *
 * The --web-tours run waits for the release with AB-922: an older client drops
 * the stamp from a public link when it is confirmed again.
 *
 * The --library-and-shares run waits for the release with AB-514: an older
 * client saves new shares and library items without the stamp.
 *
 * Credentials: dev uses `gcloud auth application-default login`; prod uses
 * FIREBASE_SERVICE_ACCOUNT (JSON) or scripts/service-account-key.json.
 */

import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';
import { existsSync, readFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const PROJECTS = { dev: 'spartboard-dev', prod: 'spartboard' };
export const ORONO = 'orono';
export const SETS = 'building_guided_learning';
/** The index goes before the sets: stamping a set makes glBuildingIndexMirror rewrite its entry. */
export const COLLECTIONS = [
  'building_guided_learning_index',
  SETS,
  'building_guided_learning_tours',
];
const TOURS = 'building_guided_learning_tours';
export const LINKS = 'admin_settings/tour_public_links/tours';
export const WEB_TOUR_COLLECTIONS = [
  'building_web_tours',
  LINKS,
  'freshservice_articles',
];
export const LIBRARY_AND_SHARES_COLLECTIONS = [
  'district_library',
  'shared_boards',
  'shared_collections',
];
/** The collection whose doc of the same id holds a doc's district; a set or draft holds its own. */
const PARENTS = {
  building_guided_learning_index: SETS,
  [TOURS]: SETS,
  [LINKS]: TOURS,
  freshservice_articles: TOURS,
};
const CONTROL_IDS = new Set(['_meta', '_lock']);
const PAGE = 200;
const NOT_FOUND = 5;
const FAILED_PRECONDITION = 9;

/** 'stamped', 'missing', 'conflict' (its set is another district's) or 'odd' (an orgId that names no district). */
export function districtState(orgId, setOrgId) {
  if (orgId === undefined)
    return setOrgId === undefined || setOrgId === ORONO
      ? 'missing'
      : 'conflict';
  return typeof orgId === 'string' && orgId !== '' ? 'stamped' : 'odd';
}

export function emptyTotals() {
  return {
    docs: 0,
    orono: 0,
    other: 0,
    missing: 0,
    conflict: 0,
    odd: 0,
    written: 0,
    changedMeanwhile: 0,
    failed: 0,
  };
}

async function parentDistricts(db, parent, docs) {
  if (!parent) return new Map();
  const ids = docs.filter((d) => d.get('orgId') === undefined).map((d) => d.id);
  if (ids.length === 0) return new Map();
  const snaps = await db.getAll(
    ...ids.map((id) => db.collection(parent).doc(id)),
    { fieldMask: ['orgId'] }
  );
  return new Map(snaps.map((s, i) => [ids[i], s.get('orgId')]));
}

async function stampCollection(db, name, { apply, log, pageSize }) {
  const totals = emptyTotals();
  const writer = apply ? db.bulkWriter() : null;
  writer?.onWriteError(
    (err) =>
      err.code !== NOT_FOUND &&
      err.code !== FAILED_PRECONDITION &&
      err.failedAttempts < 3
  );
  let cursor = null;
  for (;;) {
    let query = db
      .collection(name)
      .orderBy(FieldPath.documentId())
      .select('orgId')
      .limit(pageSize);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    const docs = page.docs.filter((d) => !CONTROL_IDS.has(d.id));
    const parent = PARENTS[name];
    const parents = await parentDistricts(db, parent, docs);
    const writes = [];
    for (const doc of docs) {
      totals.docs++;
      const orgId = doc.get('orgId');
      const state = districtState(orgId, parents.get(doc.id));
      if (state === 'stamped') totals[orgId === ORONO ? 'orono' : 'other']++;
      else totals[state]++;
      if (state === 'conflict')
        log(
          `  ${name}/${doc.id}: no orgId, but its ${parent === TOURS ? 'tour' : 'set'} is ${JSON.stringify(parents.get(doc.id))}; left as is`
        );
      if (state === 'odd')
        log(
          `  ${name}/${doc.id}: orgId is ${JSON.stringify(orgId)}; left as is`
        );
      if (state !== 'missing' || !writer) continue;
      writes.push(
        writer
          .update(doc.ref, { orgId: ORONO }, { lastUpdateTime: doc.updateTime })
          .then(
            () => totals.written++,
            (err) => {
              if (err?.code === NOT_FOUND || err?.code === FAILED_PRECONDITION)
                return totals.changedMeanwhile++;
              log(`  ${name}/${doc.id}: ${err?.message ?? err}`);
              return totals.failed++;
            }
          )
      );
    }
    await writer?.flush();
    await Promise.all(writes);
    cursor = page.docs[page.docs.length - 1].id;
    if (page.docs.length < pageSize) break;
  }
  await writer?.close();
  log(
    `${name}: ${totals.docs} docs. ${totals.missing} with no orgId, ` +
      `${totals.orono} already Orono's, ${totals.other} another district's, ` +
      `${totals.conflict + totals.odd} to check by hand.` +
      (apply
        ? ` Stamped ${totals.written}; ${totals.changedMeanwhile} changed meanwhile; ${totals.failed} failed.`
        : '')
  );
  return totals;
}

/** The collections a run covers: building Guided Learning unless a flag picks another set. */
export function collectionsFor({ webTours, libraryAndShares }) {
  if (webTours) return WEB_TOUR_COLLECTIONS;
  return libraryAndShares ? LIBRARY_AND_SHARES_COLLECTIONS : COLLECTIONS;
}

/** Walks the collections the flags pick; with apply, stamps the docs that have no orgId. Returns totals by collection. */
export async function runStamp(db, opts) {
  const {
    apply = false,
    webTours = false,
    libraryAndShares = false,
    log = console.log,
    pageSize = PAGE,
  } = opts ?? {};
  /** @type {Record<string, ReturnType<typeof emptyTotals>>} */
  const totals = {};
  for (const name of collectionsFor({ webTours, libraryAndShares }))
    totals[name] = await stampCollection(db, name, { apply, log, pageSize });
  return totals;
}

export function exitCode(totals) {
  return Object.values(totals).some((t) => t.failed > 0) ? 1 : 0;
}

export function parseArgs(argv, env = {}) {
  /** @type {{ apply: boolean, webTours?: boolean, libraryAndShares?: boolean, projectId: string | null }} */
  const args = { apply: false, projectId: null };
  let project = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--apply') args.apply = true;
    else if (argv[i] === '--web-tours') args.webTours = true;
    else if (argv[i] === '--library-and-shares') args.libraryAndShares = true;
    else if (argv[i] === '--project') {
      project = argv[++i];
      if (!project || project.startsWith('--'))
        throw new Error('--project needs a value.');
    } else throw new Error(`Unknown argument ${argv[i]}.`);
  }
  if (args.webTours && args.libraryAndShares)
    throw new Error('Pass --web-tours or --library-and-shares, not both.');
  const fromFlag = project ? (PROJECTS[project] ?? project) : null;
  const cloudRun = cloudRunProject(env);
  if (fromFlag && cloudRun && fromFlag !== cloudRun)
    throw new Error(
      `--project ${fromFlag} does not match cloud-run's ${cloudRun}.`
    );
  args.projectId = fromFlag ?? cloudRun;
  if (!args.projectId) throw new Error('Pass --project dev|prod.');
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

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2), process.env);
  } catch (err) {
    console.error(err.message);
    console.error(
      'Usage: node scripts/stamp-building-gl-district.mjs --project dev|prod [--web-tours | --library-and-shares] [--apply]'
    );
    process.exit(1);
  }
  initializeApp({
    credential: credential(args.projectId),
    projectId: args.projectId,
  });
  console.log(
    `${args.projectId}: ${args.apply ? 'stamping' : 'dry run, nothing written'}.`
  );
  const totals = await runStamp(getFirestore(), {
    apply: args.apply,
    webTours: args.webTours,
    libraryAndShares: args.libraryAndShares,
  });
  if (!args.apply) {
    console.log('Dry run: nothing changed. Re-run with --apply to stamp.');
    return;
  }
  console.log('Run the dry run again; every count with no orgId should be 0.');
  process.exitCode = exitCode(totals);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

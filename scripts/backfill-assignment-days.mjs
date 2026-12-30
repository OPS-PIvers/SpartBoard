/**
 * Fills past days of Admin Settings > Analytics assignment totals.
 *
 * The nightly analytics run (functions/src/adminAssignmentDays.ts) records
 * only the last three days. This measures an earlier range with the same code
 * and writes `organizations/{org}/analytics_assignment_days/{date}`: counts by
 * building and assignment type, with no student ids, names or answers.
 *
 * Usage (build functions first with `pnpm -C functions run build`):
 *   scripts/cloud-run.sh scripts/backfill-assignment-days.mjs --org orono --from 2026-07-01 --to 2026-12-30
 *   add --apply to write; without it nothing is written.
 *
 * Reads one document per response in the range, plus each parent session.
 * Days already recorded are skipped: a retake overwrites its earlier time, so
 * measuring an old day again counts less than the nightly run saw. Pass
 * --overwrite to replace them anyway.
 */

import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolve } from 'path';
import { fileURLToPath } from 'url';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const STEP_DAYS = 14;

export function parseArgs(argv) {
  const args = {
    org: null,
    from: null,
    to: null,
    apply: false,
    overwrite: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--overwrite') args.overwrite = true;
    else if (a === '--org') args.org = argv[++i] ?? null;
    else if (a === '--from') args.from = argv[++i] ?? null;
    else if (a === '--to') args.to = argv[++i] ?? null;
    else throw new Error(`Unknown argument ${a}.`);
  }
  if (!args.org) throw new Error('Pass --org <organization id>.');
  if (!DATE.test(args.from ?? '') || !DATE.test(args.to ?? ''))
    throw new Error('Pass --from and --to as YYYY-MM-DD.');
  if (args.from > args.to) throw new Error('--from is after --to.');
  return args;
}

const addDays = (date, n) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS)
    .toISOString()
    .slice(0, 10);

export function dateSteps(from, to) {
  const steps = [];
  for (let start = from; start <= to; start = addDays(start, STEP_DAYS)) {
    const end = addDays(start, STEP_DAYS - 1);
    steps.push([start, end < to ? end : to]);
  }
  return steps;
}

export function totalsByType(days) {
  const totals = {};
  for (const day of days)
    for (const [type, c] of Object.entries(day.buildings._all ?? {})) {
      const t = (totals[type] ??= { created: 0, started: 0, submitted: 0 });
      t.created += c.created;
      t.started += c.started;
      t.submitted += c.submitted;
    }
  return totals;
}

/**
 * Pairs each member with an account, as the nightly run does. A member record
 * can lack its uid, so those are found by email in `users`, only on domains
 * that belong to this organization alone.
 */
export async function buildingsByAccount(db, members, isOwnEmail) {
  const out = new Map();
  const unlinked = new Map();
  for (const m of members) {
    const ids = m.get('buildingIds');
    const buildings = Array.isArray(ids)
      ? ids.filter((id) => typeof id === 'string' && id)
      : [];
    const uid = m.get('uid');
    if (typeof uid === 'string' && uid) {
      out.set(uid, buildings);
      continue;
    }
    const saved = m.get('email');
    const email = (typeof saved === 'string' ? saved : m.id).toLowerCase();
    if (isOwnEmail(email)) unlinked.set(email, buildings);
  }
  const emails = [...unlinked.keys()];
  const found = new Set();
  for (let i = 0; i < emails.length; i += 30) {
    const users = await db
      .collection('users')
      .where('email', 'in', emails.slice(i, i + 30))
      .select('email')
      .get();
    for (const u of users.docs) {
      const email = u.get('email');
      found.add(email);
      if (!out.has(u.id)) out.set(u.id, unlinked.get(email));
    }
  }
  return { buildingsByUid: out, byEmail: found.size };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const projectId = process.env.GOOGLE_CLOUD_PROJECT;
  if (!projectId) throw new Error('Set GOOGLE_CLOUD_PROJECT.');
  const account = process.env.FIREBASE_SERVICE_ACCOUNT;
  initializeApp({
    credential: account ? cert(JSON.parse(account)) : applicationDefault(),
    projectId,
  });
  const db = getFirestore();
  const { measureAssignmentDays, writeAssignmentDays } =
    await import('../functions/lib/adminAssignmentDays.js');

  const members = await db
    .collection(`organizations/${args.org}/members`)
    .select('uid', 'email', 'buildingIds')
    .get();
  if (members.empty) throw new Error(`No members in organization ${args.org}.`);
  const { loadExclusiveOrgDomains, isEmailOnDomains } =
    await import('../functions/lib/orgDomainOwnership.js');
  const domains = await loadExclusiveOrgDomains(db, args.org);
  const { buildingsByUid, byEmail } = await buildingsByAccount(
    db,
    members.docs,
    (email) => isEmailOnDomains(email, domains)
  );

  console.log(
    `${projectId}, ${args.org}: ${args.apply ? 'writing' : 'dry run, nothing written'}.`
  );
  console.log(
    `${members.size} members, ${buildingsByUid.size} with an account (${byEmail} found by email).`
  );
  const recorded = new Set(
    args.overwrite
      ? []
      : (
          await db
            .collection(`organizations/${args.org}/analytics_assignment_days`)
            .select()
            .get()
        ).docs.map((d) => d.id)
  );
  console.log(`${recorded.size} days already recorded will be skipped.`);
  const all = [];
  for (const [from, to] of dateSteps(args.from, args.to)) {
    const days = (
      await measureAssignmentDays(db, from, to, buildingsByUid)
    ).filter((day) => !recorded.has(day.date));
    if (args.apply) await writeAssignmentDays(db, args.org, days);
    all.push(...days);
    console.log(`${from} to ${to}:`, JSON.stringify(totalsByType(days)));
  }
  console.log(`${all.length} days ${args.apply ? 'written' : 'measured'}.`);
  console.table(totalsByType(all));
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url))
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });

// One-off (AB-481): lower-case every permission doc's excludedUsers so firestore.rules' case-sensitive `in` matches; dry run unless --apply.

import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join, resolve } from 'path';

export const COLLECTIONS = ['global_permissions', 'feature_permissions'];

/** Same normalising as excludedEmails in functions/src/permissionExclusion.ts. */
export function lowercasedList(list) {
  if (!Array.isArray(list)) return null;
  return [
    ...new Set(
      list
        .filter((e) => typeof e === 'string')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    ),
  ];
}

/** The lower-cased list when it differs from what is stored, else null. */
export function excludedUsersFix(data) {
  const raw = data?.excludedUsers;
  const next = lowercasedList(raw);
  if (!next) return null;
  const same = next.length === raw.length && next.every((e, i) => e === raw[i]);
  return same ? null : next;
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
      'Usage: node scripts/lowercase-excluded-users.mjs --project <spartboard|spartboard-dev> [--apply]'
    );
    process.exit(args.help ? 0 : 1);
  }

  initializeApp({
    credential: credential(args.project),
    projectId: args.project,
  });
  const db = getFirestore();

  const plans = [];
  for (const name of COLLECTIONS) {
    const snap = await db.collection(name).get();
    for (const d of snap.docs) {
      const next = excludedUsersFix(d.data());
      if (next)
        plans.push({
          ref: d.ref,
          path: `${name}/${d.id}`,
          before: d.data().excludedUsers,
          next,
        });
    }
    console.log(`${args.project}: ${name} has ${snap.size} docs.`);
  }

  console.log(
    `${plans.length} docs hold an exclude list that needs lower-casing.`
  );
  for (const p of plans) {
    console.log(`  ${p.path}: ${p.before.length} entries -> ${p.next.length}`);
  }

  if (!args.apply) {
    console.log('Dry run: nothing changed. Re-run with --apply to apply.');
    return;
  }
  let wrote = 0;
  let failed = 0;
  for (const p of plans) {
    try {
      // Re-read inside a transaction so an admin's save during the run is not overwritten.
      await db.runTransaction(async (tx) => {
        const live = await tx.get(p.ref);
        const next = live.exists ? excludedUsersFix(live.data()) : null;
        if (next) tx.update(p.ref, { excludedUsers: next });
      });
      wrote++;
    } catch (err) {
      failed++;
      console.error(`  ${p.path}: ${err?.message ?? err}`);
    }
  }
  console.log(
    `Lower-cased ${wrote} of ${plans.length} docs; ${failed} failed.`
  );
  if (failed > 0) process.exit(1);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

/**
 * One-off (Dec 31 2026): writes the app name "Spartboard" instead of
 * "SpartBoard" in saved Help Center content: Guided Learning sets and live
 * tours, web tour drafts, published tours and Help Center items.
 *
 * It changes only the words people read (titles, descriptions, step labels and
 * text, welcome messages, a web tour's goal). It never touches a locator,
 * anchor, URL, picture or sample material. A step whose narration matched its
 * old text keeps that narration, because the name sounds the same.
 * Drafts and published copies get the same edit, so nothing is published early
 * and no tour turns "changed since publish" because of it.
 *
 * Usage:
 *   scripts/cloud-run.sh scripts/rename-app-in-help-center.mjs            # dev dry run, lists every change
 *   scripts/cloud-run.sh scripts/rename-app-in-help-center.mjs --apply    # dev write
 *   CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/rename-app-in-help-center.mjs
 *
 * Safe to run again. A document edited since it was read is left alone and counted.
 */

import { createHash } from 'crypto';
import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { resolve } from 'path';
import { fileURLToPath } from 'url';
import { parseArgs } from './stamp-building-gl-district.mjs';

const OLD_NAME = /\bSpartBoard\b/g;
const NOT_FOUND = 5;
const FAILED_PRECONDITION = 9;
const SET_FIELDS = ['title', 'description', 'welcomeMessage', 'webGoal'];
const STEP_FIELDS = ['label', 'text'];

/** Where the Guided Learning set sits in each collection's documents; null for a Help Center item. */
export const COLLECTIONS = {
  building_guided_learning: (data) => ({ set: data, prefix: '' }),
  building_web_tours: (data) => ({ set: data, prefix: '' }),
  building_guided_learning_tours: (data) => ({
    set: data.set,
    prefix: 'set.',
  }),
  help_resources: (data) => ({ set: data, prefix: '' }),
};

const rename = (text) => text.replace(OLD_NAME, 'Spartboard');
const sha256 = (text) =>
  createHash('sha256').update(text, 'utf8').digest('hex');

/** Same words as narrationSourceText in functions/src/mcp/tourNarration.ts. */
export function spokenText(step) {
  const label = step.label?.trim() ?? '';
  const text = step.text?.trim() ?? '';
  if (!label || !text) return label || text;
  return /[.!?:]$/.test(label) ? `${label} ${text}` : `${label}. ${text}`;
}

function renameFields(source, fields, at, changes) {
  const out = { ...source };
  for (const field of fields) {
    const before = source[field];
    if (typeof before !== 'string') continue;
    const after = rename(before);
    if (after === before) continue;
    out[field] = after;
    changes.push({ at: `${at}${field}`, before, after });
  }
  return out;
}

function renameStep(step, at, changes) {
  if (!step || typeof step !== 'object') return step;
  const found = changes.length;
  const out = renameFields(step, STEP_FIELDS, at, changes);
  if (changes.length === found) return step;
  const hash = step.narration?.textHash;
  if (hash && hash === sha256(spokenText(step)))
    out.narration = { ...step.narration, textHash: sha256(spokenText(out)) };
  return out;
}

/** The Firestore field updates for one document and a readable list of what changes. */
export function planDoc(collection, data) {
  const { set, prefix } = COLLECTIONS[collection](data);
  const changes = [];
  /** @type {Record<string, unknown>} */
  const update = {};
  if (!set || typeof set !== 'object') return { update, changes };
  const fields = renameFields(set, SET_FIELDS, prefix, changes);
  for (const field of SET_FIELDS)
    if (fields[field] !== set[field])
      update[`${prefix}${field}`] = fields[field];
  if (Array.isArray(set.steps)) {
    const found = changes.length;
    const steps = set.steps.map((step, i) =>
      renameStep(step, `${prefix}steps ${i + 1} `, changes)
    );
    if (changes.length > found) update[`${prefix}steps`] = steps;
  }
  return { update, changes };
}

/**
 * Every other place the old name sits, for a person to check. Web tour locators are left out: they match without case.
 * @returns {{ at: string, text: string }[]}
 */
export function leftAsIs(data, at = '') {
  if (typeof data === 'string')
    return rename(data) === data ? [] : [{ at, text: data.slice(0, 160) }];
  if (!data || typeof data !== 'object') return [];
  return Object.entries(data).flatMap(([key, value]) => {
    const readable = [...SET_FIELDS, ...STEP_FIELDS].includes(key);
    if (
      key === 'locator' ||
      (readable && /^(set)?$|(^|\.)steps\.\d+$/.test(at))
    )
      return [];
    return leftAsIs(value, at ? `${at}.${key}` : key);
  });
}

async function writeDoc(doc, update, totals, log) {
  try {
    await doc.ref.update(update, { lastUpdateTime: doc.updateTime });
    totals.written++;
  } catch (err) {
    if (err?.code === NOT_FOUND || err?.code === FAILED_PRECONDITION) {
      totals.changedMeanwhile++;
      log(`  ${doc.id}: edited meanwhile, left as is`);
      return;
    }
    totals.failed++;
    log(`  ${doc.id}: ${err?.message ?? err}`);
  }
}

export async function runRename(db, { apply = false, log = console.log } = {}) {
  const all = {};
  for (const name of Object.keys(COLLECTIONS)) {
    const totals = {
      docs: 0,
      toChange: 0,
      written: 0,
      changedMeanwhile: 0,
      failed: 0,
    };
    const snap = await db.collection(name).get();
    for (const doc of snap.docs) {
      totals.docs++;
      const { update, changes } = planDoc(name, doc.data());
      for (const left of leftAsIs(doc.data()))
        log(`${name}/${doc.id}\n  CHECK BY HAND ${left.at}: ${left.text}`);
      if (changes.length === 0) continue;
      totals.toChange++;
      log(`${name}/${doc.id}`);
      for (const c of changes) log(`  ${c.at}: ${c.after}`);
      if (apply) await writeDoc(doc, update, totals, log);
    }
    log(
      `${name}: ${totals.docs} docs, ${totals.toChange} with the old name.` +
        (apply
          ? ` Changed ${totals.written}; ${totals.changedMeanwhile} edited meanwhile; ${totals.failed} failed.`
          : ' Dry run, nothing written.')
    );
    all[name] = totals;
  }
  return all;
}

async function main() {
  const args = parseArgs(process.argv.slice(2), process.env);
  const account = process.env.FIREBASE_SERVICE_ACCOUNT;
  initializeApp({
    credential: account ? cert(JSON.parse(account)) : applicationDefault(),
    projectId: args.projectId,
  });
  console.log(`${args.projectId}, ${args.apply ? 'APPLY' : 'dry run'}`);
  const totals = await runRename(getFirestore(), { apply: args.apply });
  if (Object.values(totals).some((t) => t.failed > 0)) process.exitCode = 1;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((err) => {
    console.error(err.message ?? err);
    process.exit(1);
  });
}

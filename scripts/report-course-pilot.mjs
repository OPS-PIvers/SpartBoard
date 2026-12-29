/**
 * Read-only: the Courses and Agenda pilot readout (docs/plans/COURSE_AND_AGENDA.md §6).
 * Lists each pilot Course's deck last-modified time and last-checked time, as
 * saveCourseV1 recorded them. Writes nothing and reads no student data.
 *
 * Pilot teachers are the Beta users on global_permissions/course-agenda, or the
 * addresses passed with --teacher-email.
 *
 * A Course is "current" when its deck changed in the --days school days before
 * its last check, and "not known" when that check is itself older than --days
 * school days (default 5, Monday to Friday, holidays not skipped).
 *
 * Usage:
 *   node scripts/report-course-pilot.mjs --project <dev|prod> [--teacher-email <email>]... [--days <n>]
 * Cloud sessions:
 *   scripts/cloud-run.sh scripts/report-course-pilot.mjs --project dev
 *   CLOUD_RUN_PROJECT=prod scripts/cloud-run.sh scripts/report-course-pilot.mjs --project prod
 */

import { resolve, dirname, join } from 'path';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const PROJECTS = { dev: 'spartboard-dev', prod: 'spartboard' };
const FEATURE_ID = 'course-agenda';
const TIME_ZONE = 'America/Chicago';
const DEFAULT_DAYS = 5;
const USAGE =
  'Usage: node scripts/report-course-pilot.mjs --project <dev|prod> [--teacher-email <email>]... [--days <n>]';

export const STATUSES = ['current', 'not current', 'not known', 'no deck'];

export function parseArgs(argv) {
  const args = {
    project: null,
    emails: [],
    days: DEFAULT_DAYS,
    help: false,
    error: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') {
      const value = argv[++i];
      args.project = Object.hasOwn(PROJECTS, value) ? PROJECTS[value] : null;
      if (!args.project) args.error = '--project must be dev or prod.';
    } else if (a === '--teacher-email') {
      const value = argv[++i]?.trim().toLowerCase();
      if (value?.includes('@')) args.emails.push(value);
      else args.error = '--teacher-email needs a full email address.';
    } else if (a === '--days') {
      args.days = Number(argv[++i]);
      if (!Number.isInteger(args.days) || args.days < 1)
        args.error = '--days must be a whole number of 1 or more.';
    } else if (a === '--help' || a === '-h') args.help = true;
    else args.error = `Unknown argument: ${a}`;
  }
  if (!args.project && !args.error) args.error = '--project is required.';
  return args;
}

export function projectMismatch(project, envProject) {
  if (!envProject || envProject === project) return null;
  return `--project ${project} disagrees with GOOGLE_CLOUD_PROJECT=${envProject}; refusing to run.`;
}

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const isTime = (v) => typeof v === 'number' && Number.isFinite(v);
const when = (v) => (isTime(v) ? timeFormat.format(v) : '-');

export function firstRecentDay(now, days) {
  const day = new Date(`${dayFormat.format(now)}T12:00:00Z`);
  let left = days;
  while (left > 0) {
    day.setUTCDate(day.getUTCDate() - 1);
    const weekday = day.getUTCDay();
    if (weekday !== 0 && weekday !== 6) left--;
  }
  return day.toISOString().slice(0, 10);
}

export function courseRow(data, now, days) {
  const check = data?.deckCheck;
  const checkedAt = isTime(check?.checkedAt) ? check.checkedAt : null;
  const modifiedAt = isTime(check?.modifiedAt) ? check.modifiedAt : null;
  const onOrAfter = (ms, from) =>
    dayFormat.format(ms) >= firstRecentDay(from, days);
  let status;
  if (!data?.agenda) status = 'no deck';
  else if (
    checkedAt === null ||
    modifiedAt === null ||
    !onOrAfter(checkedAt, now)
  )
    status = 'not known';
  else status = onOrAfter(modifiedAt, checkedAt) ? 'current' : 'not current';
  return {
    name: typeof data?.name === 'string' ? data.name : '(unnamed)',
    status,
    modifiedAt: data?.agenda ? modifiedAt : null,
    checkedAt: data?.agenda ? checkedAt : null,
  };
}

async function pilotEmails(db) {
  const snap = await db.collection('global_permissions').doc(FEATURE_ID).get();
  const list = snap.exists ? snap.data().betaUsers : null;
  if (!Array.isArray(list)) return [];
  return list
    .filter((e) => typeof e === 'string' && e.includes('@'))
    .map((e) => e.trim().toLowerCase());
}

export async function readPilot(db, args, now) {
  const emails = [
    ...new Set(args.emails.length > 0 ? args.emails : await pilotEmails(db)),
  ].sort();
  const teachers = [];
  for (const email of emails) {
    const users = await db
      .collection('users')
      .where('email', '==', email)
      .get();
    const courses = [];
    for (const user of users.docs) {
      const snap = await db.collection(`users/${user.id}/courses`).get();
      for (const d of snap.docs)
        courses.push(courseRow(d.data(), now, args.days));
    }
    courses.sort((a, b) => a.name.localeCompare(b.name));
    teachers.push({ email, found: users.docs.length > 0, courses });
  }
  return teachers;
}

export function formatReport(teachers, now, days, project) {
  if (teachers.length === 0)
    return `No pilot teachers: no Beta users on ${FEATURE_ID} in ${project}. Pass --teacher-email.`;
  const lines = [
    `Courses and Agenda pilot, ${project}, ${when(now)} (${TIME_ZONE})`,
    `current: the deck changed in the ${days} school days before its last check.`,
    `not known: no check on or after ${firstRecentDay(now, days)}, or no modified time.`,
    'Holidays are not skipped; use --days after a break.',
  ];
  const totals = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const t of teachers) {
    lines.push('', t.email);
    if (!t.found) lines.push('  No account found for this exact address.');
    else if (t.courses.length === 0) lines.push('  No Course.');
    for (const c of t.courses) {
      totals[c.status]++;
      const times =
        c.status === 'no deck'
          ? ''
          : ` | deck modified ${when(c.modifiedAt)} | checked ${when(c.checkedAt)}`;
      lines.push(`  ${c.name} | ${c.status}${times}`);
    }
  }
  lines.push(
    '',
    `Teachers: ${teachers.length}. Courses: ${STATUSES.map((s) => `${totals[s]} ${s}`).join(', ')}.`
  );
  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.error) {
    console.log(args.help ? USAGE : `${args.error}\n${USAGE}`);
    process.exit(args.help ? 0 : 1);
  }
  const mismatch = projectMismatch(
    args.project,
    process.env.GOOGLE_CLOUD_PROJECT
  );
  if (mismatch) {
    console.error(mismatch);
    process.exit(1);
  }
  const { initializeApp, cert, applicationDefault } =
    await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const credential = () => {
    if (process.env.FIREBASE_SERVICE_ACCOUNT)
      return cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT));
    if (args.project === PROJECTS.prod) {
      try {
        return cert(
          JSON.parse(
            readFileSync(
              join(dirname(__filename), 'service-account-key.json'),
              'utf8'
            )
          )
        );
      } catch {
        return applicationDefault();
      }
    }
    return applicationDefault();
  };
  initializeApp({ credential: credential(), projectId: args.project });
  const now = Date.now();
  const teachers = await readPilot(getFirestore(), args, now);
  console.log(formatReport(teachers, now, args.days, args.project));
}

if (resolve(process.argv[1] ?? '') === __filename) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

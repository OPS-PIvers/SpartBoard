import './functionsInit';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import { GL_TOURS_COLLECTION } from './glTours';
import { localParts } from './groupReminderSchedule';
import type { MailContent } from './mailDoc';
import { provenGoogleEmail } from './mailRecipients';
import { projectOrigin } from './projectOrigin';
import { safeErr } from './safeLog';
import { escapeHtml } from './utils/escapeHtml';
import { canUseWebTours } from './webTourExtension';
import { stepStateOf, type StepHealth } from './shared/tour/webTourHealthRule';
import { TOUR_HEALTH_PATH } from './webTourHealthSummary';
import { WEB_TOURS_COLLECTION } from './webTours';

type Firestore = admin.firestore.Firestore;

export const WEB_TOUR_HEALTH_EMAILS_PATH =
  'admin_settings/web_tour_health_emails';
const DISTRICT_TIME_ZONE = 'America/Chicago';
const MAX_TITLE = 200;

export interface StoredHealth {
  v?: unknown;
  runs?: unknown;
  steps?: Record<string, Partial<StepHealth>>;
  alerted?: unknown;
}

export interface FailingStep {
  stepId: string;
  number: number;
  label: string;
  state: 'missed' | 'weak';
  hit: number;
  runs: number;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const alertedOf = (health: StoredHealth): string[] =>
  Array.isArray(health.alerted)
    ? health.alerted.filter((id): id is string => typeof id === 'string')
    : [];

function unreportedIds(health: StoredHealth): Set<string> {
  const alerted = new Set(alertedOf(health));
  return new Set(
    Object.entries(health.steps ?? {})
      .filter(
        ([id, c]) =>
          !alerted.has(id) && stepStateOf(c.misses ?? 0, c.weak ?? 0) !== 'ok'
      )
      .map(([id]) => id)
  );
}

export function newFailingSteps(
  steps: unknown,
  health: StoredHealth
): FailingStep[] {
  const ids = unreportedIds(health);
  const runs = typeof health.runs === 'number' ? health.runs : 0;
  const list = Array.isArray(steps)
    ? (steps as ({ id?: unknown; label?: unknown } | null)[])
    : [];
  return list.flatMap((step, index) => {
    const stepId = str(step?.id);
    if (!ids.has(stepId)) return [];
    const { misses = 0, weak = 0 } = health.steps?.[stepId] ?? {};
    const state = stepStateOf(misses, weak) === 'missed' ? 'missed' : 'weak';
    return [
      {
        stepId,
        number: index + 1,
        label: str(step?.label).trim(),
        state,
        hit: Math.min(state === 'missed' ? misses : weak, runs),
        runs,
      },
    ];
  });
}

function stepLine(step: FailingStep): string {
  const name = step.label ? `, ${step.label}` : '';
  const problem =
    step.state === 'missed' ? 'not found' : 'found only by a weaker match';
  const unit = step.runs === 1 ? 'run' : 'runs';
  return `Step ${step.number}${name}: ${problem} in ${step.hit} of ${step.runs} ${unit}.`;
}

export function buildTourHealthEmail(
  rawTitle: string,
  steps: readonly FailingStep[],
  link: string
): MailContent {
  const title =
    rawTitle.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE) ||
    'Untitled web tour';
  const intro = `Some steps in ${title} stopped working for staff who played it.`;
  const lines = steps.map(stepLine);
  const open = 'Open the tour to see the suggested fixes:';
  const why =
    'You get this email because you made or last published this tour.';
  const url = escapeHtml(link);
  return {
    subject: `A web tour needs a fix: ${title}`,
    text: [intro, lines.join('\n'), `${open} ${link}`, why].join('\n\n'),
    html: `<p>${escapeHtml(intro)}</p><p>${lines.map(escapeHtml).join('<br>')}</p><p>${open} <a href="${url}">${url}</a></p><p style="color:#64748b">${why}</p>`,
  };
}

export interface DigestDeps {
  auth: Pick<admin.auth.Auth, 'getUser'>;
  allowed: (email: string, uid: string) => Promise<boolean>;
  origin: string;
}

const codeOf = (err: unknown): unknown => (err as { code?: unknown }).code;

const alreadyExists = (err: unknown): boolean =>
  codeOf(err) === 6 || codeOf(err) === 'already-exists';

export async function runWebTourHealthDigest(
  db: Firestore,
  deps: DigestDeps,
  now: Date
): Promise<{ scanned: number; queued: number }> {
  const counts = { scanned: 0, queued: 0 };
  const settings = await db.doc(WEB_TOUR_HEALTH_EMAILS_PATH).get();
  if (settings.data()?.enabled !== true) return counts;
  const { dateKey } = localParts(now, DISTRICT_TIME_ZONE);

  const recipients = new Map<string, Promise<string | null>>();
  const emailFor = (uid: string) => {
    let hit = recipients.get(uid);
    if (!hit) {
      hit = deps.auth
        .getUser(uid)
        .catch((err: unknown) => {
          if (codeOf(err) === 'auth/user-not-found') return null;
          throw err;
        })
        .then(async (user) => {
          const email = provenGoogleEmail(user);
          return email && (await deps.allowed(email, uid)) ? email : null;
        });
      recipients.set(uid, hit);
      hit.catch(() => recipients.delete(uid));
    }
    return hit;
  };

  const digestTour = async (
    tour: admin.firestore.QueryDocumentSnapshot
  ): Promise<number> => {
    const version: unknown = tour.data().publishedAt;
    if (typeof version !== 'number' || !Number.isInteger(version)) return 0;
    const healthRef = db.doc(TOUR_HEALTH_PATH(tour.id));
    const health = (await healthRef.get()).data() as StoredHealth | undefined;
    if (health?.v !== version || unreportedIds(health).size === 0) return 0;

    const full = (await tour.ref.get()).data() as
      | {
          publishedAt?: unknown;
          publishedBy?: unknown;
          set?: { title?: unknown; steps?: unknown };
        }
      | undefined;
    if (full?.publishedAt !== version) return 0;
    const draft = await db.doc(`${WEB_TOURS_COLLECTION}/${tour.id}`).get();
    const uids = new Set(
      [str(draft.data()?.authorUid), str(full.publishedBy)].filter(Boolean)
    );
    const to: { uid: string; email: string }[] = [];
    try {
      for (const uid of uids) {
        const email = await emailFor(uid);
        if (email) to.push({ uid, email });
      }
    } catch (err) {
      logger.warn('webTourHealthDigest: recipient check failed', {
        setId: tour.id,
        code: codeOf(err) ?? 'unknown',
      });
      return 0;
    }
    if (to.length === 0) return 0;

    return db.runTransaction(async (tx) => {
      const current = (await tx.get(healthRef)).data() as
        StoredHealth | undefined;
      if (current?.v !== version) return 0;
      const steps = newFailingSteps(full.set?.steps, current);
      if (steps.length === 0) return 0;
      const query = new URLSearchParams({
        'edit-web-tour': tour.id,
        step: steps[0].stepId,
      });
      const message = buildTourHealthEmail(
        str(full.set?.title),
        steps,
        `${deps.origin}/web-tours?${query.toString()}`
      );
      for (const { uid, email } of to) {
        const mailId = `web-tour-health_${tour.id}_${version}_${dateKey}_${uid}`;
        tx.create(db.collection('mail').doc(mailId), {
          to: [email],
          message,
        });
      }
      tx.update(healthRef, {
        alerted: [...alertedOf(current), ...steps.map((s) => s.stepId)],
      });
      return to.length;
    });
  };

  const tours = await db
    .collection(GL_TOURS_COLLECTION)
    .where('set.surface', '==', 'web')
    .select('publishedAt')
    .get();
  for (const tour of tours.docs) {
    counts.scanned += 1;
    try {
      counts.queued += await digestTour(tour);
    } catch (err) {
      if (alreadyExists(err)) continue;
      logger.error('webTourHealthDigest: tour failed', {
        setId: tour.id,
        err: safeErr(err),
      });
    }
  }
  return counts;
}

export const webTourHealthDigest = onSchedule(
  {
    schedule: '43 6 * * *',
    timeZone: DISTRICT_TIME_ZONE,
    memory: '256MiB',
    maxInstances: 1,
    timeoutSeconds: 300,
  },
  async () => {
    const db = admin.firestore();
    const counts = await runWebTourHealthDigest(
      db,
      {
        auth: admin.auth(),
        allowed: (email, uid) => canUseWebTours(db, email, uid),
        origin: projectOrigin(),
      },
      new Date()
    );
    if (counts.queued > 0) logger.info('webTourHealthDigest: run', counts);
  }
);

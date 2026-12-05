import { logger } from 'firebase-functions';
import * as admin from './firebaseAdmin';
import { withQuizSessionContent } from './quizSessionContent';
import { TURN_IN_OPEN_AT } from './endHeldRuns';
import { buildQuizFinalizeUpdate, sessionQuestionIds } from './quizFinalize';
import { withServerTurnIn } from './quizTurnIn';
import { safeErr } from './safeLog';

const TRIES = 'turnInOpenTries';
const MAX_TRIES = 3;
const MAX_SESSIONS_PER_RUN = 50;
const PAGE = 400;

type Data = Record<string, unknown>;

/** Turns in the joined and in-progress responses of quiz runs the held-run sweep ended, once the students' write grace has passed. */
export async function finalizeEndedHeldQuizzes(
  db: admin.firestore.Firestore,
  now = Date.now()
): Promise<{ sessions: number; finalized: number; failed: number }> {
  const out = { sessions: 0, finalized: 0, failed: 0 };
  const due = await db
    .collection('quiz_sessions')
    .where(TURN_IN_OPEN_AT, '<=', now)
    .limit(MAX_SESSIONS_PER_RUN)
    .get();
  for (const sessionSnap of due.docs) {
    out.sessions++;
    const ref = sessionSnap.ref;
    try {
      const raw = await withQuizSessionContent<Data>(ref, sessionSnap.data());
      // A Reopen since the end makes these rows live again, so only the mark goes.
      if (raw.status === 'ended') {
        const session = {
          questionIds: sessionQuestionIds(raw.publicQuestions),
          completenessModel:
            typeof raw.completenessModel === 'number'
              ? raw.completenessModel
              : 0,
        };
        let last: admin.firestore.QueryDocumentSnapshot | undefined;
        let failed = 0;
        for (;;) {
          let q = ref
            .collection('responses')
            .where('status', 'in', ['joined', 'in-progress'])
            .limit(PAGE);
          if (last) q = q.startAfter(last);
          const page = await q.get();
          for (const d of page.docs) {
            try {
              const result = await db.runTransaction(async (tx) => {
                const fresh = (await tx.get(d.ref)).data();
                if (!fresh) return false;
                // A scanned written-answers row the student never opened stays open.
                if (
                  fresh.status === 'joined' &&
                  fresh.paperWrittenBatchId &&
                  !fresh.lastWriteAt
                )
                  return false;
                const update = buildQuizFinalizeUpdate(fresh, session, now);
                if (!update) return false;
                tx.update(d.ref, {
                  ...withServerTurnIn(update, now),
                  autoSubmitted: true,
                });
                return true;
              });
              if (result) out.finalized++;
            } catch (err) {
              failed++;
              logger.warn('[finalizeEndedHeldQuiz] turn-in failed', {
                path: d.ref.path,
                err: safeErr(err),
              });
            }
          }
          if (page.size < PAGE) break;
          last = page.docs[page.docs.length - 1];
        }
        if (failed > 0) {
          out.failed += failed;
          const tries = typeof raw[TRIES] === 'number' ? raw[TRIES] : 0;
          if (tries + 1 < MAX_TRIES) {
            await ref.update({ [TRIES]: tries + 1 });
            continue;
          }
        }
      }
      await ref.update({
        [TURN_IN_OPEN_AT]: admin.firestore.FieldValue.delete(),
        [TRIES]: admin.firestore.FieldValue.delete(),
      });
    } catch (err) {
      out.failed++;
      logger.error('[finalizeEndedHeldQuiz] session failed', {
        path: ref.path,
        err: safeErr(err),
      });
    }
  }
  return out;
}

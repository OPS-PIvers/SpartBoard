// Dev-only: writes mock student work onto a real assignment session, in the shapes the student app and its server write.
import * as admin from '../firebaseAdmin';
import { STUDENT_SUBCOLLECTION } from '../gradebook/gradeIndex';
import { testMemberName } from '../testClassNames';

type Firestore = admin.firestore.Firestore;
type Doc = Record<string, unknown>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type FillKind =
  | 'quiz'
  | 'video-activity'
  | 'guided-learning'
  | 'flashcards'
  | 'mini-app'
  | 'writing'
  | 'activity-wall';

/** One answer-key row; formats match `QuizQuestion.correctAnswer` for each type. */
export interface FillKeyQuestion {
  id: string;
  type: string;
  correctAnswer: string;
  incorrectAnswers: string[];
  points?: number;
  /** Learning target code, so a student's strength follows the target. */
  target?: string;
}

export interface FillStudent {
  uid: string;
  email: string;
  classId: string;
  /** Period label the student app stamps from `classPeriodByClassId`. */
  classPeriod?: string;
  /** First and last name, as the test class lists them. */
  name?: string;
}

/** Where the run is, which decides the mix of work. */
export type FillPhase = 'scheduled' | 'live' | 'paused' | 'ended';

export type WorkState = 'none' | 'progress' | 'late' | 'done';

const COLLECTION: Record<FillKind, string> = {
  quiz: 'quiz_sessions',
  'video-activity': 'video_activity_sessions',
  'guided-learning': 'guided_learning_sessions',
  flashcards: 'flashcard_sessions',
  'mini-app': 'mini_app_sessions',
  writing: 'writing_assignment_sessions',
  'activity-wall': 'activity_wall_sessions',
};

const WRITTEN_ANSWERS = [
  'I think it is a chemical change because a new substance forms and you cannot change it back.',
  'The evidence shows the particles moved faster, so the energy went up.',
  'Because the mass stayed the same, nothing was created or destroyed.',
  'I am not sure but I think it has to do with the temperature.',
  'It changed color and gave off a smell, which are both signs of a reaction.',
  'The data in the table shows the trend gets bigger each time.',
];

// ── Deterministic randomness, so a rerun writes the same work ────────────

export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export type Rand = () => number;

export function rng(key: string): Rand {
  let a = hashSeed(key);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (x: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, x));

/** Each mock student is steady across assignments: a strong student stays strong. */
export function studentAbility(uid: string, target?: string): number {
  const r = rng(`profile:${uid}`);
  const ability = 0.52 + r() * 0.44;
  const offset = target ? (rng(`target:${uid}:${target}`)() - 0.5) * 0.24 : 0;
  return clamp(ability + offset, 0.08, 0.97);
}

export function studentDiligence(uid: string): number {
  const r = rng(`profile:${uid}`);
  r();
  r();
  return r();
}

/** A plausible wrong answer in the same format as the right one. */
export function wrongAnswer(q: FillKeyQuestion, r: Rand): string {
  const pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
  switch (q.type) {
    case 'MC':
      return q.incorrectAnswers.length > 0
        ? pick(q.incorrectAnswers)
        : q.correctAnswer;
    case 'MA': {
      const right = q.correctAnswer.split('|').filter(Boolean);
      const keep = right.slice(0, Math.max(1, right.length - 1));
      const extra =
        q.incorrectAnswers.length > 0 ? [pick(q.incorrectAnswers)] : [];
      return [...keep, ...extra].join('|');
    }
    case 'Ordering':
    case 'Matching': {
      const parts = q.correctAnswer.split('|');
      if (parts.length < 2) return q.correctAnswer;
      if (q.type === 'Ordering') {
        [parts[0], parts[1]] = [parts[1], parts[0]];
        return parts.join('|');
      }
      const left = parts.map((p) => p.slice(0, Math.max(0, p.indexOf(':'))));
      const right = parts.map((p) => p.slice(p.indexOf(':') + 1));
      [right[0], right[1]] = [right[1], right[0]];
      return left.map((l, i) => `${l}:${right[i]}`).join('|');
    }
    case 'FIB':
      return q.incorrectAnswers[0] ?? 'not sure';
    default:
      return '';
  }
}

export function answerFor(
  q: FillKeyQuestion,
  pRight: number,
  r: Rand
): { answer: string; isCorrect: boolean } {
  if (q.type === 'free-response') {
    return {
      answer: WRITTEN_ANSWERS[Math.floor(r() * WRITTEN_ANSWERS.length)],
      isCorrect: false,
    };
  }
  const right = r() < pRight;
  return right
    ? { answer: q.correctAnswer, isCorrect: true }
    : { answer: wrongAnswer(q, r), isCorrect: false };
}

/** The phase a session is in right now, read the way the teacher sees it. */
export function sessionPhase(session: Doc, now: number): FillPhase {
  const status = session.status;
  const openAt = typeof session.openAt === 'number' ? session.openAt : null;
  if (status === 'ended' || status === 'inactive') return 'ended';
  if (openAt !== null && openAt > now) return 'scheduled';
  if (status === 'paused') return 'paused';
  const dueAt = typeof session.dueAt === 'number' ? session.dueAt : null;
  if (dueAt !== null && dueAt < now) return 'ended';
  return 'live';
}

/** One student's state: past runs are mostly done, live runs are a mix. */
export function pickState(
  phase: FillPhase,
  uid: string,
  sessionId: string
): WorkState {
  if (phase === 'scheduled') return 'none';
  const r = rng(`state:${sessionId}:${uid}`)();
  const diligence = studentDiligence(uid);
  if (phase === 'ended') {
    const missing = 0.03 + (1 - diligence) * 0.1;
    if (r < missing) return 'none';
    if (r < missing + 0.03) return 'progress';
    return r > 1 - (1 - diligence) * 0.22 ? 'late' : 'done';
  }
  const notStarted = phase === 'paused' ? 0.3 : 0.25 + (1 - diligence) * 0.15;
  if (r < notStarted) return 'none';
  if (r < notStarted + (phase === 'paused' ? 0.4 : 0.3)) return 'progress';
  return 'done';
}

export interface PlannedWork {
  uid: string;
  state: WorkState;
  data: Doc;
  /** Docs under the student's doc, by path below it. */
  children?: Record<string, Doc>;
}

/** Builds each student's response doc; `none` students get no doc, like a student who never opened it. */
export function planWork(input: {
  kind: FillKind;
  sessionId: string;
  session: Doc;
  key: FillKeyQuestion[];
  students: FillStudent[];
  teacherUid: string;
  now: number;
}): PlannedWork[] {
  const { kind, sessionId, session, key, students, teacherUid, now } = input;
  const phase = sessionPhase(session, now);
  const dueAt =
    typeof session.dueAt === 'number'
      ? session.dueAt
      : phase === 'ended'
        ? now - DAY
        : now + 2 * DAY;
  const openAt =
    typeof session.openAt === 'number'
      ? session.openAt
      : typeof session.createdAt === 'number'
        ? session.createdAt
        : dueAt - 6 * DAY;
  const out: PlannedWork[] = [];
  for (const st of students) {
    const state = pickState(phase, st.uid, sessionId);
    if (state === 'none') continue;
    const r = rng(`work:${sessionId}:${st.uid}`);
    const live = phase === 'live' || phase === 'paused';
    // Live work happened in the last hour; past work landed before the due date, or after it when late.
    const doneAt = live
      ? now - Math.floor((5 + r() * 50) * MINUTE)
      : state === 'late'
        ? Math.min(now - HOUR, dueAt + Math.floor((1 + r() * 2) * DAY))
        : clamp(
            dueAt - Math.floor(r() * 4 * DAY) - HOUR,
            openAt + HOUR,
            now - HOUR
          );
    const joinedAt = doneAt - Math.floor((12 + r() * 20) * MINUTE);
    const answered =
      state === 'progress' ? key.slice(0, Math.ceil(key.length / 2)) : key;
    const answers = answered.map((q, i) => {
      const a = answerFor(q, studentAbility(st.uid, q.target), r);
      return {
        questionId: q.id,
        answer: a.answer,
        answeredAt:
          joinedAt + Math.floor(((i + 1) / key.length) * (doneAt - joinedAt)),
        isCorrect: a.isCorrect,
      };
    });
    const where = {
      classId: st.classId,
      ...(st.classPeriod ? { classPeriod: st.classPeriod } : {}),
    };
    const inProgress = state === 'progress';
    if (kind === 'activity-wall') {
      // A post is there or it isn't; the doc id stands in as the post id when it is written.
      if (inProgress) continue;
      out.push({
        uid: st.uid,
        state,
        data: {
          activityId: session.activityId ?? '',
          type: 'text',
          content: WRITTEN_ANSWERS[Math.floor(r() * WRITTEN_ANSWERS.length)],
          authorUid: st.uid,
          isGuest: false,
          participantLabel:
            session.showNames === true && st.name ? st.name : 'Anonymous',
          submittedAt: doneAt,
          status: 'approved',
        },
      });
      continue;
    }
    if (kind === 'writing') {
      out.push(
        writingWork(
          st,
          state,
          { joinedAt, doneAt, live, key, teacherUid, now },
          r
        )
      );
      continue;
    }
    if (kind === 'mini-app') {
      // An app has no saved progress: a student has submitted once or not at all.
      if (inProgress) continue;
      const graded = answers.map((a, i) => ({
        id: a.questionId,
        answer: a.answer,
        correct: a.isCorrect,
        earned: a.isCorrect ? (key[i].points ?? 1) : 0,
        points: key[i].points ?? 1,
        gradedBy: 'server',
      }));
      const score = graded.reduce((n, g) => n + g.earned, 0);
      const maxScore = graded.reduce((n, g) => n + g.points, 0);
      const items = answers.map((a) => ({
        id: a.questionId,
        answer: a.answer,
      }));
      out.push({
        uid: st.uid,
        state,
        data: {
          submittedAt: doneAt,
          studentUid: st.uid,
          payload: { items },
          attemptCount: 1,
          best: {
            score,
            maxScore,
            attemptNo: 1,
            gradedBy: 'server',
            items: graded.map((g) => ({
              id: g.id,
              correct: g.correct,
              by: 'server',
            })),
          },
          lastSubmittedAt: doneAt,
        },
        children: {
          'attempts/1': {
            attemptNo: 1,
            submittedAt: doneAt,
            studentUid: st.uid,
            kind: 'result',
            payload: { items },
            items: graded,
            score,
            maxScore,
            gradedBy: 'server',
          },
        },
      });
      continue;
    }
    if (kind === 'flashcards') {
      // A Check taken as a multiple choice test; the server grades on submit, so done work carries its grade.
      const at = (i: number) => answers[i]?.answeredAt ?? doneAt;
      out.push({
        uid: st.uid,
        state,
        data: {
          classId: st.classId,
          cards: Object.fromEntries(
            answers.map((a, i) => [
              a.questionId,
              {
                s: a.isCorrect ? 1 : 0,
                due: at(i),
                c: a.isCorrect ? 1 : 0,
                w: a.isCorrect ? 0 : 1,
              },
            ])
          ),
          starred: [],
          round: 1,
          studyMs: Math.max(MINUTE, doneAt - joinedAt),
          modesUsed: ['test'],
          tests: [],
          lastActiveAt: doneAt,
          attemptStartedAt: joinedAt,
          ...(inProgress
            ? {
                checkLog: Object.fromEntries(
                  answers.map((a) => [
                    a.questionId,
                    { response: a.answer, attempts: 1, done: false },
                  ])
                ),
              }
            : {
                submittedAt: doneAt,
                score: answers.filter((a) => a.isCorrect).length,
                total: key.length,
                answerLog: answers.map((a) => ({
                  cardId: a.questionId,
                  response: a.answer,
                  type: 'mc',
                  correct: a.isCorrect,
                })),
                completedAttempts: 1,
              }),
        },
      });
      continue;
    }
    if (kind === 'guided-learning') {
      out.push({
        uid: st.uid,
        state,
        data: {
          sessionId,
          studentUid: st.uid,
          studentAnonymousId: st.uid,
          ...where,
          startedAt: joinedAt,
          answers: answers.map(({ questionId, answer, isCorrect }) => ({
            stepId: questionId,
            answer,
            isCorrect,
          })),
          completedAt: inProgress ? null : doneAt,
          score: null,
        },
      });
      continue;
    }
    if (kind === 'video-activity') {
      out.push({
        uid: st.uid,
        state,
        data: {
          studentUid: st.uid,
          ...where,
          joinedAt,
          answers,
          completedAt: inProgress ? null : doneAt,
          score: null,
        },
      });
      continue;
    }
    const data: Doc = {
      studentUid: st.uid,
      ...where,
      joinedAt,
      lastWriteAt: admin.firestore.Timestamp.fromMillis(doneAt),
      status: inProgress ? 'in-progress' : 'completed',
      answers: answers.map(({ questionId, answer, answeredAt }) => ({
        questionId,
        answer,
        answeredAt,
      })),
      score: null,
      submittedAt: inProgress ? null : doneAt,
      completedAttempts: inProgress ? 0 : 1,
      preSyncVersion: 0,
    };
    // Past written answers are mostly graded; a few wait so the grader has work.
    const written = key.filter((q) => q.type === 'free-response');
    if (!live && !inProgress && written.length > 0 && r() < 0.8) {
      data.grading = Object.fromEntries(
        written.map((q) => {
          const max = q.points ?? 1;
          return [
            q.id,
            {
              pointsAwarded: clamp(
                Math.round(
                  studentAbility(st.uid, q.target) * max + (r() - 0.5) * 2
                ),
                0,
                max
              ),
              gradedAt: Math.min(now - 30 * MINUTE, doneAt + DAY),
              gradedBy: teacherUid,
            },
          ];
        })
      );
    }
    out.push({ uid: st.uid, state, data });
  }
  return out;
}

/** One student's Writing piece: a draft in progress, or a submitted copy that past runs mostly grade and return. */
function writingWork(
  st: FillStudent,
  state: WorkState,
  t: {
    joinedAt: number;
    doneAt: number;
    live: boolean;
    key: FillKeyQuestion[];
    teacherUid: string;
    now: number;
  },
  r: Rand
): PlannedWork {
  const inProgress = state === 'progress';
  const sentences = Array.from(
    { length: inProgress ? 2 : 4 + Math.floor(r() * 3) },
    () => WRITTEN_ANSWERS[Math.floor(r() * WRITTEN_ANSWERS.length)]
  );
  const html = sentences.map((x) => `<p>${x}</p>`).join('');
  const wordCount = sentences.join(' ').split(/\s+/).length;
  const summary = {
    wordCount,
    savedAt: t.doneAt,
    writingMs: Math.max(MINUTE, t.doneAt - t.joinedAt),
    sessions: 1,
    pasteCount: 0,
    pastedChars: 0,
    untypedCount: 0,
    untypedChars: 0,
    awayMs: 0,
    awayCount: 0,
  };
  const base: Doc = {
    studentUid: st.uid,
    classId: st.classId,
    html,
    summary,
    saveCount: sentences.length,
    tabId: 'sample',
    logChunk: 0,
    startedAt: t.joinedAt,
    updatedAt: t.doneAt,
  };
  if (inProgress)
    return {
      uid: st.uid,
      state,
      data: { ...base, status: 'draft', draftCount: 0, draftSeq: 0 },
    };
  const max = t.key[0]?.points ?? 0;
  const draft: Doc = {
    number: 1,
    seq: 1,
    html,
    summary,
    turnedInAt: t.doneAt,
    turnedInBy: 'student',
    logMark: { chunk: 0, length: 0 },
  };
  const submitted: Doc = {
    ...base,
    status: 'turned-in',
    draftCount: 1,
    draftSeq: 1,
    latestDraftId: '1',
    turnedInAt: t.doneAt,
    turnedInBy: 'student',
  };
  // Past pieces are mostly scored and returned; a few wait so the grader has work.
  if (!t.live && max > 0 && r() < 0.8) {
    const gradedAt = Math.min(t.now - 30 * MINUTE, t.doneAt + DAY);
    const pointsAwarded = clamp(
      Math.round(
        studentAbility(st.uid, t.key[0]?.target) * max + (r() - 0.5) * 2
      ),
      0,
      max
    );
    const grade = {
      draftId: '1',
      draftNumber: 1,
      pointsAwarded,
      maxPoints: max,
      gradedAt,
    };
    return {
      uid: st.uid,
      state,
      data: { ...submitted, status: 'returned', returnedAt: gradedAt, grade },
      children: {
        'drafts/1': {
          ...draft,
          feedback: { pointsAwarded, gradedBy: t.teacherUid, gradedAt },
          feedbackAt: gradedAt,
          grade,
          returnedAt: gradedAt,
          returnKind: 'return',
        },
      },
    };
  }
  return {
    uid: st.uid,
    state,
    data: submitted,
    children: { 'drafts/1': draft },
  };
}

/** Students the session reaches in the sample classes, minus the real mock student. */
export async function sessionStudents(
  db: Firestore,
  orgId: string,
  session: Doc,
  sessionId: string,
  sampleSlugs: readonly string[],
  skipEmail: string,
  uidFor: (email: string) => string
): Promise<FillStudent[]> {
  const classIds = Array.isArray(session.classIds)
    ? session.classIds.filter((c): c is string => typeof c === 'string')
    : [];
  const periods = (session.classPeriodByClassId ?? {}) as Record<
    string,
    unknown
  >;
  const out: FillStudent[] = [];
  for (const classId of classIds.filter((c) => sampleSlugs.includes(c))) {
    const snap = await db
      .doc(`organizations/${orgId}/testClasses/${classId}`)
      .get();
    const emails: unknown = snap.get('memberEmails');
    if (!Array.isArray(emails)) continue;
    const names: unknown = snap.get('memberNames');
    const period = periods[classId];
    for (const e of emails) {
      if (typeof e !== 'string' || e.toLowerCase() === skipEmail) continue;
      const name = testMemberName(names, e.toLowerCase());
      out.push({
        uid: uidFor(e.toLowerCase()),
        email: e.toLowerCase(),
        classId,
        name: `${name.givenName} ${name.familyName}`.trim(),
        ...(typeof period === 'string' && period
          ? { classPeriod: period }
          : {}),
      });
    }
  }
  // Picked-students runs only reach the students holding a pointer.
  if (session.individualTargeting === true && out.length > 0) {
    const refs = out.map((s) =>
      db.doc(`student_assignments/${s.uid}/items/${sessionId}`)
    );
    const snaps = await db.getAll(...refs);
    return out.filter((_, i) => snaps[i].exists);
  }
  return out;
}

export interface FillResult {
  written: number;
  skipped: number;
  phase: FillPhase;
  /** Response keys still in progress on a live quiz, for the teacher's pause. */
  inProgressKeys: string[];
  /** Each reached student's state, `none` included. */
  states: { uid: string; email: string; classId: string; state: WorkState }[];
}

/** Writes work for students who have none yet, so a refill never overwrites live testing. */
export async function fillSession(
  db: Firestore,
  input: {
    kind: FillKind;
    sessionId: string;
    teacherUid: string;
    orgId: string;
    key: FillKeyQuestion[];
    sampleSlugs: readonly string[];
    skipEmail: string;
    uidFor: (email: string) => string;
    now: number;
    /** Replace work already there, for a sample rerun. */
    overwrite?: boolean;
    /** The student's doc id when it is not their uid (Mini Apps key by a per-assignment pseudonym). */
    docIdFor?: (uid: string, sessionId: string) => string;
  }
): Promise<FillResult> {
  const ref = db.collection(COLLECTION[input.kind]).doc(input.sessionId);
  const snap = await ref.get();
  const session = snap.data();
  if (!session || session.teacherUid !== input.teacherUid) {
    throw new Error('not-owner');
  }
  const students = await sessionStudents(
    db,
    input.orgId,
    session,
    input.sessionId,
    input.sampleSlugs,
    input.skipEmail,
    input.uidFor
  );
  const plan = planWork({
    kind: input.kind,
    sessionId: input.sessionId,
    session,
    key: input.key,
    students,
    teacherUid: input.teacherUid,
    now: input.now,
  });
  const responses = ref.collection(STUDENT_SUBCOLLECTION[input.kind]);
  const docOf = (uid: string) =>
    responses.doc(input.docIdFor ? input.docIdFor(uid, input.sessionId) : uid);
  const existing = new Set(
    plan.length > 0 && !input.overwrite
      ? (await db.getAll(...plan.map((w) => docOf(w.uid))))
          .filter((s) => s.exists)
          .map((s) => s.id)
      : []
  );
  let batch = db.batch();
  let n = 0;
  let written = 0;
  for (const w of plan) {
    const studentRef = docOf(w.uid);
    if (existing.has(studentRef.id)) continue;
    batch.set(
      studentRef,
      input.kind === 'activity-wall' ? { ...w.data, id: studentRef.id } : w.data
    );
    for (const [path, child] of Object.entries(w.children ?? {})) {
      batch.set(
        studentRef.collection(path.split('/')[0]).doc(path.split('/')[1]),
        child
      );
      n++;
    }
    written++;
    if (++n >= 400) {
      await batch.commit();
      batch = db.batch();
      n = 0;
    }
  }
  if (n > 0) await batch.commit();
  const phase = sessionPhase(session, input.now);
  const byUid = new Map(plan.map((w) => [w.uid, w.state]));
  return {
    states: students.map((st) => ({
      uid: st.uid,
      email: st.email,
      classId: st.classId,
      state: byUid.get(st.uid) ?? 'none',
    })),
    written,
    skipped: plan.length - written,
    phase,
    inProgressKeys:
      input.kind === 'quiz' && phase === 'live'
        ? plan
            .filter(
              (w) => w.state === 'progress' && !existing.has(docOf(w.uid).id)
            )
            .map((w) => w.uid)
        : [],
  };
}

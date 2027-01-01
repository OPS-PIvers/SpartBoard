import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import axios from 'axios';
import { randomUUID } from 'crypto';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { handleJoinPlcQuizSyncGroup } from './plcQuizSyncJoin';
import {
  authorizeDelegatedPrint,
  buildLiveDeps,
  type DelegatedPrintCaller,
  type TeammatePrintDeps,
  type TeammatePrintStudent,
  type TeammatePrintQuiz,
} from './getTeammatePrintContext';
import {
  analyzePaperQuiz,
  hasChoiceBlanks,
  isPaperBoxSize,
  isPaperBoxStyle,
  MAX_PAGE,
  matchingPairs,
  paperBlankLetters,
  planPaperBatch,
  paperRubricInputs,
  planPaperPages,
  type PaperBatchDoc,
  type PaperBatchSelection,
  type PaperQuestion,
  type PaperSheetPlan,
} from './paperBatchPlan';
import type { PaperRubric } from './paperRubricPlan';
import {
  PAPER_COPY_BUBBLES_FEATURE,
  PAPER_HANDWRITTEN_FEATURE,
  PAPER_SCORE_BUBBLES_FEATURE,
  PAPER_RUBRIC_PAGES_FEATURE,
  type PaperRowGroup,
} from './paperWrittenTypes';
import {
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
} from './secrets';
import { assertViewAsAllowed } from './viewAsGuard';
import { DRIVE_APP_FOLDER } from './devDriveWriteGuard';
import { isRecord } from './utils/guards';
import { invalid, parseId } from './utils/invalid';
import { mapLimited } from './utils/mapLimited';
import { studentsFromRosterFile } from './rosterFile';

const OFFLINE_GRANT_SECRETS = [
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
];

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_TIMEOUT_MS = 20000;
const APP_DRIVE_FOLDER = DRIVE_APP_FOLDER;
const QUIZ_DRIVE_FOLDER = 'Quizzes';

const MAX_ROSTERS = 40;
const MAX_STUDENTS_PER_ROSTER = 300;
const MAX_SPARES = 20;
const MAX_QUESTIONS = 500;
const ROSTER_READ_CONCURRENCY = 4;
const ASSIGNMENT_SCAN_LIMIT = 50;

const PAPER_PRINTED_ACTIVITY = 'paper_printed';

export interface TeammatePrintSelectionInput {
  rosterId: string;
  studentIds: string[];
}

export interface CreateTeammatePaperBatchInput {
  plcId: string;
  targetUid: string;
  plcQuizId: string;
  selections: TeammatePrintSelectionInput[];
  spareCount: number;
  written: boolean;
  groups?: boolean;
  blanks?: boolean;
  answersOnly?: boolean;
  boxImageQuestionIds?: string[];
}

export interface WithdrawTeammatePaperBatchInput {
  plcId: string;
  targetUid: string;
  plcQuizId: string;
  batchId: string;
}

export interface TeammateTestPaperRow {
  row: number;
  questionId: string;
  text: string;
  choices: string[];
  written?: true;
  group?: PaperRowGroup;
  part?: string;
  selectCount?: number;
  terms?: string[];
  partChoices?: number[];
  choicePictures?: ({ url: string; alt?: string; only?: true } | null)[];
}

function choicePicturesFor(
  q: PaperQuestion,
  choices: readonly string[]
): TeammateTestPaperRow['choicePictures'] {
  const out = choices.map((c) => {
    const url = q.answerImages?.find((a) => a.text.trim() === c.trim())?.url;
    if (!url) return null;
    const only = q.imageOnlyAnswers?.find((a) => a.text.trim() === c.trim());
    if (!only) return { url };
    return only.alt
      ? { url, alt: only.alt, only: true as const }
      : { url, only: true as const };
  });
  return out.some(Boolean) ? out : undefined;
}

function letteredBlanks(text: string): string {
  const runs = text.match(/_{2,}/g)?.length ?? 0;
  if (runs < 2) return text;
  let i = 0;
  return text.replace(
    /_{2,}/g,
    (run) => `${run} (${String.fromCharCode(97 + i++)})`
  );
}

const testPaperRow = (
  row: number,
  q: PaperQuestion,
  choices: string[]
): TeammateTestPaperRow => {
  const pictures = choicePicturesFor(q, choices);
  return {
    row,
    questionId: q.id,
    text: q.text ?? '',
    choices,
    ...(pictures ? { choicePictures: pictures } : {}),
  };
};

const PART_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function withPartLabels(
  rows: TeammateTestPaperRow[],
  questionsById: ReadonlyMap<string, PaperQuestion>
): TeammateTestPaperRow[] {
  const groupOf = (row: TeammateTestPaperRow) =>
    questionsById.get(row.questionId)?.partGroup;
  return rows.map((row) => {
    const group = groupOf(row);
    const members = group ? rows.filter((r) => groupOf(r) === group) : [];
    return members.length > 1
      ? { ...row, part: PART_LETTERS[members.indexOf(row)] }
      : row;
  });
}

export interface PendingQuizCopy {
  groupId: string;
  plcId: string;
  plcQuizId: string;
  title: string;
  requestedByName: string;
  requestedAt: number;
}

export interface CreateTeammatePaperBatchResult {
  batch: PaperBatchDoc & {
    printedByUid: string;
    printedByName: string;
    printedAt: number;
    pendingQuizCopy?: PendingQuizCopy;
  };
  sheets: PaperSheetPlan[];
  quizTitle: string;
  printedForTeacherName: string;
  testPaper: TeammateTestPaperRow[];
  blankAnswers?: Record<string, string[]>;
  rubrics?: Record<string, PaperRubric>;
  createdCopy: boolean;
  pendingCopy: boolean;
}

export interface TeammatePrintWriteDeps extends TeammatePrintDeps {
  writeDriveJson: (
    accessToken: string,
    fileName: string,
    content: string
  ) => Promise<string>;
  trashDriveFile: (accessToken: string, fileId: string) => Promise<void>;
  isFeatureGranted?: (
    featureId: string,
    email: string | null,
    uid: string
  ) => Promise<boolean>;
}

function parseSelection(raw: unknown): TeammatePrintSelectionInput {
  if (!isRecord(raw)) return invalid('Malformed class selection.');
  const studentIds = Array.isArray(raw.studentIds) ? raw.studentIds : [];
  if (studentIds.length > MAX_STUDENTS_PER_ROSTER)
    invalid('Too many students in one class.');
  return {
    rosterId: parseId(raw.rosterId, 'rosterId'),
    studentIds: studentIds.map((id) => parseId(id, 'studentId')),
  };
}

export function parseCreateTeammatePaperBatchInput(
  raw: unknown
): CreateTeammatePaperBatchInput {
  if (!isRecord(raw)) return invalid('Malformed request.');
  const selections = Array.isArray(raw.selections) ? raw.selections : [];
  if (selections.length > MAX_ROSTERS) invalid('Too many classes selected.');
  const spareCount = typeof raw.spareCount === 'number' ? raw.spareCount : 0;
  if (
    !Number.isInteger(spareCount) ||
    spareCount < 0 ||
    spareCount > MAX_SPARES
  )
    invalid(`spareCount must be a whole number from 0 to ${MAX_SPARES}.`);
  return {
    plcId: parseId(raw.plcId, 'plcId'),
    targetUid: parseId(raw.targetUid, 'targetUid'),
    plcQuizId: parseId(raw.plcQuizId, 'plcQuizId'),
    selections: selections.map(parseSelection),
    spareCount,
    written: raw.written === true,
    groups: raw.groups === true,
    blanks: raw.blanks === true,
    answersOnly: raw.answersOnly === true,
    boxImageQuestionIds: Array.isArray(raw.boxImageQuestionIds)
      ? raw.boxImageQuestionIds
          .filter((id): id is string => typeof id === 'string')
          .slice(0, MAX_QUESTIONS)
      : [],
  };
}

export function parseWithdrawTeammatePaperBatchInput(
  raw: unknown
): WithdrawTeammatePaperBatchInput {
  if (!isRecord(raw)) return invalid('Malformed request.');
  return {
    plcId: parseId(raw.plcId, 'plcId'),
    targetUid: parseId(raw.targetUid, 'targetUid'),
    plcQuizId: parseId(raw.plcQuizId, 'plcQuizId'),
    batchId: parseId(raw.batchId, 'batchId'),
  };
}

interface ResolvedRoster {
  id: string;
  name: string;
  studentCount: number;
  students: Array<TeammatePrintStudent>;
}

function toPrintStudent(raw: unknown): TeammatePrintStudent | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id) return null;
  return {
    id: raw.id,
    firstName: typeof raw.firstName === 'string' ? raw.firstName : '',
    lastName: typeof raw.lastName === 'string' ? raw.lastName : '',
  };
}

async function readTargetRosters(
  targetRef: admin.firestore.DocumentReference,
  accessToken: string | null,
  deps: TeammatePrintWriteDeps
): Promise<ResolvedRoster[]> {
  const snaps = await targetRef.collection('rosters').limit(MAX_ROSTERS).get();
  return mapLimited(
    snaps.docs,
    ROSTER_READ_CONCURRENCY,
    async (snap): Promise<ResolvedRoster> => {
      const data = snap.data() ?? {};
      const base = {
        id: snap.id,
        name: typeof data.name === 'string' ? data.name : '',
        studentCount:
          typeof data.studentCount === 'number' ? data.studentCount : 0,
      };
      const fileId =
        typeof data.driveFileId === 'string' ? data.driveFileId : null;
      if (!accessToken || !fileId) return { ...base, students: [] };
      try {
        const body = await deps.readDriveJson(accessToken, fileId);
        return {
          ...base,
          students: studentsFromRosterFile(body)
            .slice(0, MAX_STUDENTS_PER_ROSTER)
            .map(toPrintStudent)
            .filter((s): s is NonNullable<typeof s> => s !== null),
        };
      } catch {
        return { ...base, students: [] };
      }
    }
  );
}

const stringsIn = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? raw.filter((c): c is string => typeof c === 'string')
    : [];

function toPaperQuestion(raw: unknown): PaperQuestion | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id) return null;
  return {
    id: raw.id,
    type: typeof raw.type === 'string' ? raw.type : '',
    text: typeof raw.text === 'string' ? raw.text : '',
    correctAnswer:
      typeof raw.correctAnswer === 'string' ? raw.correctAnswer : '',
    incorrectAnswers: Array.isArray(raw.incorrectAnswers)
      ? raw.incorrectAnswers.filter((c): c is string => typeof c === 'string')
      : [],
    ...(Array.isArray(raw.optionOrder) &&
    raw.optionOrder.every((i) => typeof i === 'number')
      ? { optionOrder: raw.optionOrder }
      : {}),
    ...(raw.paperOwnTest === true ? { paperOwnTest: true } : {}),
    ...(raw.keepOptionOrder === true ? { keepOptionOrder: true } : {}),
    ...(typeof raw.partGroup === 'string' && raw.partGroup
      ? { partGroup: raw.partGroup }
      : {}),
    ...(typeof raw.selectCount === 'number' && raw.selectCount >= 1
      ? { selectCount: raw.selectCount }
      : {}),
    ...(Array.isArray(raw.matchingDistractors)
      ? {
          matchingDistractors: raw.matchingDistractors.filter(
            (c): c is string => typeof c === 'string'
          ),
        }
      : {}),
    ...(raw.blankType === 'dropdown' || raw.blankType === 'drag'
      ? { blankType: raw.blankType }
      : {}),
    ...(Array.isArray(raw.blankChoices)
      ? {
          blankChoices: raw.blankChoices.map((b) => ({
            choices: isRecord(b) ? stringsIn(b.choices) : [],
          })),
        }
      : {}),
    ...(Array.isArray(raw.wordBank)
      ? { wordBank: stringsIn(raw.wordBank) }
      : {}),
    ...(raw.recording ? { recording: true } : {}),
    ...(raw.teacherScored === true ? { teacherScored: true } : {}),
    ...(Array.isArray(raw.answerImages)
      ? {
          answerImages: raw.answerImages.flatMap((a) =>
            isRecord(a) &&
            typeof a.text === 'string' &&
            typeof a.url === 'string' &&
            a.url.startsWith('https://')
              ? [{ text: a.text, url: a.url }]
              : []
          ),
        }
      : {}),
    ...(Array.isArray(raw.imageOnlyAnswers)
      ? {
          imageOnlyAnswers: raw.imageOnlyAnswers.flatMap((a) =>
            isRecord(a) && typeof a.text === 'string'
              ? [
                  typeof a.alt === 'string' && a.alt.trim()
                    ? { text: a.text, alt: a.alt.trim() }
                    : { text: a.text },
                ]
              : []
          ),
        }
      : {}),
    ...(typeof raw.maxWords === 'number' ? { maxWords: raw.maxWords } : {}),
    ...(typeof raw.points === 'number' && Number.isFinite(raw.points)
      ? { points: raw.points }
      : {}),
    ...(isRecord(raw.rubricSnapshot)
      ? { rubricSnapshot: raw.rubricSnapshot }
      : {}),
    ...(isPaperBoxSize(raw.paperBoxSize)
      ? { paperBoxSize: raw.paperBoxSize }
      : {}),
    ...(isPaperBoxStyle(raw.paperBoxStyle)
      ? { paperBoxStyle: raw.paperBoxStyle }
      : {}),
    ...(isRecord(raw.paperBoxImage) ? paperBoxImageOf(raw.paperBoxImage) : {}),
  };
}

function paperBoxImageOf(img: Record<string, unknown>): {
  paperBoxImage: NonNullable<PaperQuestion['paperBoxImage']>;
} {
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
  return {
    paperBoxImage: {
      id: str(img.id),
      source: str(img.source),
      driveFileId: str(img.driveFileId),
      url: str(img.url),
    },
  };
}

interface QuizContent extends Omit<TeammatePrintQuiz, 'id'> {
  version?: number;
}

function toQuizContent(raw: Record<string, unknown>): QuizContent {
  return {
    title: typeof raw.title === 'string' ? raw.title : '',
    questions: Array.isArray(raw.questions)
      ? raw.questions.slice(0, MAX_QUESTIONS)
      : [],
    ...(Array.isArray(raw.stimuli) ? { stimuli: raw.stimuli } : {}),
    ...(Array.isArray(raw.paperSheetStimuli)
      ? { paperSheetStimuli: raw.paperSheetStimuli }
      : {}),
    ...(Array.isArray(raw.sections) ? { sections: raw.sections } : {}),
    ...(Array.isArray(raw.order) ? { order: raw.order } : {}),
    ...(typeof raw.language === 'string' ? { language: raw.language } : {}),
    ...(typeof raw.version === 'number' ? { version: raw.version } : {}),
  };
}

const sanitizeDriveFileName = (title: string): string =>
  title.replace(/[/\\:*?"<>|]/g, '_').trim() || 'untitled';

async function createCopyForTarget(
  db: admin.firestore.Firestore,
  targetUid: string,
  plcId: string,
  plcQuizId: string,
  groupId: string,
  quizId: string,
  content: QuizContent,
  accessToken: string,
  deps: TeammatePrintWriteDeps,
  now: number
): Promise<{ quizId: string; created: boolean }> {
  const fileName = `${sanitizeDriveFileName(content.title)}.${quizId.slice(
    0,
    8
  )}.quiz.json`;
  const payload = {
    id: quizId,
    title: content.title,
    questions: content.questions,
    ...(content.stimuli?.length ? { stimuli: content.stimuli } : {}),
    ...(content.paperSheetStimuli?.length
      ? { paperSheetStimuli: content.paperSheetStimuli }
      : {}),
    ...(content.sections?.length ? { sections: content.sections } : {}),
    ...(content.order?.length ? { order: content.order } : {}),
    ...(content.language ? { language: content.language } : {}),
    createdAt: now,
    updatedAt: now,
  };

  let driveFileId: string;
  try {
    driveFileId = await deps.writeDriveJson(
      accessToken,
      fileName,
      JSON.stringify(payload, null, 2)
    );
  } catch {
    throw new HttpsError(
      'failed-precondition',
      'Could not save a copy of this quiz to their Google Drive.'
    );
  }

  const quizzesRef = db
    .collection('users')
    .doc(targetUid)
    .collection('quizzes');
  const quizRef = quizzesRef.doc(quizId);

  const claimedId = await db.runTransaction(async (tx) => {
    const existing = await tx.get(
      quizzesRef.where('sync.groupId', '==', groupId).limit(1)
    );
    const found = existing.docs[0];
    if (found) return found.id;
    tx.set(quizRef, {
      id: quizId,
      title: content.title,
      driveFileId,
      questionCount: content.questions.length,
      createdAt: now,
      updatedAt: now,
      ...(content.language ? { language: content.language } : {}),
      sync: { groupId, lastSyncedVersion: content.version ?? 1 },
    });
    return quizId;
  });

  if (claimedId !== quizId) {
    await deps.trashDriveFile(accessToken, driveFileId).catch(() => undefined);
    return { quizId: claimedId, created: false };
  }

  try {
    const join = await handleJoinPlcQuizSyncGroup(
      db,
      targetUid,
      plcId,
      plcQuizId
    );
    await quizRef
      .update({
        sync: {
          groupId: join.groupId,
          lastSyncedVersion: Math.max(join.version, content.version ?? 1),
        },
      })
      .catch(() => undefined);
  } catch (err) {
    await quizRef.delete().catch(() => undefined);
    await deps.trashDriveFile(accessToken, driveFileId).catch(() => undefined);
    throw err;
  }

  return { quizId, created: true };
}

async function writePaperPrintedActivity(
  db: admin.firestore.Firestore,
  plcId: string,
  plcQuizId: string,
  actorUid: string,
  actorName: string,
  quizTitle: string,
  targetName: string
): Promise<void> {
  try {
    const ref = db.collection('plcs').doc(plcId).collection('activity').doc();
    await ref.set({
      id: ref.id,
      type: PAPER_PRINTED_ACTIVITY,
      actorUid,
      actorName,
      targetType: 'paperBatch',
      targetId: plcQuizId,
      targetTitle: `${quizTitle} — ${targetName}`,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch {
    // The paper exists either way; an unlogged print is better than a failed one.
  }
}

export async function handleCreateTeammatePaperBatch(
  db: admin.firestore.Firestore,
  caller: DelegatedPrintCaller | null,
  raw: unknown,
  deps: TeammatePrintWriteDeps,
  now: number = Date.now()
): Promise<CreateTeammatePaperBatchResult> {
  const input = parseCreateTeammatePaperBatchInput(raw);
  const { groupId, targetName, callerName } = await authorizeDelegatedPrint(
    db,
    caller,
    input
  );
  const actor = caller as DelegatedPrintCaller;

  const targetRef = db.collection('users').doc(input.targetUid);
  const copySnap = await targetRef
    .collection('quizzes')
    .where('sync.groupId', '==', groupId)
    .limit(1)
    .get();
  const copy = copySnap.docs[0];

  let accessToken: string | null;
  try {
    accessToken = await deps.getAccessToken(input.targetUid);
  } catch {
    accessToken = null;
  }

  let canonicalContent: QuizContent | null = null;
  const canonical = async (): Promise<QuizContent> => {
    if (canonicalContent) return canonicalContent;
    const snap = await db.collection('synced_quizzes').doc(groupId).get();
    if (!snap.exists)
      throw new HttpsError('not-found', 'Synced quiz group not found.');
    canonicalContent = toQuizContent(snap.data() ?? {});
    return canonicalContent;
  };

  const copyToken = !copy && accessToken ? accessToken : null;
  const deferCopy = !copy && !accessToken;
  const quizId = copy ? copy.id : randomUUID();
  const driveFileId =
    copy && typeof copy.data().driveFileId === 'string'
      ? (copy.data().driveFileId as string)
      : null;

  let content: QuizContent | null = null;
  if (accessToken && driveFileId) {
    try {
      const body = await deps.readDriveJson(accessToken, driveFileId);
      if (isRecord(body)) content = toQuizContent(body);
    } catch {
      content = null;
    }
  }
  if (!content) content = await canonical();

  const loadedBoxImages = new Set(input.boxImageQuestionIds ?? []);
  const questions = content.questions
    .map(toPaperQuestion)
    .filter((q): q is PaperQuestion => q !== null)
    .map((q) => {
      if (!q.paperBoxImage || loadedBoxImages.has(q.id)) return q;
      const rest = { ...q };
      delete rest.paperBoxImage;
      return rest;
    });
  const writtenOn =
    input.written &&
    !!deps.isFeatureGranted &&
    (await deps.isFeatureGranted(
      PAPER_HANDWRITTEN_FEATURE,
      actor.email ?? null,
      actor.uid
    ));
  const rubricOn =
    writtenOn &&
    !!deps.isFeatureGranted &&
    (await deps.isFeatureGranted(
      PAPER_RUBRIC_PAGES_FEATURE,
      actor.email ?? null,
      actor.uid
    ));
  const scoreOn =
    writtenOn &&
    !!deps.isFeatureGranted &&
    (await deps.isFeatureGranted(
      PAPER_SCORE_BUBBLES_FEATURE,
      actor.email ?? null,
      actor.uid
    ));
  const blanksOn =
    input.groups === true &&
    input.blanks === true &&
    !input.answersOnly &&
    !!deps.isFeatureGranted &&
    (await deps.isFeatureGranted(
      PAPER_COPY_BUBBLES_FEATURE,
      actor.email ?? null,
      actor.uid
    ));
  const analysis = analyzePaperQuiz(questions, {
    written: writtenOn,
    scoreBubbles: scoreOn,
    rubricPages: rubricOn,
    fib: true,
    sections: content.sections,
    order: content.order,
    groups: input.groups === true,
    blanks: blanksOn,
  });
  if (analysis.writtenRefusals.length > 0)
    throw new HttpsError(
      'failed-precondition',
      `Written questions in an "answer any" section cannot print on paper: ${analysis.writtenRefusals.join('; ')}`
    );
  if (
    analysis.rows.length === 0 &&
    analysis.written.length === 0 &&
    analysis.groups.length === 0
  )
    throw new HttpsError(
      'failed-precondition',
      'This quiz has no multiple-choice questions to bubble.'
    );
  const columnsPerPage = content.paperSheetStimuli?.length ? 1 : 2;
  let pageMaps: PaperBatchDoc['pageMaps'];
  if (analysis.written.length > 0 || analysis.groups.length > 0) {
    const pages = planPaperPages({
      entries: analysis.entries,
      grid: columnsPerPage,
      stems: true,
      rubrics: paperRubricInputs(analysis),
    });
    if (!pages.ok)
      throw new HttpsError(
        'failed-precondition',
        `This test needs ${pages.pageCount} pages per student; the most a sheet can carry is ${MAX_PAGE}.`
      );
    pageMaps = pages.pageMaps;
  }
  const questionsById = new Map(questions.map((q) => [q.id, q]));
  const sheetQuestions = [...analysis.rows, ...analysis.groups].flatMap((r) => {
    const q = questionsById.get(r.questionId);
    return q ? [q] : [];
  });

  const rosters = await readTargetRosters(targetRef, accessToken, deps);
  const rosterById = new Map(rosters.map((r) => [r.id, r]));
  const selections: PaperBatchSelection[] = [];
  let unnamedSpares = 0;
  for (const selection of input.selections) {
    const roster = rosterById.get(selection.rosterId);
    if (!roster)
      throw new HttpsError(
        'not-found',
        'One of those classes no longer exists.'
      );
    if (roster.students.length === 0) {
      unnamedSpares += Math.max(0, roster.studentCount);
      selections.push({
        roster: { id: roster.id, name: roster.name },
        students: [],
      });
      continue;
    }
    const wanted = new Set(selection.studentIds);
    selections.push({
      roster: { id: roster.id, name: roster.name },
      students: roster.students.filter((s) => wanted.has(s.id)),
    });
  }
  const spareCount = input.spareCount + unnamedSpares;
  if (selections.every((s) => s.students.length === 0) && spareCount === 0)
    throw new HttpsError(
      'failed-precondition',
      'Pick at least one student or spare sheet.'
    );

  const batchId = randomUUID();
  let planned: ReturnType<typeof planPaperBatch>;
  try {
    planned = planPaperBatch({
      batchId,
      quizId,
      selections,
      questionCount: analysis.rows.length + analysis.groups.length,
      choiceCount: analysis.sheetChoiceCount,
      spareCount,
      includeKeySheet: false,
      questions: sheetQuestions,
      ...(columnsPerPage === 1 ? { columnsPerPage: 1 as const } : {}),
      ...(pageMaps ? { pageMaps } : {}),
      ...(input.answersOnly ? { answersOnly: true as const } : {}),
      ...(blanksOn && questions.some(hasChoiceBlanks)
        ? { blankChoices: true as const }
        : {}),
      createdAt: now,
    });
  } catch (err) {
    throw new HttpsError(
      'failed-precondition',
      err instanceof RangeError
        ? err.message
        : 'Could not lay out that print run.'
    );
  }

  let effectiveQuizId = quizId;
  let createdCopy = false;
  if (copyToken) {
    const claim = await createCopyForTarget(
      db,
      input.targetUid,
      input.plcId,
      input.plcQuizId,
      groupId,
      quizId,
      content,
      copyToken,
      deps,
      now
    );
    effectiveQuizId = claim.quizId;
    createdCopy = claim.created;
  }

  const batch = {
    ...planned.batch,
    quizId: effectiveQuizId,
    printedByUid: actor.uid,
    printedByName: callerName,
    printedAt: now,
    ...(deferCopy
      ? {
          pendingQuizCopy: {
            groupId,
            plcId: input.plcId,
            plcQuizId: input.plcQuizId,
            title: content.title,
            requestedByName: callerName,
            requestedAt: now,
          },
        }
      : {}),
  };
  await targetRef.collection('paper_batches').doc(batchId).set(batch);

  await writePaperPrintedActivity(
    db,
    input.plcId,
    input.plcQuizId,
    actor.uid,
    callerName,
    content.title,
    targetName
  );

  const choicesOf = (q: PaperQuestion): string[] =>
    planned.batch.choiceOrder?.[q.id] ?? [
      q.correctAnswer,
      ...(q.incorrectAnswers ?? []),
    ];
  const testPaper: TeammateTestPaperRow[] = pageMaps
    ? analysis.entries.flatMap((e): TeammateTestPaperRow[] => {
        const q = questionsById.get(e.questionId);
        if (!q) return [];
        const row = Number(e.label);
        const text =
          q.type === 'FIB' ? letteredBlanks(q.text ?? '') : (q.text ?? '');
        if (e.kind === 'written')
          return [{ row, questionId: q.id, text, choices: [], written: true }];
        if (e.group) {
          return [
            {
              row,
              questionId: q.id,
              text,
              choices: choicesOf(q),
              group: e.group,
              ...(e.group === 'all' &&
              q.selectCount &&
              q.selectCount <= choicesOf(q).length
                ? { selectCount: q.selectCount }
                : {}),
              ...(e.group === 'match'
                ? { terms: matchingPairs(q.correctAnswer).map(([l]) => l) }
                : {}),
              ...(e.group === 'blank' ? { terms: paperBlankLetters(q) } : {}),
              ...(e.partChoices ? { partChoices: [...e.partChoices] } : {}),
            },
          ];
        }
        return [testPaperRow(row, q, choicesOf(q))];
      })
    : analysis.rows.flatMap((r): TeammateTestPaperRow[] => {
        const q = questionsById.get(r.questionId);
        return q ? [testPaperRow(r.row, q, choicesOf(q))] : [];
      });

  const blankAnswers: Record<string, string[]> = {};
  for (const e of pageMaps ? analysis.entries : []) {
    const q = questionsById.get(e.questionId);
    if (e.kind === 'written' && e.blanks && q?.type === 'FIB')
      blankAnswers[e.questionId] = q.correctAnswer.split('\u001F');
  }

  return {
    batch,
    sheets: planned.sheets,
    quizTitle: content.title,
    printedForTeacherName: targetName,
    testPaper: withPartLabels(testPaper, questionsById),
    ...(Object.keys(blankAnswers).length > 0 ? { blankAnswers } : {}),
    ...(pageMaps && analysis.rubrics.length > 0
      ? {
          rubrics: Object.fromEntries(
            analysis.rubrics.map((r) => [r.questionId, r.rubric])
          ),
        }
      : {}),
    createdCopy,
    pendingCopy: deferCopy,
  };
}

async function batchHasResponses(
  db: admin.firestore.Firestore,
  targetUid: string,
  quizId: string,
  batchId: string
): Promise<boolean> {
  const assignments = await db
    .collection('users')
    .doc(targetUid)
    .collection('quiz_assignments')
    .where('quizId', '==', quizId)
    .limit(ASSIGNMENT_SCAN_LIMIT)
    .get();
  for (const assignment of assignments.docs) {
    const hit = await db
      .collection('quiz_sessions')
      .doc(assignment.id)
      .collection('responses')
      .where('paperBatchId', '==', batchId)
      .limit(1)
      .get();
    if (!hit.empty) return true;
  }
  return false;
}

export async function handleWithdrawTeammatePaperBatch(
  db: admin.firestore.Firestore,
  caller: DelegatedPrintCaller | null,
  raw: unknown
): Promise<{ deleted: true }> {
  const input = parseWithdrawTeammatePaperBatchInput(raw);
  const { targetName } = await authorizeDelegatedPrint(db, caller, input, {
    requireTargetJoined: false,
  });
  const actor = caller as DelegatedPrintCaller;

  const batchRef = db
    .collection('users')
    .doc(input.targetUid)
    .collection('paper_batches')
    .doc(input.batchId);
  const batchSnap = await batchRef.get();
  if (!batchSnap.exists)
    throw new HttpsError('not-found', 'That print run no longer exists.');
  const batch = batchSnap.data() ?? {};

  if (batch.printedByUid !== actor.uid)
    throw new HttpsError(
      'permission-denied',
      `${targetName} can always remove this print run; you can only take back a stack you printed yourself.`
    );
  if (typeof batch.quizId !== 'string' || !batch.quizId)
    throw new HttpsError(
      'failed-precondition',
      'That print run is missing its quiz, so only its owner can remove it.'
    );
  if (await batchHasResponses(db, input.targetUid, batch.quizId, input.batchId))
    throw new HttpsError(
      'failed-precondition',
      `${targetName} has already scanned sheets from this run, so it cannot be removed.`
    );

  await batchRef.delete();
  return { deleted: true };
}

async function getOrCreateFolder(
  accessToken: string,
  name: string,
  parentId?: string
): Promise<string> {
  const escaped = name.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = [
    `name = '${escaped}'`,
    "mimeType = 'application/vnd.google-apps.folder'",
    'trashed = false',
    ...(parentId ? [`'${parentId}' in parents`] : []),
  ].join(' and ');
  const list = await axios.get<{ files?: Array<{ id: string }> }>(
    `${DRIVE_API}/files`,
    {
      params: { q, fields: 'files(id)' },
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: DRIVE_TIMEOUT_MS,
    }
  );
  const existing = list.data.files?.[0]?.id;
  if (existing) return existing;

  const created = await axios.post<{ id: string }>(
    `${DRIVE_API}/files`,
    {
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    },
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: DRIVE_TIMEOUT_MS,
    }
  );
  return created.data.id;
}

export function buildLiveWriteDeps(): TeammatePrintWriteDeps {
  return {
    ...buildLiveDeps(),
    writeDriveJson: async (accessToken, fileName, content) => {
      const appFolder = await getOrCreateFolder(accessToken, APP_DRIVE_FOLDER);
      const folderId = await getOrCreateFolder(
        accessToken,
        QUIZ_DRIVE_FOLDER,
        appFolder
      );
      const created = await axios.post<{ id: string }>(
        `${DRIVE_API}/files`,
        { name: fileName, parents: [folderId], mimeType: 'application/json' },
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: DRIVE_TIMEOUT_MS,
        }
      );
      await axios.patch(
        `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(created.data.id)}`,
        content,
        {
          params: { uploadType: 'media' },
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          timeout: DRIVE_TIMEOUT_MS,
        }
      );
      return created.data.id;
    },
    isFeatureGranted: async (featureId, email, uid) => {
      const { isGlobalFeatureGranted } = await import('./featureGrant');
      return isGlobalFeatureGranted(admin.firestore(), featureId, email, uid);
    },
    trashDriveFile: async (accessToken, fileId) => {
      await axios.patch(
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}`,
        { trashed: true },
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: DRIVE_TIMEOUT_MS,
        }
      );
    },
  };
}

export const createTeammatePaperBatchV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 300,
    cors: ALLOWED_ORIGINS,
    secrets: OFFLINE_GRANT_SECRETS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    return handleCreateTeammatePaperBatch(
      admin.firestore(),
      request.auth
        ? {
            uid: request.auth.uid,
            studentRole: request.auth.token.studentRole === true,
            anonymous:
              request.auth.token.firebase?.sign_in_provider === 'anonymous',
            email: request.auth.token.email ?? null,
            claims: request.auth.token,
          }
        : null,
      request.data,
      buildLiveWriteDeps()
    );
  }
);

export const withdrawTeammatePaperBatchV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    return handleWithdrawTeammatePaperBatch(
      admin.firestore(),
      request.auth
        ? {
            uid: request.auth.uid,
            studentRole: request.auth.token.studentRole === true,
            anonymous:
              request.auth.token.firebase?.sign_in_provider === 'anonymous',
            claims: request.auth.token,
          }
        : null,
      request.data
    );
  }
);

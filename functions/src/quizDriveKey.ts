import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import type { SessionContext } from './gradebook/gradeIndex';
import {
  keyQuestions,
  scoreQuizResponse,
  type QuizContext,
} from './gradebook/gradeRowMath';
import type { DriveQuizReader } from './paperRescore';
import { OPERATOR_ORG_ID, isRevokedMemberStatus } from './authz';
import { isStaffMemberData } from './districtStaff';
import {
  DRIVE_FILE_SCOPE,
  refreshGoogleAccessTokenForUid,
} from './googleOAuth';
import { downloadDriveFileById } from './driveDownload';
import {
  calcModifiedNeedsAnswer,
  parseCalcSpec,
  type CalcSpec,
} from './shared/quizCalculated';
import {
  randomSlots,
  recordsIn,
  slotBankKey,
  withCurrentKeys,
  type BankKeySource,
} from './quizKeyFixes';
import { savedLevel } from './quizAttemptLevel';
import {
  modifiedTextFor,
  type ServedModificationLevel,
} from './shared/quizModificationLevels';
import { syncedPointsOf, withSyncedPoints } from './shared/syncedPoints';
import { asRecord, asString, isRecord, stringsIn } from './utils/guards';
import { isShortId } from './utils/ids';

type Doc = Record<string, unknown>;

export interface AnswerKeyReader extends DriveQuizReader {
  verifiedEmail: (uid: string) => Promise<string | null>;
}

export const productionDriveReader = (
  db: admin.firestore.Firestore
): AnswerKeyReader => ({
  db,
  getAccessToken: async (uid) =>
    (await refreshGoogleAccessTokenForUid(uid, { scope: DRIVE_FILE_SCOPE }))
      .accessToken,
  downloadDriveFile: downloadDriveFileById,
  verifiedEmail: async (uid) => {
    const user = await admin.auth().getUser(uid);
    return user.emailVerified && user.email ? user.email.toLowerCase() : null;
  },
});

export const lacksAnswerKeys = (ctx: SessionContext): boolean =>
  ctx.quiz?.questions.some(
    (q) => q.type !== 'free-response' && q.correctAnswer === null
  ) === true;

export interface KeyedContext {
  ctx: SessionContext;
  forCopy: (copy: Doc) => SessionContext | null;
}

export const keptAsStored = (ctx: SessionContext): KeyedContext => ({
  ctx,
  forCopy: () => ctx,
});

export const ids = (list: unknown): string[] =>
  (Array.isArray(list) ? list : [])
    .map((q: unknown) => (typeof q === 'string' ? q : asRecord(q).id))
    .filter((id): id is string => typeof id === 'string');

async function readDriveJson(
  drive: AnswerKeyReader,
  token: string,
  fileId: unknown
): Promise<Doc> {
  if (typeof fileId !== 'string' || !fileId) throw new Error('No Drive file');
  const file = await drive.downloadDriveFile(token, fileId);
  const data: unknown = JSON.parse(file.toString('utf8'));
  if (!isRecord(data) || !Array.isArray(data.questions))
    throw new Error('No questions in the Drive file');
  return data;
}

const DISTRICT_EMAIL = /^[^@/]+@orono\.k12\.mn\.us$/;
const PLCS_CHECKED_BY_RULES = 3;

const isGlobalAdminDoc = (data: Doc | undefined): boolean =>
  !!data &&
  (data.source !== 'organizationMembersSync' ||
    (data.roleId === 'super_admin' && data.orgId === OPERATOR_ORG_ID));

async function canOpenSharedBank(
  drive: AnswerKeyReader,
  teacherUid: string,
  shared: Doc
): Promise<boolean> {
  if (shared.ownerUid === teacherUid) return true;
  const { db } = drive;
  const email = await drive.verifiedEmail(teacherUid);
  if (email) {
    const orgId = asString(shared.orgId) || OPERATOR_ORG_ID;
    const memberOf = (org: string) =>
      db
        .collection('organizations')
        .doc(org)
        .collection('members')
        .doc(email)
        .get();
    const [operatorMember, member, siteAdmin] = await Promise.all([
      memberOf(OPERATOR_ORG_ID),
      orgId === OPERATOR_ORG_ID ? null : memberOf(orgId),
      db.collection('admins').doc(email).get(),
    ]);
    if (
      [operatorMember, member].some((m) =>
        isRevokedMemberStatus(m?.data()?.status)
      )
    )
      return false;
    if (member) {
      if (
        isStaffMemberData(member.data()) ||
        isGlobalAdminDoc(siteAdmin.data())
      )
        return true;
    } else {
      if (
        DISTRICT_EMAIL.test(email) &&
        isStaffMemberData(operatorMember.data())
      )
        return true;
      if (siteAdmin.exists) return true;
    }
  }
  const plcs = await Promise.all(
    stringsIn(shared.plcIds)
      .slice(0, PLCS_CHECKED_BY_RULES)
      .filter(isShortId)
      .map((id) => db.collection('plcs').doc(id).get())
  );
  return plcs.some((plc) =>
    stringsIn(plc.data()?.memberUids).includes(teacherUid)
  );
}

async function sharedBankOwnerOk(
  db: admin.firestore.Firestore,
  teacherUid: string,
  slot: Doc,
  shared: Doc
): Promise<boolean> {
  const owner = asString(shared.ownerUid);
  const pinned = asString(slot.syncOwnerUid);
  if (pinned) return owner === pinned;
  const bankId = asString(slot.bankId);
  if (isShortId(bankId)) {
    const own = await db
      .collection('users')
      .doc(teacherUid)
      .collection('question_banks')
      .doc(bankId)
      .get();
    if (own.exists) return owner === teacherUid;
  }
  const districtItemId = asString(slot.districtItemId);
  if (districtItemId && shared.districtItemId === districtItemId) return true;
  if (!owner) return false;
  const plcIds = stringsIn(shared.plcIds);
  const plcs = await db
    .collection('plcs')
    .where('memberUids', 'array-contains', teacherUid)
    .get();
  return plcs.docs.some(
    (d) =>
      plcIds.includes(d.id) && stringsIn(d.data().memberUids).includes(owner)
  );
}

async function readBank(
  drive: AnswerKeyReader,
  token: string,
  teacherUid: string,
  slot: Doc
): Promise<BankKeySource> {
  const groupId = asString(slot.syncGroupId);
  if (groupId) {
    if (!isShortId(groupId)) throw new Error('Bad shared bank id');
    const shared = (
      await drive.db.collection('synced_question_banks').doc(groupId).get()
    ).data();
    if (
      !shared ||
      !Array.isArray(shared.questions) ||
      !(await canOpenSharedBank(drive, teacherUid, shared)) ||
      !(await sharedBankOwnerOk(drive.db, teacherUid, slot, shared))
    )
      throw new Error('Shared bank not available');
    return { questions: recordsIn(shared.questions), targets: shared.targets };
  }
  if (!isShortId(slot.bankId)) throw new Error('Bad bank id');
  const meta = (
    await drive.db
      .collection('users')
      .doc(teacherUid)
      .collection('question_banks')
      .doc(slot.bankId)
      .get()
  ).data();
  const bank = await readDriveJson(drive, token, meta?.driveFileId);
  return { questions: recordsIn(bank.questions), targets: bank.targets };
}

async function assignedQuestions(
  drive: AnswerKeyReader,
  teacherUid: string,
  assignment: Doc
): Promise<unknown[] | null> {
  if (!isShortId(assignment.quizId)) return null;
  const libraryFileId: unknown = (
    await drive.db
      .collection('users')
      .doc(teacherUid)
      .collection('quizzes')
      .doc(assignment.quizId)
      .get()
  ).data()?.driveFileId;
  if (typeof libraryFileId !== 'string' || !libraryFileId) return null;
  const usedFileId =
    assignment.resolvedDriveFileId ??
    assignment.frozenDriveFileId ??
    libraryFileId;
  const token = await drive.getAccessToken(teacherUid);
  const synced = syncedPointsOf(assignment);
  const readQuiz = async (fileId: unknown): Promise<Doc> => {
    const quiz = await readDriveJson(drive, token, fileId);
    return {
      ...quiz,
      questions: withSyncedPoints(
        quiz.questions as unknown[],
        fileId === libraryFileId ? quiz.updatedAt : 0,
        synced
      ),
    };
  };
  const [used, library] = await Promise.all([
    readQuiz(usedFileId),
    usedFileId === libraryFileId ? null : readQuiz(libraryFileId),
  ]);
  const questions = used.questions as unknown[];
  if (!library) return questions;
  const slots = new Map(randomSlots(library).map((s) => [slotBankKey(s), s]));
  const banks = new Map(
    await Promise.all(
      [...slots].map(
        async ([key, slot]) =>
          [key, await readBank(drive, token, teacherUid, slot)] as const
      )
    )
  );
  return withCurrentKeys(
    questions,
    library,
    banks,
    !assignment.resolvedDriveFileId
  );
}

const parsedCalc = (q: Doc): CalcSpec | undefined =>
  q.type === 'FIB' ? parseCalcSpec(q.calc) : undefined;

function withServedCalcAnswers(raw: unknown): unknown {
  const q = asRecord(raw);
  const calc = parsedCalc(q);
  if (!calc) return raw;
  const kept: CalcSpec = { ...calc };
  delete kept.level2Answer;
  if (
    !calcModifiedNeedsAnswer(asString(q.modifiedText), calc, asString(q.text))
  )
    delete kept.modifiedAnswer;
  return { ...q, calc: kept };
}

function sameCalcAsServed(
  key: Doc,
  shown: Doc | undefined,
  level: ServedModificationLevel | null
): boolean {
  if (!shown) return true;
  const calc = parsedCalc(key);
  if (!calc) return typeof shown.calcSeed !== 'string';
  const drawn = (variables: unknown): string =>
    JSON.stringify(
      recordsIn(variables).map((v) => [v.name, v.min, v.max, v.decimals])
    );
  if (
    shown.calcSeed !== calc.seed ||
    drawn(shown.calcVariables) !== drawn(calc.variables)
  )
    return false;
  const textAt = (q: Doc, level: ServedModificationLevel): string =>
    modifiedTextFor(q, level)?.trim() ?? '';
  if (level !== null) return textAt(key, level) === textAt(shown, level);
  return ([1, 2] as const).every((l) => {
    const seen = textAt(shown, l);
    return seen === '' || textAt(key, l) === seen;
  });
}

function copyScorer(
  ctx: SessionContext,
  keyed: QuizContext,
  raw: readonly unknown[],
  bankDraw: boolean
): (copy: Doc) => SessionContext | null {
  const keys = new Map(raw.map((q) => [asRecord(q).id, asRecord(q)] as const));
  const shown = new Map(
    recordsIn(ctx.session.publicQuestions).map((q) => [q.id, q] as const)
  );
  const publicIds = ids([...shown.values()]);
  const typeChanged = [...shown].some(
    ([id, q]) => keys.has(id) && keys.get(id)?.type !== q.type
  );
  return (copy) => {
    if (typeChanged) return null;
    const uid = String(copy.studentUid);
    const own = ids(copy.servedQuestionIds);
    const subset = own.length > 0 ? own : keyed.overrideQuestionIds(uid);
    if (subset.length === 0 && bankDraw) return null;
    const served = subset.length > 0 ? subset : publicIds;
    if (served.length === 0) return null;
    const level = ctx.session.sessionMode === 'student' ? savedLevel(copy) : 0;
    for (const id of served) {
      const key = keys.get(id);
      if (!key || !sameCalcAsServed(key, shown.get(id), level)) return null;
    }
    const given = new Set([...publicIds, ...served]);
    const quiz: QuizContext = {
      ...keyed,
      questions: keyed.questions.filter((q) => given.has(q.id)),
    };
    return withQuiz(ctx, quiz);
  };
}

const withQuiz = (ctx: SessionContext, quiz: QuizContext): SessionContext => ({
  ...ctx,
  quiz,
  score: (_uid, response, docId) =>
    scoreQuizResponse(ctx.session, response, quiz, docId),
});

export async function withDriveKey(
  drive: AnswerKeyReader,
  ctx: SessionContext
): Promise<KeyedContext> {
  const unchanged = keptAsStored(ctx);
  const quiz = ctx.quiz;
  const teacherUid = ctx.session.teacherUid;
  if (!quiz || typeof teacherUid !== 'string') return unchanged;
  const assignmentRef = drive.db
    .collection('users')
    .doc(teacherUid)
    .collection('quiz_assignments')
    .doc(
      isShortId(ctx.session.assignmentId)
        ? ctx.session.assignmentId
        : ctx.sessionId
    );
  const [assignmentSnap, keySnap] = await Promise.all([
    assignmentRef.get(),
    assignmentRef.collection('key').doc('answers').get(),
  ]);
  if (keySnap.exists) return unchanged;
  const assignment = assignmentSnap.data() ?? {};
  let raw: unknown[] | null = null;
  try {
    raw = await assignedQuestions(drive, teacherUid, assignment);
  } catch (err) {
    logger.warn('quizDriveKey: quiz file unreadable', {
      sessionId: ctx.sessionId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  if (!raw) return unchanged;
  const keyed: QuizContext = {
    ...quiz,
    questions: keyQuestions(
      raw.map(withServedCalcAnswers),
      assignment.questionSnapshot,
      ctx.session.publicQuestions
    ),
  };
  const bankDraw =
    !!assignment.resolvedDriveFileId ||
    recordsIn(ctx.session.bankSlots).length > 0;
  return {
    ctx: withQuiz(ctx, keyed),
    forCopy: copyScorer(ctx, keyed, raw, bankDraw),
  };
}

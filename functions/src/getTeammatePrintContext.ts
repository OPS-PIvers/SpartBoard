import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import {
  PAPER_SETTINGS_PATH,
  isPaperSheetsEnabled,
  paperSheetsOff,
} from './paperAnswerSheetsSettings';
import axios from 'axios';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import {
  DRIVE_FILE_SCOPE,
  refreshGoogleAccessTokenForUid,
} from './googleOAuth';
import {
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
} from './secrets';
import { assertViewAsAllowed } from './viewAsGuard';
import { isLiveCaller } from './authz';
import { isGroupLinkedToPlc, type LinkSnap } from './plcSyncJoinGuards';

export const PLC_CREATORS = 'plcCreators';
export const PLC_CREATORS_BACKFILL_PATH = 'plcCreatorsMeta/backfill';

const OFFLINE_GRANT_SECRETS = [
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
];

export { PAPER_SETTINGS_PATH };

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_TIMEOUT_MS = 20000;

const MAX_ID_LENGTH = 128;
const MAX_ROSTERS = 40;
const MAX_STUDENTS_PER_ROSTER = 300;
const MAX_QUESTIONS = 500;
const ROSTER_READ_CONCURRENCY = 4;
const BATCH_SCAN_LIMIT = 50;

export interface DelegatedPrintCaller {
  uid: string;
  studentRole: boolean;
  anonymous: boolean;
  email?: string | null;
  claims?: unknown;
}

export interface GetTeammatePrintContextInput {
  plcId: string;
  targetUid: string;
  plcQuizId: string;
}

export interface TeammatePrintStudent {
  id: string;
  firstName: string;
  lastName: string;
}

export interface TeammatePrintRoster {
  id: string;
  name: string;
  studentCount: number;
  students: TeammatePrintStudent[];
  loadError?: string;
}

export interface TeammatePrintQuiz {
  id: string;
  title: string;
  questions: unknown[];
  stimuli?: unknown[];
  paperSheetStimuli?: unknown[];
  sections?: unknown[];
  order?: unknown[];
  language?: string;
}

export interface TeammatePrintBatchSummary {
  id: string;
  createdAt: number;
  sheetCount: number;
  printedByName: string | null;
}

export interface TeammatePrintContext {
  targetUid: string;
  targetName: string;
  hasCopy: boolean;
  quizId: string | null;
  driveReachable: boolean;
  contentSource: 'drive' | 'synced-group';
  quiz: TeammatePrintQuiz;
  rosters: TeammatePrintRoster[];
  existingBatches: TeammatePrintBatchSummary[];
  blocked: null;
}

export interface TeammatePrintDeps {
  getAccessToken: (uid: string) => Promise<string>;
  readDriveJson: (accessToken: string, fileId: string) => Promise<unknown>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function invalid(message: string): never {
  throw new HttpsError('invalid-argument', message);
}

const parseId = (value: unknown, label: string): string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= MAX_ID_LENGTH &&
  !value.includes('/')
    ? value
    : invalid(`${label} is required.`);

export function parseGetTeammatePrintContextInput(
  raw: unknown
): GetTeammatePrintContextInput {
  if (!isRecord(raw)) return invalid('Malformed request.');
  return {
    plcId: parseId(raw.plcId, 'plcId'),
    targetUid: parseId(raw.targetUid, 'targetUid'),
    plcQuizId: parseId(raw.plcQuizId, 'plcQuizId'),
  };
}

interface PlcMemberRecord {
  role?: unknown;
  status?: unknown;
  displayName?: unknown;
  email?: unknown;
}

const memberRecord = (
  plcData: Record<string, unknown>,
  uid: string
): PlcMemberRecord | null => {
  const members = plcData.members;
  if (!isRecord(members)) return null;
  const entry = members[uid];
  return isRecord(entry) ? entry : null;
};

const legacyMemberUids = (plcData: Record<string, unknown>): string[] =>
  Array.isArray(plcData.memberUids)
    ? plcData.memberUids.filter((u): u is string => typeof u === 'string')
    : [];

export function isCurrentPlcMember(
  plcData: Record<string, unknown>,
  uid: string
): boolean {
  if (!legacyMemberUids(plcData).includes(uid)) return false;
  const entry = memberRecord(plcData, uid);
  return !entry || entry.status !== 'removed';
}

export function canEditPlcContent(
  plcData: Record<string, unknown>,
  uid: string
): boolean {
  if (!legacyMemberUids(plcData).includes(uid)) return false;
  const entry = memberRecord(plcData, uid);
  return !entry || (entry.status !== 'removed' && entry.role !== 'viewer');
}

const memberName = (
  plcData: Record<string, unknown>,
  uid: string,
  fallback: string
): string => {
  const entry = memberRecord(plcData, uid);
  return (
    (typeof entry?.displayName === 'string' && entry.displayName) ||
    (typeof entry?.email === 'string' && entry.email) ||
    fallback
  );
};

export interface DelegatedPrintAuthorization {
  groupId: string;
  targetName: string;
  callerName: string;
}

const timeMs = (v: unknown): number | null =>
  typeof v === 'number'
    ? v
    : v && typeof (v as { toMillis?: unknown }).toMillis === 'function'
      ? (v as { toMillis(): number }).toMillis()
      : null;

export function legacyCreatorUid(root: Record<string, unknown>): string | null {
  const members = root.members;
  if (members && typeof members === 'object') {
    const created = timeMs(root.createdAt);
    let best: { uid: string; at: number } | null = null;
    let tied = false;
    for (const [uid, m] of Object.entries(members as Record<string, unknown>)) {
      if (!m || typeof m !== 'object') continue;
      const at = timeMs((m as { joinedAt?: unknown }).joinedAt);
      if (at === null) continue;
      if (created !== null && at === created) return uid;
      if (best && at === best.at) tied = true;
      if (!best || at < best.at) {
        best = { uid, at };
        tied = false;
      }
    }
    const lead = root.leadUid;
    if (
      tied &&
      typeof lead === 'string' &&
      lead &&
      Object.hasOwn(members, lead)
    )
      return lead;
    if (best) return best.uid;
  }
  const first: unknown = Array.isArray(root.memberUids)
    ? (root.memberUids as unknown[])[0]
    : null;
  return typeof first === 'string' && first ? first : null;
}

const createdAt = (snap: LinkSnap): number | undefined =>
  snap.createTime?.toMillis();

export async function targetJoinedPlc(
  db: admin.firestore.Firestore,
  input: GetTeammatePrintContextInput,
  plcSnap: LinkSnap,
  plcQuizSnap: LinkSnap,
  groupSnap: LinkSnap,
  { targetInGroup }: { targetInGroup: boolean }
): Promise<boolean> {
  const sharedByTarget = plcQuizSnap.data()?.sharedBy === input.targetUid;
  const madeForPlc = groupSnap.data()?.plcId === input.plcId;
  if (
    targetInGroup &&
    (sharedByTarget || madeForPlc) &&
    isGroupLinkedToPlc(input.plcId, plcSnap, plcQuizSnap, groupSnap)
  )
    return true;

  const [creatorSnap, backfillSnap] = await Promise.all([
    db.collection(PLC_CREATORS).doc(input.plcId).get(),
    db.doc(PLC_CREATORS_BACKFILL_PATH).get(),
  ]);
  const record = creatorSnap.data();
  const rootAt = createdAt(plcSnap);
  const recordFits =
    typeof record?.creatorUid === 'string' &&
    rootAt !== undefined &&
    record.rootCreateMs === rootAt;
  if (recordFits) {
    if (record.creatorUid === input.targetUid) return true;
  } else if (
    !creatorSnap.exists &&
    !backfillSnap.exists &&
    legacyCreatorUid(plcSnap.data() ?? {}) === input.targetUid
  ) {
    return true;
  }

  let email: string | null;
  try {
    const user = await admin.auth().getUser(input.targetUid);
    email = user.emailVerified && user.email ? user.email.toLowerCase() : null;
  } catch (err) {
    if ((err as { code?: unknown }).code !== 'auth/user-not-found') throw err;
    email = null;
  }
  if (!email) return false;
  const invite = await db
    .collection('plc_invitations')
    .doc(`${input.plcId}_${email}`)
    .get();
  const inv = invite.data();
  const acceptedAt = invite.updateTime?.toMillis();
  return (
    inv?.status === 'accepted' &&
    inv.plcId === input.plcId &&
    inv.inviteeEmailLower === email &&
    inv.respondedAt !== undefined &&
    rootAt !== undefined &&
    acceptedAt !== undefined &&
    acceptedAt >= rootAt
  );
}

export async function authorizeDelegatedPrint(
  db: admin.firestore.Firestore,
  caller: DelegatedPrintCaller | null,
  input: GetTeammatePrintContextInput,
  { requireTargetJoined = true }: { requireTargetJoined?: boolean } = {}
): Promise<DelegatedPrintAuthorization> {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  if (caller.studentRole || caller.anonymous)
    throw new HttpsError('permission-denied', 'Teacher account required.');
  if (!(await isLiveCaller(db, caller.claims ?? { email: caller.email })))
    throw new HttpsError(
      'permission-denied',
      'This account has been deactivated.'
    );
  if (caller.uid === input.targetUid)
    throw new HttpsError(
      'invalid-argument',
      'Use the quiz menu to print for your own classes.'
    );

  const paperSettings = await db.doc(PAPER_SETTINGS_PATH).get();
  if (!isPaperSheetsEnabled(paperSettings)) throw paperSheetsOff();

  const plcRef = db.collection('plcs').doc(input.plcId);
  const [plcSnap, plcQuizSnap] = await Promise.all([
    plcRef.get(),
    plcRef.collection('quizzes').doc(input.plcQuizId).get(),
  ]);
  if (!plcSnap.exists) throw new HttpsError('not-found', 'PLC not found.');
  const plcData = (plcSnap.data() ?? {}) as Record<string, unknown>;

  const features = isRecord(plcData.features) ? plcData.features : {};
  if (features.printForTeammates === false)
    throw new HttpsError(
      'failed-precondition',
      'This PLC has turned off printing for a teammate.'
    );
  if (!canEditPlcContent(plcData, caller.uid))
    throw new HttpsError(
      'permission-denied',
      'You are not an editing member of this PLC.'
    );

  if (!isCurrentPlcMember(plcData, input.targetUid))
    throw new HttpsError(
      'not-found',
      'That teacher is not a member of this PLC.'
    );

  if (!plcQuizSnap.exists)
    throw new HttpsError('not-found', 'PLC quiz not found.');
  const groupId: unknown = (plcQuizSnap.data() ?? {}).syncGroupId;
  if (typeof groupId !== 'string' || groupId.length === 0)
    throw new HttpsError(
      'failed-precondition',
      'PLC quiz is not linked to a synced group.'
    );

  const groupSnap = await db.collection('synced_quizzes').doc(groupId).get();
  const participants: unknown = groupSnap.data()?.participants;
  const targetInGroup =
    isRecord(participants) &&
    Object.prototype.hasOwnProperty.call(participants, input.targetUid);

  if (
    requireTargetJoined &&
    !(await targetJoinedPlc(db, input, plcSnap, plcQuizSnap, groupSnap, {
      targetInGroup,
    }))
  )
    throw new HttpsError(
      'not-found',
      'That teacher is not a member of this PLC.'
    );

  if (!canEditPlcContent(plcData, input.targetUid) && !targetInGroup)
    throw new HttpsError(
      'permission-denied',
      "That teacher is a viewer in this team, so you can't print sheets for them."
    );

  return {
    groupId,
    targetName: memberName(plcData, input.targetUid, 'your teammate'),
    callerName: memberName(plcData, caller.uid, 'A PLC teammate'),
  };
}

async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += limit) {
    out.push(...(await Promise.all(items.slice(i, i + limit).map(fn))));
  }
  return out;
}

function toPrintStudent(raw: unknown): TeammatePrintStudent | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id) return null;
  return {
    id: raw.id,
    firstName: typeof raw.firstName === 'string' ? raw.firstName : '',
    lastName: typeof raw.lastName === 'string' ? raw.lastName : '',
  };
}

function studentsFromRosterFile(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (isRecord(parsed) && Array.isArray(parsed.students))
    return parsed.students;
  throw new Error('Roster Drive file is not a recognized roster payload');
}

function quizFromContent(
  id: string,
  raw: Record<string, unknown>
): TeammatePrintQuiz {
  const questions = Array.isArray(raw.questions)
    ? raw.questions.slice(0, MAX_QUESTIONS)
    : [];
  return {
    id,
    title: typeof raw.title === 'string' ? raw.title : '',
    questions,
    ...(Array.isArray(raw.stimuli) ? { stimuli: raw.stimuli } : {}),
    ...(Array.isArray(raw.paperSheetStimuli)
      ? { paperSheetStimuli: raw.paperSheetStimuli }
      : {}),
    ...(Array.isArray(raw.sections) ? { sections: raw.sections } : {}),
    ...(Array.isArray(raw.order) ? { order: raw.order } : {}),
    ...(typeof raw.language === 'string' ? { language: raw.language } : {}),
  };
}

export async function handleGetTeammatePrintContext(
  db: admin.firestore.Firestore,
  caller: DelegatedPrintCaller | null,
  raw: unknown,
  deps: TeammatePrintDeps
): Promise<TeammatePrintContext> {
  const input = parseGetTeammatePrintContextInput(raw);
  const { groupId, targetName } = await authorizeDelegatedPrint(
    db,
    caller,
    input
  );

  const targetRef = db.collection('users').doc(input.targetUid);

  const copySnap = await targetRef
    .collection('quizzes')
    .where('sync.groupId', '==', groupId)
    .limit(1)
    .get();
  const copy = copySnap.docs[0];
  const hasCopy = copy !== undefined;
  const quizId = hasCopy ? copy.id : null;
  const copyDriveFileId =
    hasCopy && typeof copy.data().driveFileId === 'string'
      ? (copy.data().driveFileId as string)
      : null;

  let accessToken: string | null = null;
  try {
    accessToken = await deps.getAccessToken(input.targetUid);
  } catch {
    accessToken = null;
  }
  const driveReachable = accessToken !== null;

  let quiz: TeammatePrintQuiz | null = null;
  let contentSource: 'drive' | 'synced-group' = 'synced-group';
  if (accessToken && copyDriveFileId && quizId) {
    try {
      const body = await deps.readDriveJson(accessToken, copyDriveFileId);
      if (isRecord(body)) {
        quiz = quizFromContent(quizId, body);
        contentSource = 'drive';
      }
    } catch {
      quiz = null;
    }
  }
  if (!quiz) {
    const groupSnap = await db.collection('synced_quizzes').doc(groupId).get();
    if (!groupSnap.exists)
      throw new HttpsError('not-found', 'Synced quiz group not found.');
    quiz = quizFromContent(quizId ?? groupId, groupSnap.data() ?? {});
    contentSource = 'synced-group';
  }

  const rosterSnaps = await targetRef
    .collection('rosters')
    .limit(MAX_ROSTERS)
    .get();
  const rosters = await mapLimited(
    rosterSnaps.docs,
    ROSTER_READ_CONCURRENCY,
    async (snap): Promise<TeammatePrintRoster> => {
      const data = snap.data() ?? {};
      const base = {
        id: snap.id,
        name: typeof data.name === 'string' ? data.name : '',
        studentCount:
          typeof data.studentCount === 'number' ? data.studentCount : 0,
      };
      const fileId =
        typeof data.driveFileId === 'string' ? data.driveFileId : null;
      if (!accessToken || !fileId)
        return { ...base, students: [], loadError: 'no-drive-access' };
      try {
        const body = await deps.readDriveJson(accessToken, fileId);
        const students = studentsFromRosterFile(body)
          .slice(0, MAX_STUDENTS_PER_ROSTER)
          .map(toPrintStudent)
          .filter((s): s is TeammatePrintStudent => s !== null);
        return { ...base, students };
      } catch {
        return { ...base, students: [], loadError: 'drive-read-failed' };
      }
    }
  );
  rosters.sort((a, b) => a.name.localeCompare(b.name));

  const batchSnaps = quizId
    ? await targetRef
        .collection('paper_batches')
        .where('quizId', '==', quizId)
        .limit(BATCH_SCAN_LIMIT)
        .get()
    : await targetRef
        .collection('paper_batches')
        .where('pendingQuizCopy.groupId', '==', groupId)
        .limit(BATCH_SCAN_LIMIT)
        .get();
  const existingBatches: TeammatePrintBatchSummary[] = batchSnaps.docs
    .map((snap) => {
      const data = snap.data() ?? {};
      const seats = isRecord(data.seats) ? Object.keys(data.seats).length : 0;
      const spares = Array.isArray(data.spareSeats)
        ? data.spareSeats.length
        : 0;
      return {
        id: snap.id,
        createdAt: typeof data.createdAt === 'number' ? data.createdAt : 0,
        sheetCount: seats + spares,
        printedByName:
          typeof data.printedByName === 'string' ? data.printedByName : null,
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);

  return {
    targetUid: input.targetUid,
    targetName,
    hasCopy,
    quizId,
    driveReachable,
    contentSource,
    quiz,
    rosters,
    existingBatches,
    blocked: null,
  };
}

export function buildLiveDeps(): TeammatePrintDeps {
  return {
    getAccessToken: async (uid) =>
      (
        await refreshGoogleAccessTokenForUid(uid, {
          scope: DRIVE_FILE_SCOPE,
        })
      ).accessToken,
    readDriveJson: async (accessToken, fileId) => {
      const res = await axios.get<unknown>(
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}`,
        {
          params: { alt: 'media' },
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: DRIVE_TIMEOUT_MS,
        }
      );
      return res.data;
    },
  };
}

export const getTeammatePrintContextV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
    secrets: OFFLINE_GRANT_SECRETS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { read: true });
    const caller: DelegatedPrintCaller | null = request.auth
      ? {
          uid: request.auth.uid,
          studentRole: request.auth.token.studentRole === true,
          anonymous:
            request.auth.token.firebase?.sign_in_provider === 'anonymous',
          claims: request.auth.token,
        }
      : null;
    return handleGetTeammatePrintContext(
      admin.firestore(),
      caller,
      request.data,
      buildLiveDeps()
    );
  }
);

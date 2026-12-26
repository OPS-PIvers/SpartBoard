import { useSyncedGroupsByIds } from '@/hooks/useSyncedGroupsByIds';
import {
  VERSIONS_SUBCOLLECTION,
  listSyncedGroupVersions,
  writeSyncedGroupVersion,
} from '@/utils/syncedGroupVersions';
import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { DISTRICT_READ_ONLY_MESSAGE } from '@/utils/districtLibraryOrigin';
import {
  deleteField,
  doc,
  getDoc,
  runTransaction,
  setDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { normalizeQuizQuestions } from '@/utils/quizQuestionNormalize';
import { normalizeQuizTranslation } from '@/utils/quizTranslationNormalize';
import { syncedQuizContentFields } from '@/utils/syncedQuizContent';
import type { QuizDriveLike } from '@/utils/mockQuizDriveService';
import type {
  PaperSheetStimulus,
  PlcQuizVersionContent,
  QuizBankSlot,
  QuizBehaviorSettings,
  QuizOrderEntry,
  QuizQuestion,
  QuizSection,
  QuizStimulus,
  QuizTranslation,
  QuizTranslationIndexEntry,
  SyncedQuizGroup,
  SyncedQuizVersionSnapshot,
} from '@/types';

const SYNCED_QUIZZES_COLLECTION = 'synced_quizzes';

export interface PublishSyncedQuizInput {
  title: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  paperSheetStimuli?: PaperSheetStimulus[];
  language?: string;
  bankSlots?: QuizBankSlot[];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
  expectedVersion: number;
  uid: string;
  behavior?: QuizBehaviorSettings;
  translations?: Record<string, QuizTranslation>;
}

export interface PublishSyncedQuizResult {
  version: number;
}

export class SyncedGroupNotParticipantError extends Error {
  constructor() {
    super('You are not a participant of this synced group.');
    this.name = 'SyncedGroupNotParticipantError';
  }
}

export class SyncedQuizVersionConflictError extends Error {
  readonly currentVersion: number;
  readonly expectedVersion: number;
  constructor(expectedVersion: number, currentVersion: number) {
    super(
      `Synced quiz canonical version is ${currentVersion} but caller expected ${expectedVersion}.`
    );
    this.name = 'SyncedQuizVersionConflictError';
    this.expectedVersion = expectedVersion;
    this.currentVersion = currentVersion;
  }
}

export const useSyncedQuizGroupsByIds = (
  syncGroupIds: readonly string[] | undefined
) =>
  useSyncedGroupsByIds<SyncedQuizGroup>(
    SYNCED_QUIZZES_COLLECTION,
    syncGroupIds,
    'useSyncedQuizGroups'
  );

const MAX_SYNCED_DOC_BYTES = 800_000;

function jsonByteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value) ?? '').length;
}

export interface SyncedTranslationsLoad {
  translations: Record<string, QuizTranslation>;
  complete: boolean;
}

export async function loadTranslationsForSync(
  drive: Pick<QuizDriveLike, 'loadTranslation'>,
  index: Record<string, QuizTranslationIndexEntry> | undefined,
  context: {
    quizId?: string;
    groupId?: string;
    docBase?: Record<string, unknown>;
  } = {}
): Promise<SyncedTranslationsLoad> {
  const { docBase, ...logContext } = context;
  const entries = Object.entries(index ?? {});
  if (entries.length === 0) return { translations: {}, complete: true };
  const out: Record<string, QuizTranslation> = {};
  let bytes = docBase ? jsonByteLength(docBase) : 0;
  let complete = true;
  for (const [locale, entry] of entries) {
    try {
      const payload = await drive.loadTranslation(entry.driveFileId);
      const size = jsonByteLength(payload);
      if (bytes + size > MAX_SYNCED_DOC_BYTES) {
        complete = false;
        logError(
          'useSyncedQuizGroups.loadTranslationsForSync.tooLarge',
          new Error('Translation payload exceeds the synced-doc byte ceiling'),
          { ...logContext, locale }
        );
        continue;
      }
      bytes += size;
      out[locale] = payload;
    } catch (err) {
      complete = false;
      logError('useSyncedQuizGroups.loadTranslationsForSync', err, {
        ...logContext,
        locale,
      });
    }
  }
  return { translations: out, complete };
}

export function syncedTranslationsInput(load: SyncedTranslationsLoad): {
  translations?: Record<string, QuizTranslation>;
} {
  return load.complete ? { translations: load.translations } : {};
}

function normalizeSyncedTranslations(
  raw: unknown
): Record<string, QuizTranslation> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const out: Record<string, QuizTranslation> = {};
  for (const [locale, payload] of Object.entries(
    raw as Record<string, unknown>
  )) {
    if (
      typeof payload !== 'object' ||
      payload === null ||
      Array.isArray(payload)
    ) {
      continue;
    }
    out[locale] = normalizeQuizTranslation(payload);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export async function pullSyncedQuizContent(groupId: string): Promise<{
  title: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  paperSheetStimuli?: PaperSheetStimulus[];
  language?: string;
  bankSlots?: QuizBankSlot[];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
  behavior?: QuizBehaviorSettings;
  translations?: Record<string, QuizTranslation>;
  version: number;
}> {
  const snap = await getDoc(doc(db, SYNCED_QUIZZES_COLLECTION, groupId));
  if (!snap.exists()) {
    throw new Error('Synced quiz group not found.');
  }
  const data = snap.data() as Pick<
    SyncedQuizGroup,
    | 'title'
    | 'questions'
    | 'stimuli'
    | 'paperSheetStimuli'
    | 'language'
    | 'bankSlots'
    | 'order'
    | 'sections'
    | 'behavior'
    | 'translations'
    | 'version'
  >;
  const translations = normalizeSyncedTranslations(data.translations);
  return {
    title: data.title,
    questions: normalizeQuizQuestions(data.questions ?? []),
    stimuli: data.stimuli,
    paperSheetStimuli: data.paperSheetStimuli,
    language: data.language,
    ...(data.bankSlots?.length ? { bankSlots: data.bankSlots } : {}),
    ...(data.order?.length ? { order: data.order } : {}),
    ...(data.sections?.length ? { sections: data.sections } : {}),
    behavior: data.behavior,
    ...(translations ? { translations } : {}),
    version: data.version ?? 1,
  };
}

export async function isSyncedQuizGroupParticipant(
  groupId: string,
  uid: string
): Promise<boolean> {
  const snap = await getDoc(doc(db, SYNCED_QUIZZES_COLLECTION, groupId)).catch(
    (err: unknown) => {
      if ((err as { code?: string }).code === 'permission-denied') return null;
      throw err;
    }
  );
  const participants = snap?.exists()
    ? (snap.data() as SyncedQuizGroup).participants
    : undefined;
  return (
    !!participants && Object.prototype.hasOwnProperty.call(participants, uid)
  );
}

export async function createSyncedQuizGroup(input: {
  groupId: string;
  uid: string;
  title: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  paperSheetStimuli?: PaperSheetStimulus[];
  language?: string;
  bankSlots?: QuizBankSlot[];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
  plcId?: string;
  behavior?: QuizBehaviorSettings;
  translations?: Record<string, QuizTranslation>;
}): Promise<void> {
  const now = Date.now();
  const payload: SyncedQuizGroup = {
    id: input.groupId,
    version: 1,
    title: input.title,
    questions: input.questions,
    ...syncedQuizContentFields(input),
    participants: { [input.uid]: { joinedAt: now } },
    ...(input.plcId ? { plcId: input.plcId } : {}),
    ...(input.behavior ? { behavior: input.behavior } : {}),
    ...(input.translations && Object.keys(input.translations).length > 0
      ? { translations: input.translations }
      : {}),
    createdAt: now,
    updatedAt: now,
    updatedBy: input.uid,
  };
  await setDoc(doc(db, SYNCED_QUIZZES_COLLECTION, input.groupId), {
    ...payload,
    ...(await sessionDistrictStamp()),
  });
}

export async function publishSyncedQuiz(
  groupId: string,
  input: PublishSyncedQuizInput
): Promise<PublishSyncedQuizResult> {
  const ref = doc(db, SYNCED_QUIZZES_COLLECTION, groupId);
  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      throw new Error('Synced quiz group not found.');
    }
    const current = snap.data() as SyncedQuizGroup;
    if (current.districtItemId) throw new Error(DISTRICT_READ_ONLY_MESSAGE);
    if (
      !current.participants ||
      !Object.prototype.hasOwnProperty.call(current.participants, input.uid)
    ) {
      throw new SyncedGroupNotParticipantError();
    }
    if (current.version !== input.expectedVersion) {
      throw new SyncedQuizVersionConflictError(
        input.expectedVersion,
        current.version
      );
    }
    const nextVersion = current.version + 1;
    const now = Date.now();
    tx.update(ref, {
      version: nextVersion,
      title: input.title,
      questions: input.questions,
      stimuli:
        input.stimuli && input.stimuli.length > 0
          ? input.stimuli
          : deleteField(),
      paperSheetStimuli:
        input.paperSheetStimuli && input.paperSheetStimuli.length > 0
          ? input.paperSheetStimuli
          : deleteField(),
      language: input.language ?? deleteField(),
      bankSlots: input.bankSlots?.length ? input.bankSlots : deleteField(),
      order: input.order?.length ? input.order : deleteField(),
      sections: input.sections?.length ? input.sections : deleteField(),
      ...(input.translations === undefined
        ? {}
        : {
            translations:
              Object.keys(input.translations).length > 0
                ? input.translations
                : deleteField(),
          }),
      updatedAt: now,
      updatedBy: input.uid,
      ...(input.behavior ? { behavior: input.behavior } : {}),
    });
    return {
      version: nextVersion,
      preEditContent: buildQuizVersionContent(current),
      preEditVersion: current.version,
    };
  });

  void writeSyncedGroupVersion(
    SYNCED_QUIZZES_COLLECTION,
    'useSyncedQuizGroups',
    groupId,
    {
      version: result.preEditVersion,
      content: result.preEditContent,
      savedBy: input.uid,
      savedAt: Date.now(),
    }
  );

  return { version: result.version };
}

function buildQuizVersionContent(
  source: Pick<
    SyncedQuizGroup,
    | 'title'
    | 'questions'
    | 'stimuli'
    | 'paperSheetStimuli'
    | 'language'
    | 'bankSlots'
    | 'order'
    | 'sections'
    | 'behavior'
  >
): PlcQuizVersionContent {
  return {
    title: source.title,
    questions: source.questions ?? [],
    ...syncedQuizContentFields(source),
    ...(source.behavior ? { behavior: source.behavior } : {}),
  };
}

export const listSyncedVersions = (groupId: string) =>
  listSyncedGroupVersions<SyncedQuizVersionSnapshot>(
    SYNCED_QUIZZES_COLLECTION,
    groupId
  );

export async function restoreSyncedVersion(
  groupId: string,
  version: number,
  uid: string
): Promise<PublishSyncedQuizResult> {
  const versionSnap = await getDoc(
    doc(
      db,
      SYNCED_QUIZZES_COLLECTION,
      groupId,
      VERSIONS_SUBCOLLECTION,
      String(version)
    )
  );
  if (!versionSnap.exists()) {
    throw new Error('Synced quiz version snapshot not found.');
  }
  const { content } = versionSnap.data() as SyncedQuizVersionSnapshot;
  const groupSnap = await getDoc(doc(db, SYNCED_QUIZZES_COLLECTION, groupId));
  if (!groupSnap.exists()) {
    throw new Error('Synced quiz group not found.');
  }
  const current = groupSnap.data() as SyncedQuizGroup;
  if (current.districtItemId) throw new Error(DISTRICT_READ_ONLY_MESSAGE);
  const restoredStimuli = content.stimuli ?? current.stimuli;
  const restoredSheetStimuli =
    content.paperSheetStimuli ?? current.paperSheetStimuli;
  const restoredTranslations = current.translations;
  const restoredBankSlots = content.bankSlots ?? current.bankSlots;
  return publishSyncedQuiz(groupId, {
    title: content.title,
    questions: normalizeQuizQuestions(content.questions),
    expectedVersion: current.version,
    uid,
    ...(restoredStimuli && restoredStimuli.length > 0
      ? { stimuli: restoredStimuli }
      : {}),
    ...(restoredSheetStimuli && restoredSheetStimuli.length > 0
      ? { paperSheetStimuli: restoredSheetStimuli }
      : {}),
    ...(content.language ? { language: content.language } : {}),
    ...(restoredBankSlots?.length ? { bankSlots: restoredBankSlots } : {}),
    ...(content.order?.length ? { order: content.order } : {}),
    ...(content.sections?.length ? { sections: content.sections } : {}),
    ...(content.behavior ? { behavior: content.behavior } : {}),
    ...(restoredTranslations ? { translations: restoredTranslations } : {}),
  });
}

interface JoinResponse {
  groupId: string;
  version: number;
  alreadyJoined: boolean;
}
interface LeaveResponse {
  remainingParticipants: number;
}

export type PlcSyncLinkageKind = 'quiz' | 'video-activity';

interface DetachPlcSyncLinkageResponse {
  groupId: string;
  remainingParticipants: number;
  alreadyDetached: boolean;
}

export async function callJoinSyncedQuizGroup(
  shareId: string
): Promise<JoinResponse> {
  const fn = httpsCallable<{ shareId: string }, JoinResponse>(
    functions,
    'joinSyncedQuizGroup'
  );
  const result = await fn({ shareId });
  return result.data;
}

export async function callLeaveSyncedQuizGroup(
  groupId: string
): Promise<LeaveResponse> {
  const fn = httpsCallable<{ groupId: string }, LeaveResponse>(
    functions,
    'leaveSyncedQuizGroup'
  );
  const result = await fn({ groupId });
  return result.data;
}

export async function callJoinPlcQuizSyncGroup(
  plcId: string,
  plcQuizId: string
): Promise<JoinResponse> {
  const fn = httpsCallable<{ plcId: string; plcQuizId: string }, JoinResponse>(
    functions,
    'joinPlcQuizSyncGroup'
  );
  const result = await fn({ plcId, plcQuizId });
  return result.data;
}

export async function callJoinPlcAssignmentSyncGroup(
  plcId: string,
  plcAssignmentId: string
): Promise<JoinResponse> {
  const fn = httpsCallable<
    { plcId: string; plcAssignmentId: string },
    JoinResponse
  >(functions, 'joinPlcAssignmentSyncGroup');
  const result = await fn({ plcId, plcAssignmentId });
  return result.data;
}

export async function callDetachPlcSyncLinkage(
  plcId: string,
  kind: PlcSyncLinkageKind,
  plcContentId: string
): Promise<DetachPlcSyncLinkageResponse> {
  const fn = httpsCallable<
    { plcId: string; kind: PlcSyncLinkageKind; plcContentId: string },
    DetachPlcSyncLinkageResponse
  >(functions, 'detachPlcSyncLinkage');
  const result = await fn({ plcId, kind, plcContentId });
  return result.data;
}

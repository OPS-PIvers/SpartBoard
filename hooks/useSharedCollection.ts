import { useCallback } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { ownDistrictStamp } from '@/utils/sessionDistrict';
import { hydrateBoardMiniApps } from '@/utils/hydrateMiniAppHtml';
import {
  sanitizeBoardForRecipient,
  sanitizeBoardForSubShare,
} from '@/utils/dashboardSanitize';
import {
  bundleSubShareContent,
  type SubShareBundle,
  type SubShareBundleItem,
  type SubShareBundleServices,
  keepApprovedCalendars,
  subShareNeedsCalendar,
  subShareNeedsDrive,
} from '@/utils/bundleSubShareContent';
import {
  extractSubShareNames,
  subShareNamesIsEmpty,
  withSubShareQueues,
  withSubShareWallPosts,
  type SubShareNamesServices,
} from '@/utils/subShareNames';
import { GoogleCalendarService } from '@/utils/googleCalendarService';
import { QuizDriveService } from '@/utils/quizDriveService';
import { MockQuizDriveService } from '@/utils/mockQuizDriveService';
import { GuidedLearningDriveService } from '@/utils/guidedLearningDriveService';
import { MockGuidedLearningDriveService } from '@/utils/mockGuidedLearningDriveService';
import { BankDriveService } from '@/utils/bankDriveService';
import { assignSnapshotOf } from '@/utils/quizAssignBankDraw';
import { normalizeQuizQuestions } from '@/utils/quizQuestionNormalize';
import { normalizeVideoActivityQuestions } from '@/utils/videoActivityNormalize';
import { useAuth } from '@/context/useAuth';
import { subShareContentId } from '@/utils/subShareContent';
import type {
  CalendarEvent,
  Dashboard,
  GuidedLearningSet,
  QuizData,
  VideoActivityData,
  SharedCollection,
  SharedCollectionBoardDoc,
  SharedCollectionBoardEntry,
  SharedCollectionKind,
  SharedCollectionSection,
  Collection as CollectionType,
  CollectionSubstituteShareInput,
  SubstituteShareDriveGrant,
  SubstituteShareRoster,
} from '@/types';
import {
  ROSTER_SUPPORTS_KEY_ID,
  type SubShareRosterSupportsDoc,
} from '@/utils/subShareRosterSupports';
import { jsonByteSize } from '@/utils/jsonByteSize';

const SHARED_COLLECTIONS_SUBPATH = 'shared_collections';
const SHARED_COLLECTION_BOARDS_SUBPATH = 'boards';
const BATCH_WRITE_LIMIT = 400;
const BATCH_BYTE_LIMIT = 4_000_000;
const DELETE_WRITE_BYTES = 500;

interface SizedWrite {
  bytes: number;
  apply: (batch: WriteBatch) => void;
}

async function commitSizedBatches(
  writes: SizedWrite[],
  onCommitted?: (writeCount: number) => void
): Promise<void> {
  let batch = writeBatch(db);
  let inBatch = 0;
  let batchBytes = 0;
  const flush = async () => {
    await batch.commit();
    onCommitted?.(inBatch);
  };
  for (const write of writes) {
    const full =
      inBatch >= BATCH_WRITE_LIMIT ||
      batchBytes + write.bytes > BATCH_BYTE_LIMIT;
    if (inBatch > 0 && full) {
      await flush();
      batch = writeBatch(db);
      inBatch = 0;
      batchBytes = 0;
    }
    write.apply(batch);
    inBatch += 1;
    batchBytes += write.bytes;
  }
  if (inBatch > 0) await flush();
}

export type LoadSharedCollectionResult =
  | { ok: true; meta: SharedCollection }
  | {
      ok: false;
      reason: 'not-found' | 'expired' | 'unauthorized' | 'error';
    };

class MockSharedCollectionStore {
  private static instance: MockSharedCollectionStore;
  private collections = new Map<string, SharedCollection>();
  private boards = new Map<string, Map<string, Dashboard>>();

  private constructor() {
    // Private constructor for singleton
  }

  static getInstance(): MockSharedCollectionStore {
    if (!MockSharedCollectionStore.instance) {
      MockSharedCollectionStore.instance = new MockSharedCollectionStore();
    }
    return MockSharedCollectionStore.instance;
  }

  save(shareId: string, meta: SharedCollection, boardList: Dashboard[]): void {
    this.collections.set(shareId, meta);
    const bMap = new Map<string, Dashboard>();
    for (const b of boardList) bMap.set(b.id, b);
    this.boards.set(shareId, bMap);
    try {
      sessionStorage.setItem(
        `mock_scoll_${shareId}`,
        JSON.stringify({ meta, boards: boardList })
      );
    } catch {
      /* session storage unavailable — in-memory only */
    }
  }

  getCollection(shareId: string): SharedCollection | null {
    if (this.collections.has(shareId)) {
      return this.collections.get(shareId) ?? null;
    }
    try {
      const raw = sessionStorage.getItem(`mock_scoll_${shareId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          meta: SharedCollection;
          boards: Dashboard[];
        };
        this.collections.set(shareId, parsed.meta);
        const bMap = new Map<string, Dashboard>();
        for (const b of parsed.boards) bMap.set(b.id, b);
        this.boards.set(shareId, bMap);
        return parsed.meta;
      }
    } catch {
      /* ignore */
    }
    return null;
  }

  getBoards(shareId: string): Dashboard[] {
    this.getCollection(shareId);
    return Array.from(this.boards.get(shareId)?.values() ?? []);
  }
}

const mockCollStore = MockSharedCollectionStore.getInstance();

interface ShareCollectionInput {
  collection: CollectionType;
  boards: Dashboard[];
  hostUid: string;
  hostDisplayName: string | null;
  tree?: CopyShareTree;
  onMiniAppsTooLarge?: () => void;
}

export interface CopyShareTree {
  sections: SharedCollectionSection[];
  boardEntries: SharedCollectionBoardEntry[];
}

export interface SubShareTree {
  kind: SharedCollectionKind;
  sections: SharedCollectionSection[];
  boardEntries: SharedCollectionBoardEntry[];
  defaultBoardId?: string;
  calendarIds?: string[];
}

type SubstituteShareInput = ShareCollectionInput &
  CollectionSubstituteShareInput &
  SubShareTree & {
    sourceId: string;
    driveGrants?: SubstituteShareDriveGrant[];
    onBundle?: (bundle: SubShareBundle) => void;
    names?: SubShareNamesServices;
    rosterSupports?: SubShareRosterSupportsDoc | null;
    rosterCopies?: SubShareRosterCopyWriter;
  };

export type SubShareRosterCopyWriter = (
  shareId: string,
  existing: SubstituteShareRoster[] | undefined
) => Promise<{
  sharedRosters: SubstituteShareRoster[];
  driveGrants: SubstituteShareDriveGrant[];
}>;

async function commitContentBatches({
  shareId,
  items,
  keys,
  previousIds,
  previousKeyIds,
  failedIds,
  rosterSupports,
}: {
  shareId: string;
  items: SubShareBundleItem[];
  keys?: SubShareBundleItem[];
  previousIds?: string[];
  previousKeyIds?: string[];
  failedIds?: string[];
  rosterSupports?: SubShareRosterSupportsDoc | null;
}): Promise<void> {
  const failed = failedIds ?? [];
  const keep = new Set([...items.map((i) => i.id), ...failed]);
  const keepKeys = new Set([...(keys ?? []).map((i) => i.id), ...failed]);
  if (rosterSupports !== null) keepKeys.add(ROSTER_SUPPORTS_KEY_ID);
  const stale = (previousIds ?? []).filter((id) => !keep.has(id));
  const staleKeys = (previousKeyIds ?? []).filter((id) => !keepKeys.has(id));
  const writes: SizedWrite[] = [];

  const contentRef = (id: string) =>
    doc(db, SHARED_COLLECTIONS_SUBPATH, shareId, 'content', id);
  const keyRef = (id: string) =>
    doc(db, SHARED_COLLECTIONS_SUBPATH, shareId, 'keys', id);

  for (const item of items) {
    writes.push({
      bytes: jsonByteSize(item.doc),
      apply: (batch) => batch.set(contentRef(item.id), item.doc),
    });
  }
  for (const item of keys ?? []) {
    writes.push({
      bytes: jsonByteSize(item.doc),
      apply: (batch) => batch.set(keyRef(item.id), item.doc),
    });
  }
  if (rosterSupports) {
    writes.push({
      bytes: jsonByteSize(rosterSupports),
      apply: (batch) =>
        batch.set(keyRef(ROSTER_SUPPORTS_KEY_ID), rosterSupports),
    });
  }
  for (const id of stale) {
    writes.push({
      bytes: DELETE_WRITE_BYTES,
      apply: (batch) => batch.delete(contentRef(id)),
    });
  }
  for (const id of staleKeys) {
    writes.push({
      bytes: DELETE_WRITE_BYTES,
      apply: (batch) => batch.delete(keyRef(id)),
    });
  }

  await commitSizedBatches(writes);
}

async function commitBoardBatches({
  shareId,
  hostUid,
  boards: rawBoards,
  scope,
  approvedCalendarIds,
  onMiniAppsTooLarge,
}: {
  shareId: string;
  hostUid: string | undefined;
  boards: Dashboard[];
  scope: 'shareCollection' | 'shareSubstituteCollection' | 'updateSubShare';
  approvedCalendarIds?: readonly string[];
  onMiniAppsTooLarge?: () => void;
}): Promise<void> {
  const sanitize =
    scope === 'shareCollection'
      ? sanitizeBoardForRecipient
      : sanitizeBoardForSubShare;
  let miniAppsTooLarge = false;
  const boards = await Promise.all(
    rawBoards.map((board) =>
      hydrateBoardMiniApps(board, hostUid, undefined, () => {
        miniAppsTooLarge = true;
      })
    )
  );
  let boardsCommitted = 0;

  try {
    const writes = boards.map((board): SizedWrite => {
      const boardRef = doc(
        db,
        SHARED_COLLECTIONS_SUBPATH,
        shareId,
        SHARED_COLLECTION_BOARDS_SUBPATH,
        board.id
      );
      const boardPayload: SharedCollectionBoardDoc = {
        boardId: board.id,
        dashboard: sanitize(keepApprovedCalendars(board, approvedCalendarIds)),
      };
      return {
        bytes: jsonByteSize(boardPayload),
        apply: (batch) => batch.set(boardRef, boardPayload),
      };
    });
    await commitSizedBatches(writes, (count) => {
      boardsCommitted += count;
    });
  } catch (err) {
    logError(`useSharedCollection.${scope}.boardBatch`, err, {
      shareId,
      boardsCommitted,
      totalBoards: boards.length,
    });
    try {
      if (scope !== 'updateSubShare') {
        const parentRef = doc(db, SHARED_COLLECTIONS_SUBPATH, shareId);
        await deleteDoc(parentRef);
      }
    } catch (cleanupErr) {
      logError(`useSharedCollection.${scope}.partialCleanup`, cleanupErr, {
        shareId,
        boardsCommitted,
      });
    }
    const cause = err instanceof Error ? err.message : String(err);
    const outcome =
      scope === 'updateSubShare'
        ? 'Your sub still has the share, with some boards not yet updated — try again.'
        : 'The share has been cancelled — please try again.';
    throw new Error(
      `Failed to upload all boards (${boardsCommitted.toString()} of ${boards.length.toString()} committed). ${outcome} (${cause})`,
      { cause: err }
    );
  }
  if (miniAppsTooLarge) onMiniAppsTooLarge?.();
}

async function collectSubShareNames(
  boards: Dashboard[],
  services: SubShareNamesServices | undefined
) {
  const queued = await withSubShareQueues(
    extractSubShareNames(boards),
    boards,
    services?.readQueue
  );
  const walled = await withSubShareWallPosts(
    queued.names,
    boards,
    services?.readWallPosts
  );
  const unreadable = [...queued.unreadable, ...walled.unreadable];
  if (unreadable.length > 0) services?.onIncomplete?.(unreadable);
  return walled.names;
}

function mergeDriveGrants(
  current: SubstituteShareDriveGrant[] | undefined,
  next: SubstituteShareDriveGrant[]
): SubstituteShareDriveGrant[] {
  const merged = [...(current ?? [])];
  const seen = new Set(
    merged.map((g) => `${g.email}|${g.fileId}|${g.permissionId}`)
  );
  for (const grant of next) {
    const key = `${grant.email}|${grant.fileId}|${grant.permissionId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(grant);
  }
  return merged;
}

export const useSharedCollection = () => {
  const {
    ensureGoogleScope,
    googleAccessToken,
    refreshGoogleToken,
    user,
    canAccessFeature,
  } = useAuth();
  const hostUid = user?.uid;
  const collaboratorsShareCanvas = !!canAccessFeature?.(
    'drawing-shared-canvas'
  );

  const bundleServices = useCallback(
    async (
      boards: Dashboard[],
      approvedCalendarIds: readonly string[] | undefined
    ): Promise<SubShareBundleServices> => {
      const calendarToken = subShareNeedsCalendar(boards, approvedCalendarIds)
        ? await ensureGoogleScope('calendar.readonly')
        : null;
      const needsDrive = subShareNeedsDrive(boards);
      const driveArg = isAuthBypass ? hostUid : googleAccessToken;
      const drive = !needsDrive || !driveArg ? null : driveArg;
      const quizDrive = !drive
        ? null
        : isAuthBypass
          ? new MockQuizDriveService(drive)
          : new QuizDriveService(drive, refreshGoogleToken);
      const glDrive = !drive
        ? null
        : isAuthBypass
          ? new MockGuidedLearningDriveService(drive)
          : new GuidedLearningDriveService(drive, refreshGoogleToken);
      return {
        ...(calendarToken
          ? {
              readCalendar: (
                id: string,
                timeMin: string,
                timeMax: string
              ): Promise<CalendarEvent[]> =>
                new GoogleCalendarService(calendarToken).getEvents(
                  id,
                  timeMin,
                  timeMax
                ),
            }
          : {}),
        ...(quizDrive
          ? {
              loadQuiz: async (fileId: string): Promise<QuizData> => {
                const raw = await quizDrive.loadQuiz(fileId);
                if (!raw) throw new Error('quiz file was empty');
                return {
                  ...raw,
                  questions: normalizeQuizQuestions(raw.questions),
                };
              },
              saveDriveSnapshot: (quiz: QuizData): Promise<string> =>
                quizDrive.saveQuiz(assignSnapshotOf(quiz, Date.now())),
              loadTranslation: (fileId: string) =>
                quizDrive.loadTranslation(fileId),
              loadVideoActivity: async (
                fileId: string
              ): Promise<VideoActivityData> => {
                const raw = (await quizDrive.loadQuiz(fileId)) as unknown as
                  VideoActivityData | undefined;
                if (!raw) throw new Error('video activity file was empty');
                return {
                  ...raw,
                  questions: normalizeVideoActivityQuestions(raw.questions),
                };
              },
            }
          : {}),
        ...(quizDrive && hostUid
          ? {
              loadBankContentsForQuiz: async (
                quiz: Pick<QuizData, 'bankSlots'>
              ) => {
                const { loadBankContentsOnce } =
                  await import('@/hooks/useBankSources');
                const bankDrive = new BankDriveService(quizDrive);
                return loadBankContentsOnce(quiz, hostUid, (fileId) =>
                  bankDrive.loadBank(fileId)
                );
              },
            }
          : {}),
        ...(glDrive
          ? {
              loadGuidedLearningSet: (
                fileId: string
              ): Promise<GuidedLearningSet> => glDrive.loadSet(fileId),
            }
          : {}),
      };
    },
    [ensureGoogleScope, googleAccessToken, refreshGoogleToken, hostUid]
  );

  const shareCollection = useCallback(
    async (input: ShareCollectionInput): Promise<string> => {
      const shareId = crypto.randomUUID();
      const now = Date.now();

      const parentPayload: SharedCollection = {
        shareId,
        hostUid: input.hostUid,
        hostDisplayName: input.hostDisplayName,
        intendedMode: 'copy',
        collection: {
          name: input.collection.name,
          ...(input.collection.color !== undefined && {
            color: input.collection.color,
          }),
          ...(input.collection.icon !== undefined && {
            icon: input.collection.icon,
          }),
        },
        boardIds: input.boards.map((b) => b.id),
        createdAt: now,
        ...(input.tree && {
          sections: input.tree.sections,
          boards: input.tree.boardEntries,
        }),
      };

      if (isAuthBypass) {
        mockCollStore.save(shareId, parentPayload, input.boards);
        return shareId;
      }

      const district = await ownDistrictStamp();
      const parentRef = doc(db, SHARED_COLLECTIONS_SUBPATH, shareId);
      const parentBatch = writeBatch(db);
      parentBatch.set(parentRef, { ...parentPayload, ...district });
      await parentBatch.commit();

      await commitBoardBatches({
        shareId,
        hostUid: input.hostUid,
        boards: input.boards,
        scope: 'shareCollection',
        onMiniAppsTooLarge: input.onMiniAppsTooLarge,
      });

      return shareId;
    },
    []
  );

  const shareSubstituteCollection = useCallback(
    async (input: SubstituteShareInput): Promise<string> => {
      const shareId = crypto.randomUUID();
      const now = Date.now();

      const names = await collectSubShareNames(input.boards, input.names);
      const namesWrite = subShareNamesIsEmpty(names)
        ? null
        : ((await input.names?.write(shareId, names)) ?? null);
      const copies = input.rosterCopies
        ? await input.rosterCopies(shareId, undefined)
        : null;
      const sharedRosters = copies ? copies.sharedRosters : input.sharedRosters;
      const allGrants = [
        ...(input.driveGrants ?? []),
        ...(copies?.driveGrants ?? []),
        ...(namesWrite?.driveGrants ?? []),
      ];

      const parentPayload: SharedCollection = {
        shareId,
        hostUid: input.hostUid,
        hostDisplayName: input.hostDisplayName,
        intendedMode: 'substitute',
        collection: {
          name: input.collection.name,
          ...(input.collection.color !== undefined && {
            color: input.collection.color,
          }),
          ...(input.collection.icon !== undefined && {
            icon: input.collection.icon,
          }),
        },
        boardIds: input.boards.map((b) => b.id),
        createdAt: now,
        expiresAt: input.expiresAt,
        ...(input.availableFrom !== undefined && {
          availableFrom: input.availableFrom,
        }),
        ...(input.availableThrough !== undefined && {
          availableThrough: input.availableThrough,
        }),
        buildingId: input.buildingId,
        ...(input.subEmails && input.subEmails.length > 0
          ? { subEmails: input.subEmails }
          : {}),
        ...(input.calendarIds ? { calendarIds: input.calendarIds } : {}),
        ...(allGrants.length > 0 ? { driveGrants: allGrants } : {}),
        ...(sharedRosters ? { sharedRosters } : {}),
        ...(namesWrite ? { namesFileId: namesWrite.driveFileId } : {}),
        kind: input.kind,
        sourceId: input.sourceId,
        sections: input.sections,
        boards: input.boardEntries,
        ...(input.defaultBoardId !== undefined && {
          defaultBoardId: input.defaultBoardId,
        }),
        contentVersion: 1,
        updatedAt: now,
      };

      if (isAuthBypass) {
        mockCollStore.save(shareId, parentPayload, input.boards);
        return shareId;
      }

      const district = await ownDistrictStamp();
      const parentRef = doc(db, SHARED_COLLECTIONS_SUBPATH, shareId);
      const parentBatch = writeBatch(db);
      parentBatch.set(parentRef, { ...parentPayload, ...district });
      await parentBatch.commit();

      await commitBoardBatches({
        shareId,
        hostUid: input.hostUid,
        boards: input.boards,
        scope: 'shareSubstituteCollection',
        approvedCalendarIds: input.calendarIds,
        onMiniAppsTooLarge: input.onMiniAppsTooLarge,
      });

      const bundle = await bundleSubShareContent({
        hostUid: input.hostUid,
        boards: input.boards,
        approvedCalendarIds: input.calendarIds,
        collaboratorsShareCanvas,
        services: await bundleServices(input.boards, input.calendarIds),
      });
      await commitContentBatches({
        shareId,
        items: bundle.items,
        keys: bundle.keys,
        rosterSupports: input.rosterSupports ?? null,
      });
      input.onBundle?.(bundle);

      return shareId;
    },
    [bundleServices, collaboratorsShareCanvas]
  );

  const updateSubstituteShare = useCallback(
    async (
      input: SubShareTree & {
        shareId: string;
        collection: CollectionType;
        boards: Dashboard[];
        expiresAt?: number;
        availableFrom?: number;
        availableThrough?: number;
        subEmails?: string[];
        driveGrants?: SubstituteShareDriveGrant[];
        sharedRosters?: SubstituteShareRoster[];
        rosterSupports?: SubShareRosterSupportsDoc | null;
        onBundle?: (bundle: SubShareBundle) => void;
        names?: SubShareNamesServices;
        rosterCopies?: SubShareRosterCopyWriter;
        onMiniAppsTooLarge?: () => void;
      }
    ): Promise<void> => {
      const { shareId } = input;
      const now = Date.now();
      const boardIds = input.boards.map((b) => b.id);

      if (isAuthBypass) {
        const meta = mockCollStore.getCollection(shareId);
        if (!meta) throw new Error('Share not found');
        mockCollStore.save(
          shareId,
          {
            ...meta,
            boardIds,
            kind: input.kind,
            sections: input.sections,
            boards: input.boardEntries,
            contentVersion: (meta.contentVersion ?? 1) + 1,
            updatedAt: now,
          },
          input.boards
        );
        return;
      }

      const parentRef = doc(db, SHARED_COLLECTIONS_SUBPATH, shareId);
      const snap = await getDoc(parentRef);
      if (!snap.exists()) throw new Error('Share not found');
      const current = snap.data() as SharedCollection;

      const names = await collectSubShareNames(input.boards, input.names);
      const namesWrite =
        current.namesFileId || !subShareNamesIsEmpty(names)
          ? ((await input.names?.write(shareId, names, current.namesFileId)) ??
            null)
          : null;
      const copies =
        input.rosterCopies && input.sharedRosters?.length
          ? await input.rosterCopies(shareId, current.sharedRosters)
          : null;
      const sharedRosters = copies ? copies.sharedRosters : input.sharedRosters;
      const incomingGrants = [
        ...(input.driveGrants ?? []),
        ...(copies?.driveGrants ?? []),
        ...(namesWrite?.driveGrants ?? []),
      ];
      const mergedGrants =
        incomingGrants.length > 0
          ? mergeDriveGrants(current.driveGrants, incomingGrants)
          : undefined;

      const parentBatch = writeBatch(db);
      parentBatch.update(parentRef, {
        boardIds,
        kind: input.kind,
        sections: input.sections,
        boards: input.boardEntries,
        collection: {
          name: input.collection.name,
          ...(input.collection.color !== undefined && {
            color: input.collection.color,
          }),
          ...(input.collection.icon !== undefined && {
            icon: input.collection.icon,
          }),
        },
        updatedAt: now,
        expiresAt: input.expiresAt ?? current.expiresAt,
        ...(input.availableFrom !== undefined && {
          availableFrom: input.availableFrom,
        }),
        ...(input.availableThrough !== undefined && {
          availableThrough: input.availableThrough,
        }),
        ...(input.defaultBoardId !== undefined && {
          defaultBoardId: input.defaultBoardId,
        }),
        ...(input.subEmails ? { subEmails: input.subEmails } : {}),
        ...(input.calendarIds ? { calendarIds: input.calendarIds } : {}),
        ...(mergedGrants ? { driveGrants: mergedGrants } : {}),
        ...(sharedRosters ? { sharedRosters } : {}),
        ...(namesWrite ? { namesFileId: namesWrite.driveFileId } : {}),
      });
      await parentBatch.commit();

      await commitBoardBatches({
        shareId,
        hostUid: current.hostUid,
        boards: input.boards,
        scope: 'updateSubShare',
        approvedCalendarIds: input.calendarIds,
        onMiniAppsTooLarge: input.onMiniAppsTooLarge,
      });

      const bundle = await bundleSubShareContent({
        hostUid: current.hostUid,
        boards: input.boards,
        approvedCalendarIds: input.calendarIds,
        collaboratorsShareCanvas,
        services: await bundleServices(input.boards, input.calendarIds),
      });
      const [existing, existingKeys] = await Promise.all([
        getDocs(collection(db, SHARED_COLLECTIONS_SUBPATH, shareId, 'content')),
        getDocs(collection(db, SHARED_COLLECTIONS_SUBPATH, shareId, 'keys')),
      ]);
      await commitContentBatches({
        shareId,
        items: bundle.items,
        keys: bundle.keys,
        previousIds: existing.docs.map((d) => d.id),
        previousKeyIds: existingKeys.docs.map((d) => d.id),
        failedIds: bundle.failures.map((f) =>
          subShareContentId(f.kind, f.itemId)
        ),
        rosterSupports: input.rosterSupports,
      });
      input.onBundle?.(bundle);

      const stale = (current.boardIds ?? []).filter(
        (id) => !boardIds.includes(id)
      );
      if (stale.length > 0) {
        const cleanup = writeBatch(db);
        for (const id of stale) {
          cleanup.delete(
            doc(
              db,
              SHARED_COLLECTIONS_SUBPATH,
              shareId,
              SHARED_COLLECTION_BOARDS_SUBPATH,
              id
            )
          );
        }
        await cleanup.commit();
      }

      const versionBatch = writeBatch(db);
      versionBatch.update(parentRef, {
        contentVersion: (current.contentVersion ?? 1) + 1,
      });
      await versionBatch.commit();
    },
    [bundleServices, collaboratorsShareCanvas]
  );

  const extendSubstituteShare = useCallback(
    async (shareId: string, expiresAt: number): Promise<void> => {
      if (isAuthBypass) {
        const meta = mockCollStore.getCollection(shareId);
        if (meta) {
          mockCollStore.save(
            shareId,
            { ...meta, expiresAt, updatedAt: Date.now() },
            mockCollStore.getBoards(shareId)
          );
        }
        return;
      }
      const batch = writeBatch(db);
      batch.update(doc(db, SHARED_COLLECTIONS_SUBPATH, shareId), {
        expiresAt,
        updatedAt: Date.now(),
      });
      await batch.commit();
    },
    []
  );

  const expireSubstituteShare = useCallback(
    async (shareId: string): Promise<void> => {
      if (isAuthBypass) return;
      const batch = writeBatch(db);
      batch.update(doc(db, SHARED_COLLECTIONS_SUBPATH, shareId), {
        expiresAt: Date.now() - 1,
        updatedAt: Date.now(),
      });
      await batch.commit();
    },
    []
  );

  const listHostSubShares = useCallback(
    async (hostUid: string): Promise<SharedCollection[]> => {
      if (isAuthBypass) return [];
      try {
        const snap = await getDocs(
          query(
            collection(db, SHARED_COLLECTIONS_SUBPATH),
            where('hostUid', '==', hostUid)
          )
        );
        const now = Date.now();
        return snap.docs
          .map((d) => d.data() as SharedCollection)
          .filter(
            (c) => c.intendedMode === 'substitute' && (c.expiresAt ?? 0) > now
          )
          .sort(
            (a, b) =>
              (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt)
          );
      } catch (err) {
        logError('useSharedCollection.listHostSubShares', err, { hostUid });
        return [];
      }
    },
    []
  );

  const loadSharedCollection = useCallback(
    async (shareId: string): Promise<LoadSharedCollectionResult> => {
      if (isAuthBypass) {
        const meta = mockCollStore.getCollection(shareId);
        if (!meta) return { ok: false, reason: 'not-found' };
        if (
          meta.intendedMode === 'substitute' &&
          meta.expiresAt &&
          meta.expiresAt < Date.now()
        ) {
          return { ok: false, reason: 'expired' };
        }
        return { ok: true, meta };
      }
      try {
        const parentRef = doc(db, SHARED_COLLECTIONS_SUBPATH, shareId);
        const snap = await getDoc(parentRef);
        if (!snap.exists()) return { ok: false, reason: 'not-found' };
        const data = snap.data() as SharedCollection;
        if (
          data.intendedMode === 'substitute' &&
          data.expiresAt &&
          data.expiresAt < Date.now()
        ) {
          return { ok: false, reason: 'expired' };
        }
        return { ok: true, meta: data };
      } catch (err) {
        logError('useSharedCollection.loadSharedCollection', err, { shareId });
        const code =
          err && typeof err === 'object' && 'code' in err
            ? (err as { code?: unknown }).code
            : undefined;
        if (code === 'permission-denied') {
          return { ok: false, reason: 'unauthorized' };
        }
        return { ok: false, reason: 'error' };
      }
    },
    []
  );

  const loadSharedCollectionBoards = useCallback(
    async (shareId: string, boardIds: string[]): Promise<Dashboard[]> => {
      if (isAuthBypass) {
        try {
          const allBoards = mockCollStore.getBoards(shareId);
          const byId = new Map(allBoards.map((b) => [b.id, b]));
          return boardIds
            .map((id) => byId.get(id))
            .filter((d): d is Dashboard => Boolean(d));
        } catch (err) {
          logError('useSharedCollection.loadSharedCollectionBoards', err, {
            shareId,
            boardIdCount: boardIds.length,
          });
          return [];
        }
      }
      try {
        const colRef = collection(
          db,
          SHARED_COLLECTIONS_SUBPATH,
          shareId,
          SHARED_COLLECTION_BOARDS_SUBPATH
        );
        const snap = await getDocs(colRef);
        const byId = new Map<string, Dashboard>();
        for (const d of snap.docs) {
          const data = d.data() as SharedCollectionBoardDoc;
          byId.set(d.id, data.dashboard);
        }
        return boardIds
          .map((id) => byId.get(id))
          .filter((d): d is Dashboard => Boolean(d));
      } catch (err) {
        logError('useSharedCollection.loadSharedCollectionBoards', err, {
          shareId,
          boardIdCount: boardIds.length,
        });
        return [];
      }
    },
    []
  );

  return {
    shareCollection,
    shareSubstituteCollection,
    updateSubstituteShare,
    extendSubstituteShare,
    expireSubstituteShare,
    listHostSubShares,
    loadSharedCollection,
    loadSharedCollectionBoards,
  };
};

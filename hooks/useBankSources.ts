import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  Plc,
  PlcQuestionBankEntry,
  QuestionBankData,
  QuestionBankMetadata,
  QuizBankSlot,
  QuizData,
  SyncedQuestionBank,
} from '@/types';
import {
  bankSlotKey,
  randomBankSlots,
  type BankContent,
} from '@/utils/questionBanks';
import {
  mergeBankSources,
  withDistrictBankSources,
  type BankSource,
  type SharedBankRow,
} from '@/utils/questionBankRecords';
import { useDistrictBankLinks } from './useDistrictLibrary';
import { logError } from '@/utils/logError';
import { usePlcs } from './usePlcs';
import {
  useQuestionBanks,
  BANKS_COLLECTION,
  SYNCED_BANKS_COLLECTION,
} from './useQuestionBanks';

export type { BankSource } from '@/utils/questionBankRecords';

export interface UseBankSourcesResult {
  sources: BankSource[];
  loading: boolean;
  loadBankContent: (source: BankSource) => Promise<BankContent>;
  loadBankContentsForQuiz: (
    quiz: Pick<QuizData, 'bankSlots'>
  ) => Promise<Map<string, BankContent>>;
}

export function toBankContent(
  data: Pick<BankContent, 'id' | 'title' | 'stimuli' | 'targets'> & {
    questions?: BankContent['questions'];
  }
): BankContent {
  return {
    id: data.id,
    title: data.title,
    questions: data.questions ?? [],
    ...(data.stimuli ? { stimuli: data.stimuli } : {}),
    ...(data.targets ? { targets: data.targets } : {}),
  };
}

export type TrustedPlc = Pick<Plc, 'id' | 'memberUids'>;

async function readSyncedBank(
  syncGroupId: string
): Promise<SyncedQuestionBank> {
  const snap = await getDoc(doc(db, SYNCED_BANKS_COLLECTION, syncGroupId));
  if (!snap.exists()) {
    throw new Error('This shared bank is no longer available.');
  }
  return snap.data() as SyncedQuestionBank;
}

function syncedBankContent(data: SyncedQuestionBank): BankContent {
  return {
    ...toBankContent(data),
    ...(data.ownerUid ? { syncOwnerUid: data.ownerUid } : {}),
    ...(data.districtItemId ? { districtItemId: data.districtItemId } : {}),
  };
}

export function verifiedPlcOwner(
  data: Pick<SyncedQuestionBank, 'ownerUid' | 'plcIds'>,
  plcs: readonly TrustedPlc[]
): string | null {
  const owner = data.ownerUid;
  if (!owner) return null;
  const shared = data.plcIds ?? [];
  return plcs.some((p) => shared.includes(p.id) && p.memberUids.includes(owner))
    ? owner
    : null;
}

export async function loadSyncedBankContent(
  syncGroupId: string,
  expectedOwnerUid?: string
): Promise<BankContent> {
  const data = await readSyncedBank(syncGroupId);
  if (expectedOwnerUid && data.ownerUid !== expectedOwnerUid) {
    throw new Error('This shared bank is no longer available.');
  }
  return syncedBankContent(data);
}

export function expectedSlotOwner(
  slot: Pick<QuizBankSlot, 'bankId' | 'syncOwnerUid'>,
  banks: readonly Pick<QuestionBankMetadata, 'id'>[],
  userId: string | undefined
): string | null {
  if (slot.syncOwnerUid) return slot.syncOwnerUid;
  if (!userId) return null;
  return banks.some((b) => b.id === slot.bankId) ? userId : null;
}

async function loadSlotSyncedBank(
  slot: Pick<
    QuizBankSlot,
    'bankId' | 'syncGroupId' | 'syncOwnerUid' | 'districtItemId'
  > & { syncGroupId: string },
  banks: readonly Pick<QuestionBankMetadata, 'id'>[],
  userId: string | undefined,
  plcs: readonly TrustedPlc[]
): Promise<BankContent> {
  const owner = expectedSlotOwner(slot, banks, userId);
  if (owner) return loadSyncedBankContent(slot.syncGroupId, owner);
  const data = await readSyncedBank(slot.syncGroupId);
  const district =
    !!slot.districtItemId && data.districtItemId === slot.districtItemId;
  if (district || verifiedPlcOwner(data, plcs)) return syncedBankContent(data);
  throw new Error('This shared bank slot has no verified owner.');
}

export async function pinPlcBankSlots(
  slots: readonly QuizBankSlot[],
  plc: TrustedPlc
): Promise<QuizBankSlot[]> {
  return Promise.all(
    slots.map(async (slot) => {
      if (!slot.syncGroupId || slot.syncOwnerUid || slot.districtItemId)
        return slot;
      try {
        const data = await readSyncedBank(slot.syncGroupId);
        const owner = verifiedPlcOwner(data, [plc]);
        if (owner) return { ...slot, syncOwnerUid: owner };
      } catch (err) {
        logError('useBankSources.pinPlcBankSlots', err, {
          syncGroupId: slot.syncGroupId,
        });
      }
      return slot;
    })
  );
}

export async function loadBankContentsFor(
  quiz: Pick<QuizData, 'bankSlots'>,
  banks: readonly Pick<QuestionBankMetadata, 'id' | 'driveFileId'>[],
  loadBankData: (driveFileId: string) => Promise<QuestionBankData>,
  userId?: string,
  plcs: readonly TrustedPlc[] = []
): Promise<Map<string, BankContent>> {
  const out = new Map<string, BankContent>();
  const slotsByKey = new Map(
    randomBankSlots(quiz).map((s) => [bankSlotKey(s), s])
  );
  await Promise.all(
    [...slotsByKey].map(async ([key, slot]) => {
      try {
        if (slot.syncGroupId) {
          out.set(
            key,
            await loadSlotSyncedBank(
              { ...slot, syncGroupId: slot.syncGroupId },
              banks,
              userId,
              plcs
            )
          );
          return;
        }
        const meta = banks.find((b) => b.id === slot.bankId);
        if (!meta) throw new Error('Bank not in library');
        const data = await loadBankData(meta.driveFileId);
        out.set(key, toBankContent(data));
      } catch (err) {
        logError('useBankSources.loadBankContentsForQuiz', err, {
          slotKey: key,
          bankId: slot.bankId,
        });
      }
    })
  );
  return out;
}

export async function loadBankContentsOnce(
  quiz: Pick<QuizData, 'bankSlots'>,
  userId: string,
  loadBankData: (driveFileId: string) => Promise<QuestionBankData>
): Promise<Map<string, BankContent>> {
  const slots = randomBankSlots(quiz);
  const bankIds = [...new Set(slots.map((s) => s.bankId))];
  const readOwnBanks = async (): Promise<QuestionBankMetadata[]> => {
    const snaps = await Promise.all(
      bankIds.map((id) =>
        getDoc(doc(db, 'users', userId, BANKS_COLLECTION, id))
      )
    );
    return snaps.flatMap((snap, i) =>
      snap.exists()
        ? [{ ...(snap.data() as QuestionBankMetadata), id: bankIds[i] }]
        : []
    );
  };
  const readPlcs = async (): Promise<TrustedPlc[]> => {
    if (!slots.some((s) => s.syncGroupId && !s.syncOwnerUid)) return [];
    const snap = await getDocs(
      query(
        collection(db, 'plcs'),
        where('memberUids', 'array-contains', userId)
      )
    );
    return snap.docs.map((d) => ({
      id: d.id,
      memberUids: (d.data() as Pick<Plc, 'memberUids'>).memberUids,
    }));
  };
  const [banks, plcs] = await Promise.all([readOwnBanks(), readPlcs()]);
  return loadBankContentsFor(quiz, banks, loadBankData, userId, plcs);
}

export function useBankSources(
  userId: string | undefined,
  options: { districtLibrary?: boolean } = {}
): UseBankSourcesResult {
  const districtLinks = useDistrictBankLinks(
    userId,
    options.districtLibrary === true
  );
  const {
    banks,
    loading: banksLoading,
    loadBankData,
  } = useQuestionBanks(userId);
  const { plcs, loading: plcsLoading } = usePlcs({ enabled: !!userId });
  const [sharedByPlc, setSharedByPlc] = useState<
    Record<string, PlcQuestionBankEntry[]>
  >({});

  const plcKey = plcs
    .map((p) => p.id)
    .sort()
    .join('|');

  useEffect(() => {
    if (!userId || !plcKey) return;
    const unsubs = plcKey.split('|').map((plcId) =>
      onSnapshot(
        collection(db, 'plcs', plcId, BANKS_COLLECTION),
        (snap) => {
          const entries = snap.docs.map(
            (d) => d.data() as PlcQuestionBankEntry
          );
          setSharedByPlc((prev) => ({ ...prev, [plcId]: entries }));
        },
        (err) => {
          logError('useBankSources.onSnapshot', err, { plcId });
          setSharedByPlc((prev) => ({ ...prev, [plcId]: [] }));
        }
      )
    );
    return () => {
      unsubs.forEach((u) => u());
      setSharedByPlc({});
    };
  }, [userId, plcKey]);

  const sharedLoading = plcs.some((p) => !(p.id in sharedByPlc));

  const sources = useMemo(() => {
    const nameById = new Map(plcs.map((p) => [p.id, p.name]));
    const rows: SharedBankRow[] = [];
    for (const [plcId, entries] of Object.entries(sharedByPlc)) {
      if (!nameById.has(plcId)) continue;
      for (const entry of entries) {
        rows.push({ plcId, plcName: nameById.get(plcId) ?? '', entry });
      }
    }
    rows.sort((a, b) => b.entry.sharedAt - a.entry.sharedAt);
    return withDistrictBankSources(
      mergeBankSources(banks, rows, userId),
      districtLinks
    );
  }, [banks, plcs, sharedByPlc, userId, districtLinks]);

  const loadBankContent = useCallback(
    async (source: BankSource): Promise<BankContent> => {
      if (source.kind === 'plc') {
        if (!source.syncGroupId) throw new Error('Shared bank has no group id');
        return loadSyncedBankContent(source.syncGroupId, source.syncOwnerUid);
      }
      if (source.kind === 'district') {
        if (!source.syncGroupId)
          throw new Error('Library bank has no group id');
        return loadSyncedBankContent(source.syncGroupId, source.syncOwnerUid);
      }
      if (!source.driveFileId) throw new Error('Bank has no Drive file');
      const data = await loadBankData(source.driveFileId);
      return toBankContent(data);
    },
    [loadBankData]
  );

  const loadBankContentsForQuiz = useCallback(
    (quiz: Pick<QuizData, 'bankSlots'>) =>
      loadBankContentsFor(quiz, banks, loadBankData, userId, plcs),
    [banks, loadBankData, userId, plcs]
  );

  return {
    sources,
    loading: banksLoading || plcsLoading || sharedLoading,
    loadBankContent,
    loadBankContentsForQuiz,
  };
}

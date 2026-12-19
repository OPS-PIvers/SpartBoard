import type { QuestionBankMetadata, QuizBankSlot, QuizData } from '@/types';

export interface SharedBankRef {
  syncGroupId?: string;
  plcId?: string;
}

export interface BankSlotShareReconciliation {
  bankSlots: QuizBankSlot[];
  changed: boolean;
  unsharedBankTitles: string[];
}

export function reconcileBankSlotsForPlcShare(
  quiz: Pick<QuizData, 'bankSlots'>,
  ownBanks: readonly QuestionBankMetadata[],
  plcId: string,
  sharedSources: readonly SharedBankRef[] = [],
  ownerUid?: string
): BankSlotShareReconciliation {
  const unsharedBankTitles: string[] = [];
  let changed = false;
  const bankSlots = (quiz.bankSlots ?? []).map((slot) => {
    if (slot.mode !== 'random') return slot;
    if (slot.districtItemId && slot.syncGroupId) return slot;
    const own = ownBanks.find((b) => b.id === slot.bankId);
    if (own) {
      const sync = own.sync;
      if (!sync || !sync.plcIds.includes(plcId)) {
        if (!unsharedBankTitles.includes(own.title))
          unsharedBankTitles.push(own.title);
        return slot;
      }
      if (
        slot.syncGroupId === sync.groupId &&
        (!ownerUid || slot.syncOwnerUid === ownerUid)
      )
        return slot;
      changed = true;
      return {
        ...slot,
        syncGroupId: sync.groupId,
        ...(ownerUid ? { syncOwnerUid: ownerUid } : {}),
      };
    }
    const viaPlc = sharedSources.some(
      (s) =>
        !!slot.syncGroupId &&
        s.syncGroupId === slot.syncGroupId &&
        s.plcId === plcId
    );
    if (!viaPlc && !unsharedBankTitles.includes(slot.bankTitle))
      unsharedBankTitles.push(slot.bankTitle);
    return slot;
  });
  return { bankSlots, changed, unsharedBankTitles };
}

export function unsharedBanksMessage(titles: readonly string[]): string {
  const list = titles.map((t) => `"${t}"`).join(', ');
  return `Share the bank${titles.length === 1 ? '' : 's'} ${list} with this PLC first (Banks tab → Share with PLC).`;
}

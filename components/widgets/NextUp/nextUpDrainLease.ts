import {
  deleteField,
  doc,
  runTransaction,
  updateDoc,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import type { NextUpDrainLease } from '@/types';

export const NEXT_UP_TAKEOVER_MS = 10_000;
export const NEXT_UP_RETRY_MS = 10_000;
const RETRY_CAP_MS = 120_000;
const CLAIM_TIMEOUT_MS = 8_000;
const TAB_ID_KEY = 'nextUpTabId';
const TAB_CHANNEL = 'nextup-tab-id';
const TAB_CHECK_MS = 150;

const newTabId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;

let tabId: Promise<string> | null = null;
let resolvedTabId: string | null = null;

const pickTabId = async (): Promise<string> => {
  let stored: string | null = null;
  try {
    stored = sessionStorage.getItem(TAB_ID_KEY);
  } catch {
    stored = null;
  }
  let id = stored ?? newTabId();
  if (stored && typeof BroadcastChannel === 'function') {
    const channel = new BroadcastChannel(TAB_CHANNEL);
    const taken = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), TAB_CHECK_MS);
      channel.onmessage = (event: MessageEvent<unknown>) => {
        if (event.data === `taken:${stored}`) {
          clearTimeout(timer);
          resolve(true);
        }
      };
      channel.postMessage(`ask:${stored}`);
    });
    channel.close();
    if (taken) id = newTabId();
  } else if (stored) {
    id = newTabId();
  }
  try {
    sessionStorage.setItem(TAB_ID_KEY, id);
  } catch {
    // Without storage a reload is a new tab, which only delays the first join.
  }
  if (typeof BroadcastChannel === 'function') {
    const channel = new BroadcastChannel(TAB_CHANNEL);
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data === `ask:${id}`) channel.postMessage(`taken:${id}`);
    };
  }
  resolvedTabId = id;
  return id;
};

export const getNextUpTabId = (): Promise<string> => (tabId ??= pickTabId());

export const knownNextUpTabId = (): string | null => resolvedTabId;

const activeControllers = new Map<string, number>();

export const trackNextUpController = (sessionId: string): (() => boolean) => {
  activeControllers.set(sessionId, (activeControllers.get(sessionId) ?? 0) + 1);
  return () => {
    const left = (activeControllers.get(sessionId) ?? 1) - 1;
    if (left > 0) activeControllers.set(sessionId, left);
    else activeControllers.delete(sessionId);
    return left > 0;
  };
};

export const nextUpControllerLive = (sessionId: string): boolean =>
  (activeControllers.get(sessionId) ?? 0) > 0;

export interface DrainClaim {
  won: boolean;
  acquired: boolean;
  seq: number;
}

const leaseOf = (value: unknown): NextUpDrainLease | null => {
  if (!value || typeof value !== 'object') return null;
  const { clientId, seq } = value as Partial<NextUpDrainLease>;
  if (typeof clientId !== 'string' || typeof seq !== 'number') return null;
  return { clientId, seq };
};

export const decideDrainClaim = (
  current: unknown,
  clientId: string,
  takeoverSeq?: number
): { claim: DrainClaim; write: NextUpDrainLease | null } => {
  const lease = leaseOf(current);
  if (lease?.clientId === clientId) {
    return {
      claim: { won: true, acquired: false, seq: lease.seq },
      write: null,
    };
  }
  if (!lease || lease.seq === takeoverSeq) {
    const write = { clientId, seq: (lease?.seq ?? 0) + 1 };
    return { claim: { won: true, acquired: true, seq: write.seq }, write };
  }
  return {
    claim: { won: false, acquired: false, seq: lease.seq },
    write: null,
  };
};

export const claimNextUpDrain = async (
  sessionId: string,
  clientId: string,
  takeoverSeq?: number
): Promise<DrainClaim> => {
  const fallback: DrainClaim = { won: true, acquired: false, seq: -1 };
  if (isAuthBypass) return fallback;
  const ref = doc(db, 'nextup_sessions', sessionId);
  const claim = runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return fallback;
    const data = snap.data() as { drainLease?: unknown };
    const { claim: verdict, write } = decideDrainClaim(
      data.drainLease,
      clientId,
      takeoverSeq
    );
    if (write) tx.update(ref, { drainLease: write });
    return verdict;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<DrainClaim>((resolve) => {
    timer = setTimeout(() => resolve(fallback), CLAIM_TIMEOUT_MS);
  });
  try {
    return await Promise.race([claim.catch(() => fallback), timeout]);
  } finally {
    clearTimeout(timer);
  }
};

export const releaseNextUpDrain = async (
  sessionId: string,
  clientId: string,
  confirm: boolean
): Promise<void> => {
  if (isAuthBypass) return;
  const ref = doc(db, 'nextup_sessions', sessionId);
  if (!confirm) {
    await updateDoc(ref, { drainLease: deleteField() });
    return;
  }
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const lease = leaseOf((snap.data() as { drainLease?: unknown }).drainLease);
    if (lease?.clientId === clientId) {
      tx.update(ref, { drainLease: deleteField() });
    }
  });
};

export interface EntryLike {
  id: string;
}

export interface DrainController<T extends EntryLike> {
  onEntries: (entries: T[]) => void;
  holding: () => boolean;
  stop: () => boolean;
}

export function createNextUpDrainController<T extends EntryLike>(opts: {
  claim: (takeoverSeq?: number) => Promise<DrainClaim>;
  drain: (entries: T[], acquired: boolean) => Promise<void>;
  takeoverMs?: number;
  retryMs?: number;
}): DrainController<T> {
  const takeoverMs = opts.takeoverMs ?? NEXT_UP_TAKEOVER_MS;
  const retryMs = opts.retryMs ?? NEXT_UP_RETRY_MS;
  let latest: T[] = [];
  let running = false;
  let again = false;
  let stopped = false;
  let holder = false;
  let watch: { ids: Set<string>; seq: number; due: boolean } | null = null;
  let reloadOwed = true;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = (ms: number, before?: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      before?.();
      void run();
    }, ms);
  };

  const step = async (): Promise<void> => {
    if (latest.length === 0) {
      watch = null;
      clearTimeout(timer);
      return;
    }
    let takeoverSeq: number | undefined;
    if (watch) {
      const { ids } = watch;
      if (!latest.some((entry) => ids.has(entry.id))) {
        watch = null;
        clearTimeout(timer);
      } else if (!watch.due) {
        return;
      } else {
        takeoverSeq = watch.seq;
      }
    }
    const claim = await opts.claim(takeoverSeq);
    if (stopped) return;
    holder = claim.won && claim.seq >= 0;
    if (!claim.won) {
      const next = {
        ids: new Set(latest.map((entry) => entry.id)),
        seq: claim.seq,
        due: false,
      };
      watch = next;
      schedule(takeoverMs, () => {
        next.due = true;
      });
      return;
    }
    watch = null;
    clearTimeout(timer);
    const acquired = claim.acquired || reloadOwed;
    try {
      await opts.drain(latest, acquired);
      reloadOwed = false;
      failures = 0;
    } catch (error) {
      console.error('[NextUp] Failed to add students to the queue:', error);
      if (acquired) reloadOwed = true;
      failures++;
      if (!stopped) {
        schedule(Math.min(retryMs * 2 ** (failures - 1), RETRY_CAP_MS));
      }
    }
  };

  const run = async (): Promise<void> => {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        await step();
      } while (again && !stopped);
    } finally {
      running = false;
    }
  };

  return {
    onEntries: (entries) => {
      latest = entries;
      void run();
    },
    holding: () => holder,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      return holder;
    },
  };
}

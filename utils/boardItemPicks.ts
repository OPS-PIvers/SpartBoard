import {
  arrayUnion,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { isViewAsTab } from '@/utils/viewAsTab';
import type { SharedBoardItemKind } from '@/utils/sharedBoardItems';
import type { WidgetType } from '@/types';

const ITEM_KEYS: Partial<
  Record<WidgetType, { key: string; owner: string; kind: SharedBoardItemKind }>
> = {
  quiz: { key: 'selectedQuizId', owner: 'selectedQuizOwnerUid', kind: 'quiz' },
  'video-activity': {
    key: 'selectedActivityId',
    owner: 'selectedActivityOwnerUid',
    kind: 'videoActivity',
  },
  'guided-learning': {
    key: 'playerSetId',
    owner: 'playerSetOwnerUid',
    kind: 'guidedLearning',
  },
  flashcards: {
    key: 'presentSetId',
    owner: 'presentSetOwnerUid',
    kind: 'flashcards',
  },
  smartNotebook: {
    key: 'activeNotebookId',
    owner: 'activeNotebookOwnerUid',
    kind: 'notebook',
  },
  projects: { key: 'projectId', owner: 'projectOwnerUid', kind: 'project' },
};

export type BoardItemPickKind = SharedBoardItemKind | 'activityWall';

const PICK_KEYS: Partial<
  Record<WidgetType, { key: string; owner: string; kind: BoardItemPickKind }>
> = {
  ...ITEM_KEYS,
  'activity-wall': {
    key: 'activeActivityId',
    owner: 'activeActivityOwnerUid',
    kind: 'activityWall',
  },
};

export interface BoardItemWidget {
  type: WidgetType;
  config?: unknown;
}

const picksRef = (uid: string, shareId: string) =>
  doc(db, 'users', uid, 'board_item_picks', shareId);

export function boardItemPickKey(
  kind: BoardItemPickKind,
  itemId: string
): string {
  return `${kind}_${itemId}`;
}

export const showsLibraryItem = (type: string): boolean =>
  Object.prototype.hasOwnProperty.call(ITEM_KEYS, type);

export function boardItemPickOf(
  type: WidgetType,
  config: Record<string, unknown> | undefined
): string | null {
  const ref = PICK_KEYS[type];
  const id = ref ? config?.[ref.key] : undefined;
  return ref && typeof id === 'string' && id
    ? boardItemPickKey(ref.kind, id)
    : null;
}

export function ownBoardItemPicks(
  widgets: readonly BoardItemWidget[],
  uid: string,
  libraryItemsOnly = false
): string[] {
  const picks = new Set<string>();
  for (const w of widgets) {
    const config =
      w.config && typeof w.config === 'object'
        ? (w.config as Record<string, unknown>)
        : undefined;
    const ref = (libraryItemsOnly ? ITEM_KEYS : PICK_KEYS)[w.type];
    if (!ref) continue;
    const owner = config?.[ref.owner];
    if (typeof owner === 'string' && owner && owner !== uid) continue;
    const pick = boardItemPickOf(w.type, config);
    if (pick) picks.add(pick);
  }
  return [...picks];
}

export function restoredBoardItemPicks(
  before: readonly (BoardItemWidget & { id: string })[],
  after: readonly (BoardItemWidget & { id: string })[],
  uid: string
): string[] {
  const had = new Map(
    before.map((w) => [
      w.id,
      boardItemPickOf(w.type, w.config as Record<string, unknown> | undefined),
    ])
  );
  const restored = after.filter((w) => {
    const pick = boardItemPickOf(
      w.type,
      w.config as Record<string, unknown> | undefined
    );
    return pick !== null && had.get(w.id) !== pick;
  });
  return ownBoardItemPicks(restored, uid);
}

export function boardItemPickFromPatch(
  type: WidgetType,
  before: Record<string, unknown> | undefined,
  patch: Record<string, unknown> | undefined
): string | null {
  const ref = PICK_KEYS[type];
  if (!ref || !patch || !(ref.key in patch)) return null;
  if (patch[ref.key] === before?.[ref.key]) return null;
  return boardItemPickOf(type, patch);
}

export async function recordBoardItemPicks(
  uid: string,
  shareId: string,
  keys: readonly string[]
): Promise<void> {
  if (!keys.length || isViewAsTab) return;
  try {
    await setDoc(
      picksRef(uid, shareId),
      { items: arrayUnion(...keys) },
      { merge: true }
    );
  } catch (err) {
    logError('recordBoardItemPicks', err, { shareId });
  }
}

export async function readBoardItemPicks(
  uid: string,
  shareId: string
): Promise<string[] | null> {
  try {
    const snap = await getDoc(picksRef(uid, shareId));
    if (!snap.exists()) return null;
    const items: unknown = snap.data().items;
    return Array.isArray(items)
      ? items.filter((k): k is string => typeof k === 'string')
      : [];
  } catch (err) {
    logError('readBoardItemPicks', err, { shareId });
    return [];
  }
}

export async function isBoardItemPicked(
  uid: string,
  shareId: string,
  key: string
): Promise<boolean> {
  const snap = await getDoc(picksRef(uid, shareId));
  const items: unknown = snap.exists() ? snap.data().items : undefined;
  return Array.isArray(items) && items.includes(key);
}

export function watchBoardItemPick(
  uid: string,
  shareId: string,
  key: string,
  onPicked: () => void
): () => void {
  return onSnapshot(
    picksRef(uid, shareId),
    (snap) => {
      const items: unknown = snap.exists() ? snap.data().items : undefined;
      if (Array.isArray(items) && items.includes(key)) onPicked();
    },
    (err) => logError('watchBoardItemPick', err, { shareId })
  );
}

const seeds = new Map<string, Promise<boolean>>();

const isBoardItemWidget = (w: unknown): w is BoardItemWidget =>
  !!w &&
  typeof w === 'object' &&
  typeof (w as { type?: unknown }).type === 'string';

export function noteBoardItemPicksSeeding(
  uid: string,
  shareId: string,
  seeding: Promise<void>
): void {
  seeds.set(
    `${uid}/${shareId}`,
    seeding.then(
      () => true,
      () => true
    )
  );
}

export const LEGACY_PICKS_SHARE_CUTOFF_MS = Date.UTC(2026, 10, 9, 12);

export function seedLegacyBoardItemPicks(
  uid: string,
  shareId: string
): Promise<boolean> {
  const id = `${uid}/${shareId}`;
  const known = seeds.get(id);
  if (known) return known;
  const run = (async () => {
    if (isViewAsTab) return false;
    const share = await getDoc(doc(db, 'shared_boards', shareId));
    if (!share.exists()) return false;
    const data = share.data();
    const sharedAt: unknown = data.sharedAt;
    if (
      typeof sharedAt === 'number' &&
      sharedAt >= LEGACY_PICKS_SHARE_CUTOFF_MS
    )
      return false;
    const picks = await getDoc(picksRef(uid, shareId));
    if (picks.exists() && picks.data().legacySeeded === true) return false;
    const widgets: unknown = data.widgets;
    const keys = Array.isArray(widgets)
      ? ownBoardItemPicks(widgets.filter(isBoardItemWidget), uid, true)
      : [];
    await setDoc(
      picksRef(uid, shareId),
      keys.length
        ? { items: arrayUnion(...keys), legacySeeded: true }
        : { legacySeeded: true },
      { merge: true }
    );
    return keys.length > 0;
  })().catch((err: unknown) => {
    seeds.delete(id);
    logError('seedLegacyBoardItemPicks', err, { shareId });
    return false;
  });
  seeds.set(id, run);
  return run;
}

export function resetBoardItemPickSeeds(): void {
  seeds.clear();
}

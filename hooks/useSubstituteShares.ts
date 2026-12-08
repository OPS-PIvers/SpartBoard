/**
 * Substitute-share read hooks for the `/subs` portal.
 *
 * - `useSubstituteShares(buildingId)` — live list of un-expired substitute
 *   shares in the given building, ordered by `sharedAt` desc.
 * - `useSubstituteShare(shareId)` — live single-doc subscription for the
 *   sub-board view.
 *
 * Schema: see `SubstituteShareFields` in types.ts. `firestore.rules` splits
 * these reads: `allow get` gates single-doc reads on host/admin/@orono +
 * expiresAt, while `allow list` is evaluated against the query — it can only
 * see fields pinned by an equality filter (here: intendedMode), so expiry is
 * filtered below rather than in rules.
 */

import { useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { canonicalBuildingId } from '@/config/buildings';
import type { SubShareNavSource } from '@/components/subs/subShareNav';
import { logError } from '@/utils/logError';
import type {
  Dashboard,
  SharedBoardIntendedMode,
  SharedCollection,
  SharedCollectionBoardDoc,
  SubstituteShareFields,
  SubstituteShareDriveGrant,
} from '@/types';

/**
 * Maps known Firestore error codes to user-friendly messages so that raw SDK
 * strings (e.g. "Missing or insufficient permissions.") never surface in the
 * UI. The original error is still reported via logError for debugging.
 */
function friendlySubShareError(err: {
  code?: string;
  message?: string;
}): string {
  switch (err.code) {
    case 'permission-denied':
      return 'You do not have permission to view this board.';
    case 'unavailable':
      return 'Could not reach the server. Check your internet connection.';
    case 'not-found':
      return 'This board could not be found.';
    default:
      return 'This board could not be loaded.';
  }
}

/**
 * Firestore-side shape of a substitute share doc. The persisted widgets
 * array doubles as `initialState` at creation time — we trust the latter
 * to deep-clone from on Reset and never mutate it.
 */
export interface SubstituteShareDoc
  extends Omit<Dashboard, 'id'>, Partial<SubstituteShareFields> {
  shareId: string;
  intendedMode?: SharedBoardIntendedMode;
  originalAuthor?: string;
  originalAuthorName?: string;
  sharedAt?: number;
  widgetCount?: number;
}

interface UseSubstituteSharesState {
  shares: SubstituteShareDoc[];
  loading: boolean;
  error: string | null;
  /** The rules refused the list read. */
  denied: boolean;
}

interface ShareSnapshot {
  buildingId: string;
  shares: SubstituteShareDoc[];
  error: string | null;
  denied?: boolean;
}

const MAX_PERMISSION_DENIED_RETRIES = 3;

/**
 * Live list of substitute shares in the given building. The `allow list` rule
 * gates @orono callers on `intendedMode == 'substitute'`; the `expiresAt`
 * range filter below narrows the result set but is invisible to rules.
 */
export function useSubstituteShares(
  buildingId: string
): UseSubstituteSharesState {
  const [snapshot, setSnapshot] = useState<ShareSnapshot | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const retryCountRef = useRef(0);
  const prevBuildingIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    // Reset only on actual buildingId change — retryToken bumps also re-run this effect.
    if (prevBuildingIdRef.current !== buildingId) {
      retryCountRef.current = 0;
      prevBuildingIdRef.current = buildingId;
    }
    if (!buildingId) return;
    const canonical = canonicalBuildingId(buildingId);
    const q = query(
      collection(db, 'shared_boards'),
      where('intendedMode', '==', 'substitute'),
      where('buildingId', '==', canonical),
      where('expiresAt', '>', Date.now())
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        retryCountRef.current = 0;
        const now = Date.now();
        const shares: SubstituteShareDoc[] = [];
        snap.docs.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          const expiresAt =
            typeof data.expiresAt === 'number' ? data.expiresAt : 0;
          if (expiresAt <= now) return;
          shares.push({
            ...(data as Omit<SubstituteShareDoc, 'shareId'>),
            shareId: d.id,
          });
        });
        shares.sort((a, b) => (b.sharedAt ?? 0) - (a.sharedAt ?? 0));
        setSnapshot({ buildingId: canonical, shares, error: null });
      },
      (err) => {
        if (
          err.code === 'permission-denied' &&
          retryCountRef.current < MAX_PERMISSION_DENIED_RETRIES
        ) {
          retryCountRef.current += 1;
          // Covers a stale-token race right after sign-in; clear the snapshot so callers see loading, not a stale list.
          setSnapshot(null);
          setRetryToken((t) => t + 1);
          return;
        }
        logError('useSubstituteShares.snapshot', err, {
          buildingId: canonical,
        });
        setSnapshot({
          buildingId: canonical,
          shares: [],
          error: friendlySubShareError(err),
          denied: err.code === 'permission-denied',
        });
      }
    );
    return unsub;
  }, [buildingId, retryToken]);

  if (!buildingId) {
    return { shares: [], loading: false, error: null, denied: false };
  }
  const canonical = canonicalBuildingId(buildingId);
  if (!snapshot || snapshot.buildingId !== canonical) {
    return { shares: [], loading: true, error: null, denied: false };
  }
  return {
    shares: snapshot.shares,
    loading: false,
    error: snapshot.error,
    denied: snapshot.denied ?? false,
  };
}

interface UseSubstituteShareState {
  share: SubstituteShareDoc | null;
  loading: boolean;
  error: string | null;
  // permission-denied on a substitute share most likely means expiry; useful for UI messaging.
  permissionDeniedLikelyExpired: boolean;
}

interface SingleSnapshot {
  shareId: string;
  share: SubstituteShareDoc | null;
  error: string | null;
  permissionDeniedLikelyExpired: boolean;
}

/** Live single-doc subscription for the sub-board view. */
export function useSubstituteShare(
  shareId: string | null,
  // Non-nullable: the building gate is a security control (see
  // useSubstituteCollectionBoard). The shared_boards read rule has no building
  // constraint, so any @orono user can fetch any unexpired substitute share by
  // id — reject docs whose building doesn't match the directory the sub is in.
  expectedBuildingId: string
): UseSubstituteShareState {
  const [snapshot, setSnapshot] = useState<SingleSnapshot | null>(null);

  useEffect(() => {
    if (!shareId) return;
    const ref = doc(db, 'shared_boards', shareId);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          setSnapshot({
            shareId,
            share: null,
            error: 'Share not found',
            permissionDeniedLikelyExpired: false,
          });
          return;
        }
        const data = snap.data() as Record<string, unknown>;
        if (data.intendedMode !== 'substitute') {
          setSnapshot({
            shareId,
            share: null,
            error: 'Not a substitute share',
            permissionDeniedLikelyExpired: false,
          });
          return;
        }
        // Defense-in-depth cross-building gate (mirrors
        // useSubstituteCollectionBoard). Fail closed: a missing/blank or
        // mismatched buildingId yields the error state rather than loading.
        const docBuildingId =
          typeof data.buildingId === 'string' ? data.buildingId : '';
        if (
          !docBuildingId ||
          canonicalBuildingId(docBuildingId) !==
            canonicalBuildingId(expectedBuildingId)
        ) {
          setSnapshot({
            shareId,
            share: null,
            error: 'This share is not available in your building.',
            permissionDeniedLikelyExpired: false,
          });
          return;
        }
        setSnapshot({
          shareId,
          share: {
            ...(data as Omit<SubstituteShareDoc, 'shareId'>),
            shareId: snap.id,
          },
          error: null,
          permissionDeniedLikelyExpired: false,
        });
      },
      (err) => {
        logError('useSubstituteShare.snapshot', err, { shareId });
        setSnapshot({
          shareId,
          share: null,
          error: friendlySubShareError(err),
          permissionDeniedLikelyExpired: err.code === 'permission-denied',
        });
      }
    );
    return unsub;
  }, [shareId, expectedBuildingId]);

  if (!shareId) {
    return {
      share: null,
      loading: false,
      error: null,
      permissionDeniedLikelyExpired: false,
    };
  }
  if (!snapshot || snapshot.shareId !== shareId) {
    return {
      share: null,
      loading: true,
      error: null,
      permissionDeniedLikelyExpired: false,
    };
  }
  return {
    share: snapshot.share,
    loading: false,
    error: snapshot.error,
    permissionDeniedLikelyExpired: snapshot.permissionDeniedLikelyExpired,
  };
}

interface UseSubstituteCollectionBoardState {
  share: SubstituteShareDoc | null;
  loading: boolean;
  error: string | null;
  /** The whole share's boards, so the sub can move between them in place. */
  navSource: SubShareNavSource | null;
  /** The content the sub is looking at, to notice a teacher's later push. */
  contentVersion: number | null;
}

interface CollectionBoardSnapshot {
  key: string;
  share: SubstituteShareDoc | null;
  error: string | null;
  navSource: SubShareNavSource | null;
  contentVersion: number | null;
}

/**
 * One-shot loader for a single Board inside a substitute-mode
 * `/shared_collections/{shareId}` doc, shaped as a {@link SubstituteShareDoc}
 * so it can be fed straight into `SubsDashboardProvider` / `SubBoardCanvas` —
 * the exact same render pipeline a single-board substitute share uses.
 *
 * Unlike `useSubstituteShare`, this does NOT subscribe. Collection shares are
 * frozen one-shot snapshots (see `useSharedCollection` — no onSnapshot), so a
 * single `getDoc` pair (parent meta + the one board sub-doc) is the right read.
 *
 * The parent doc carries the share-level metadata (intendedMode, expiresAt,
 * buildingId, hostDisplayName); the board sub-doc carries the frozen
 * `Dashboard`. We splice them into the `SubstituteShareDoc` contract:
 *   - widgets / background / settings / etc. come from the board's Dashboard
 *   - expiresAt / buildingId / originalAuthor(+Name) come from the parent
 *   - `initialState` is seeded from the board's widgets so the sub's
 *     "Reset board" deep-clones from the same baseline.
 *
 * The parent is re-read on every board switch on purpose, not as an oversight
 * to optimise away: it is where expiry, the building gate and boardIds
 * membership are re-checked, so a share ended mid-class stops the sub at their
 * next hop rather than at the next 60s tick.
 */
export function useSubstituteCollectionBoard(
  shareId: string | null,
  boardId: string | null,
  // Non-nullable: the building gate is a security control, so the type forces
  // every caller to supply a building rather than silently failing open on
  // null. (shareId/boardId stay nullable — the hook early-returns on those.)
  expectedBuildingId: string,
  // Bumping this re-reads the same board. Without it, retrying a board that
  // failed would be a no-op, since nothing else about the request changed.
  attempt = 0
): UseSubstituteCollectionBoardState {
  const [snapshot, setSnapshot] = useState<CollectionBoardSnapshot | null>(
    null
  );

  const key = shareId && boardId ? `${shareId}::${boardId}::${attempt}` : '';

  useEffect(() => {
    if (!shareId || !boardId) return;
    let cancelled = false;
    const requestKey = `${shareId}::${boardId}::${attempt}`;

    void (async () => {
      try {
        const parentRef = doc(db, 'shared_collections', shareId);
        const parentSnap = await getDoc(parentRef);
        if (cancelled) return;
        if (!parentSnap.exists()) {
          setSnapshot({
            key: requestKey,
            share: null,
            navSource: null,
            contentVersion: null,
            error: 'This folder could not be found.',
          });
          return;
        }
        const parent = parentSnap.data() as SharedCollection;
        if (parent.intendedMode !== 'substitute') {
          setSnapshot({
            key: requestKey,
            share: null,
            navSource: null,
            contentVersion: null,
            error: 'Not a substitute folder share.',
          });
          return;
        }
        // Substitute shares always carry `expiresAt` (enforced by the create
        // rule), so a missing value means a malformed/out-of-band doc — treat
        // it as expired rather than letting it load indefinitely.
        if (!parent.expiresAt || parent.expiresAt <= Date.now()) {
          setSnapshot({
            key: requestKey,
            share: null,
            navSource: null,
            contentVersion: null,
            error: 'This share has expired.',
          });
          return;
        }
        if (!parent.boardIds.includes(boardId)) {
          setSnapshot({
            key: requestKey,
            share: null,
            navSource: null,
            contentVersion: null,
            error: 'This board is not part of the shared folder.',
          });
          return;
        }
        // Defense-in-depth: the shared_collections read rule has no building
        // constraint, so any @orono user can fetch any unexpired substitute
        // doc by id. A sub with a stale URL or hand-built navigation state
        // could otherwise load a share from a different building. Reject when
        // the doc's building doesn't match the directory the sub is viewing.
        if (
          !parent.buildingId ||
          canonicalBuildingId(parent.buildingId) !==
            canonicalBuildingId(expectedBuildingId)
        ) {
          setSnapshot({
            key: requestKey,
            share: null,
            navSource: null,
            contentVersion: null,
            error: 'This share is not available in your building.',
          });
          return;
        }

        const boardRef = doc(
          db,
          'shared_collections',
          shareId,
          'boards',
          boardId
        );
        const boardSnap = await getDoc(boardRef);
        if (cancelled) return;
        if (!boardSnap.exists()) {
          setSnapshot({
            key: requestKey,
            share: null,
            navSource: null,
            contentVersion: null,
            error: 'This board could not be found in the folder.',
          });
          return;
        }
        const boardData = boardSnap.data() as SharedCollectionBoardDoc;
        const board = boardData.dashboard;
        const widgets = Array.isArray(board.widgets) ? board.widgets : [];

        // Splice parent metadata + frozen board into the SubstituteShareDoc
        // shape SubsDashboardProvider already understands. `id` is omitted by
        // the Omit<Dashboard,'id'> base; shareId stands in for it.
        const { id: _boardDocId, ...boardWithoutId } = board;
        const share: SubstituteShareDoc = {
          ...boardWithoutId,
          widgets,
          shareId: parent.shareId,
          intendedMode: 'substitute',
          buildingId: parent.buildingId,
          expiresAt: parent.expiresAt,
          initialState: widgets,
          ...(parent.sharedRosters
            ? { sharedRosters: parent.sharedRosters }
            : {}),
          originalAuthor: parent.hostUid,
          ...(parent.hostDisplayName
            ? { originalAuthorName: parent.hostDisplayName }
            : {}),
          name: board.name ?? parent.collection.name,
        };

        setSnapshot({
          key: requestKey,
          share,
          contentVersion: parent.contentVersion ?? 1,
          navSource: {
            boardIds: parent.boardIds,
            ...(parent.boards !== undefined && { boards: parent.boards }),
            ...(parent.sections !== undefined && {
              sections: parent.sections,
            }),
            ...(parent.defaultBoardId !== undefined && {
              defaultBoardId: parent.defaultBoardId,
            }),
          },
          error: null,
        });
      } catch (err) {
        logError('useSubstituteCollectionBoard.load', err, {
          shareId,
          boardId,
        });
        if (!cancelled) {
          setSnapshot({
            key: requestKey,
            share: null,
            navSource: null,
            contentVersion: null,
            error: friendlySubShareError(
              err as { code?: string; message?: string }
            ),
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [shareId, boardId, expectedBuildingId, attempt]);

  if (!shareId || !boardId) {
    return {
      share: null,
      loading: false,
      error: null,
      navSource: null,
      contentVersion: null,
    };
  }
  if (!snapshot || snapshot.key !== key) {
    return {
      share: null,
      loading: true,
      error: null,
      navSource: null,
      contentVersion: null,
    };
  }
  return {
    share: snapshot.share,
    loading: false,
    error: snapshot.error,
    navSource: snapshot.navSource,
    contentVersion: snapshot.contentVersion,
  };
}

/**
 * Watches a Collection share's `contentVersion` so a sub with the portal open
 * finds out their teacher pushed new boards. Only the parent doc is watched —
 * the boards themselves stay one-shot reads, taken when the sub accepts.
 *
 * Returns null until the first snapshot lands, and on a denied or failed read:
 * an unreadable share is the ended-share path, which the expiry check owns.
 */
export function useSubShareContentVersion(
  shareId: string | null
): number | null {
  const [live, setLive] = useState<{ shareId: string; version: number } | null>(
    null
  );

  useEffect(() => {
    if (!shareId) return;
    const unsub = onSnapshot(
      doc(db, 'shared_collections', shareId),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as SharedCollection;
        setLive({ shareId, version: data.contentVersion ?? 1 });
      },
      (err) => {
        logError('useSubShareContentVersion.snapshot', err, { shareId });
      }
    );
    return unsub;
  }, [shareId]);

  return live?.shareId === shareId ? live.version : null;
}

/** Re-export for callers (e.g. Phase 5 Drive grant types). */
export type { SubstituteShareDriveGrant };

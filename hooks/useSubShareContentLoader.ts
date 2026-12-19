import { useMemo } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { subShareContentId } from '@/utils/subShareContent';
import type { SubShareContentValue } from '@/context/SubShareContentContextValue';
import type {
  SubShareContentDoc,
  SubShareContentKind,
  SubstituteShareRoster,
} from '@/types';

const NO_ROSTERS: SubstituteShareRoster[] = [];

function isPermissionDenied(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: string }).code === 'permission-denied'
  );
}

export function useSubShareContentLoader(
  shareId: string | null,
  version: number,
  boardId: string | null = null,
  rosters: SubstituteShareRoster[] = NO_ROSTERS
): SubShareContentValue | null {
  const readers = useMemo(() => {
    if (!shareId) return null;
    const cache = new Map<string, Promise<unknown>>();
    const keyCache = new Map<
      string,
      Promise<{ payload: unknown; denied: boolean }>
    >();
    return {
      load: (kind: SubShareContentKind, itemId: string) => {
        const id = subShareContentId(kind, itemId);
        const hit = cache.get(id);
        if (hit) return hit;
        const read = getDoc(
          doc(db, 'shared_collections', shareId, 'content', id)
        )
          .then((snap) =>
            snap.exists()
              ? ((snap.data() as SubShareContentDoc).payload ?? null)
              : null
          )
          .catch((err: unknown) => {
            if (!(kind === 'calendar' && isPermissionDenied(err))) {
              logError('useSubShareContentLoader.load', err, { shareId, id });
            }
            return null;
          });
        cache.set(id, read);
        return read;
      },
      loadKey: (kind: SubShareContentKind, itemId: string) => {
        const id = subShareContentId(kind, itemId);
        const hit = keyCache.get(id);
        if (hit) return hit;
        const read = getDoc(doc(db, 'shared_collections', shareId, 'keys', id))
          .then((snap) => ({
            payload: snap.exists()
              ? ((snap.data() as SubShareContentDoc).payload ?? null)
              : null,
            denied: false,
          }))
          .catch((err: unknown) => {
            const denied = isPermissionDenied(err);
            if (!denied) {
              logError('useSubShareContentLoader.loadKey', err, {
                shareId,
                id,
              });
            }
            return { payload: null, denied };
          });
        keyCache.set(id, read);
        return read;
      },
    };
    // `version` is what empties the caches on a teacher's push; the readers
    // themselves never look at it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shareId, version]);

  return useMemo(
    () =>
      readers && shareId
        ? { shareId, version, boardId, rosters, ...readers }
        : null,
    [readers, shareId, version, boardId, rosters]
  );
}

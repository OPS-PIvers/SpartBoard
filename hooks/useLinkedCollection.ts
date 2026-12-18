import { useCallback, useMemo } from 'react';
import {
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { callShareMembership } from '@/utils/shareMembershipClient';
import type {
  LinkedCollection,
  LinkedCollectionBoard,
  LinkedCollectionMode,
  LinkedCollectionParticipant,
  LinkedCollectionSection,
} from '@/types';

export const LINKED_COLLECTIONS_PATH = 'linked_collections';
export const LINKED_COLLECTION_MAX_BOARDS = 200;
export const LINKED_COLLECTION_MAX_SECTIONS = 200;
export const LINKED_COLLECTION_MAX_PARTICIPANTS = 50;

export interface CreateLinkedCollectionInput {
  linkId?: string;
  hostUid: string;
  hostName: string | null;
  mode: LinkedCollectionMode;
  name: string;
  color?: string;
  icon?: string;
  boards: LinkedCollectionBoard[];
  sections?: LinkedCollectionSection[];
}

export type LinkedCollectionPatch = Partial<
  Pick<
    LinkedCollection,
    'name' | 'color' | 'icon' | 'boards' | 'sections' | 'deletedSections'
  >
>;

type Listener = (
  link: LinkedCollection | null,
  meta?: { fromCache: boolean }
) => void;

class MockLinkedCollectionStore {
  private links = new Map<string, LinkedCollection>();
  private listeners = new Map<string, Set<Listener>>();

  get(linkId: string): LinkedCollection | null {
    const cached = this.links.get(linkId);
    if (cached) return cached;
    try {
      const raw = sessionStorage.getItem(`mock_linked_collection_${linkId}`);
      if (raw) {
        const link = { ...(JSON.parse(raw) as LinkedCollection), linkId };
        this.links.set(linkId, link);
        return link;
      }
    } catch {
      /* session storage unavailable: in-memory only */
    }
    return null;
  }

  set(link: LinkedCollection): void {
    this.links.set(link.linkId, link);
    try {
      sessionStorage.setItem(
        `mock_linked_collection_${link.linkId}`,
        JSON.stringify(link)
      );
    } catch {
      /* session storage unavailable: in-memory only */
    }
    this.listeners.get(link.linkId)?.forEach((cb) => cb(link));
  }

  subscribe(linkId: string, cb: Listener): () => void {
    const set = this.listeners.get(linkId) ?? new Set<Listener>();
    set.add(cb);
    this.listeners.set(linkId, set);
    cb(this.get(linkId));
    return () => {
      set.delete(cb);
    };
  }
}

const mockStore = new MockLinkedCollectionStore();

const withoutUndefined = <T extends object>(value: T): T =>
  Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined)
  ) as T;

const assertWithinCaps = (patch: LinkedCollectionPatch): void => {
  if (patch.boards && patch.boards.length > LINKED_COLLECTION_MAX_BOARDS) {
    throw new Error(
      `A shared collection holds at most ${LINKED_COLLECTION_MAX_BOARDS} boards`
    );
  }
  if (
    patch.sections &&
    patch.sections.length > LINKED_COLLECTION_MAX_SECTIONS
  ) {
    throw new Error(
      `A shared collection holds at most ${LINKED_COLLECTION_MAX_SECTIONS} sub-collections`
    );
  }
  if (patch.name !== undefined && !patch.name.trim()) {
    throw new Error('Folder name is required');
  }
};

const fromSnapshot = (
  linkId: string,
  data: Record<string, unknown> | undefined
): LinkedCollection | null =>
  data ? ({ ...data, linkId } as LinkedCollection) : null;

export const useLinkedCollection = () => {
  const createLinkedCollection = useCallback(
    async (input: CreateLinkedCollectionInput): Promise<string> => {
      assertWithinCaps(input);
      const linkId = input.linkId ?? crypto.randomUUID();
      const now = Date.now();
      const link: LinkedCollection = withoutUndefined({
        linkId,
        hostUid: input.hostUid,
        hostName: input.hostName,
        mode: input.mode,
        name: input.name.trim().slice(0, 200),
        color: input.color,
        icon: input.icon,
        boards: input.boards,
        sections: input.sections,
        participants: {},
        createdAt: now,
        updatedAt: now,
        updatedBy: input.hostUid,
        ended: false,
      });
      if (isAuthBypass) {
        mockStore.set(link);
        return linkId;
      }
      const { linkId: _id, ...payload } = link;
      await setDoc(doc(db, LINKED_COLLECTIONS_PATH, linkId), payload);
      return linkId;
    },
    []
  );

  const loadLinkedCollection = useCallback(
    async (linkId: string): Promise<LinkedCollection | null> => {
      if (isAuthBypass) return mockStore.get(linkId);
      const snap = await getDoc(doc(db, LINKED_COLLECTIONS_PATH, linkId));
      return snap.exists() ? fromSnapshot(linkId, snap.data()) : null;
    },
    []
  );

  const subscribeLinkedCollection = useCallback(
    (linkId: string, cb: Listener): (() => void) => {
      if (isAuthBypass) return mockStore.subscribe(linkId, cb);
      return onSnapshot(
        doc(db, LINKED_COLLECTIONS_PATH, linkId),
        (snap) =>
          cb(snap.exists() ? fromSnapshot(linkId, snap.data()) : null, {
            fromCache: snap.metadata.fromCache,
          }),
        (err) => {
          logError('useLinkedCollection.subscribe', err, { linkId });
        }
      );
    },
    []
  );

  const updateLinkedCollection = useCallback(
    async (
      linkId: string,
      uid: string,
      patch: LinkedCollectionPatch
    ): Promise<void> => {
      assertWithinCaps(patch);
      const update = withoutUndefined({
        ...patch,
        ...(patch.name !== undefined && {
          name: patch.name.trim().slice(0, 200),
        }),
        updatedAt: Date.now(),
        updatedBy: uid,
      });
      if (isAuthBypass) {
        const current = mockStore.get(linkId);
        if (current) mockStore.set({ ...current, ...update });
        return;
      }
      await updateDoc(doc(db, LINKED_COLLECTIONS_PATH, linkId), update);
    },
    []
  );

  const editLinkedCollection = useCallback(
    async (
      linkId: string,
      uid: string,
      edit: (link: LinkedCollection) => LinkedCollectionPatch | null
    ): Promise<boolean> => {
      if (isAuthBypass) {
        const current = mockStore.get(linkId);
        const patch = current ? edit(current) : null;
        if (!current || !patch) return false;
        assertWithinCaps(patch);
        mockStore.set({
          ...current,
          ...patch,
          updatedAt: Date.now(),
          updatedBy: uid,
        });
        return true;
      }
      const ref = doc(db, LINKED_COLLECTIONS_PATH, linkId);
      return runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const current = snap.exists()
          ? fromSnapshot(linkId, snap.data())
          : null;
        const patch = current ? edit(current) : null;
        if (!patch) return false;
        assertWithinCaps(patch);
        tx.update(ref, {
          ...withoutUndefined(patch),
          updatedAt: Date.now(),
          updatedBy: uid,
        });
        return true;
      });
    },
    []
  );

  const joinLinkedCollection = useCallback(
    async (
      link: Pick<LinkedCollection, 'linkId' | 'mode'>,
      uid: string,
      name?: string
    ): Promise<void> => {
      const entry: LinkedCollectionParticipant = withoutUndefined({
        role: link.mode === 'synced' ? 'collaborator' : 'viewer',
        name: name?.slice(0, 100),
        joinedAt: Date.now(),
      });
      if (isAuthBypass) {
        const current = mockStore.get(link.linkId);
        if (current) {
          mockStore.set({
            ...current,
            participants: { ...current.participants, [uid]: entry },
          });
        }
        return;
      }
      await callShareMembership({
        action: 'joinCollection',
        linkId: link.linkId,
        ...(entry.name ? { name: entry.name } : {}),
      });
    },
    []
  );

  const leaveLinkedCollection = useCallback(
    async (linkId: string, uid: string): Promise<void> => {
      if (isAuthBypass) {
        const current = mockStore.get(linkId);
        if (current) {
          const { [uid]: _gone, ...participants } = current.participants;
          mockStore.set({ ...current, participants });
        }
        return;
      }
      await callShareMembership({ action: 'leaveCollection', linkId });
    },
    []
  );

  const endLinkedCollection = useCallback(
    async (linkId: string, uid: string): Promise<void> => {
      const update = { ended: true, updatedAt: Date.now(), updatedBy: uid };
      if (isAuthBypass) {
        const current = mockStore.get(linkId);
        if (current) mockStore.set({ ...current, ...update });
        return;
      }
      await updateDoc(doc(db, LINKED_COLLECTIONS_PATH, linkId), update);
    },
    []
  );

  return useMemo(
    () => ({
      createLinkedCollection,
      loadLinkedCollection,
      subscribeLinkedCollection,
      updateLinkedCollection,
      editLinkedCollection,
      joinLinkedCollection,
      leaveLinkedCollection,
      endLinkedCollection,
    }),
    [
      createLinkedCollection,
      loadLinkedCollection,
      subscribeLinkedCollection,
      updateLinkedCollection,
      editLinkedCollection,
      joinLinkedCollection,
      leaveLinkedCollection,
      endLinkedCollection,
    ]
  );
};

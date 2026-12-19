import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';
import {
  PL_ROLES_COLLECTION,
  roleEntryOf,
  type LearningRole,
  type LearningRoleEntry,
} from '@/config/professionalLearning';

export function watchLearningRoles(
  onChange: (entries: LearningRoleEntry[]) => void,
  onError: (err: unknown) => void
): () => void {
  return onSnapshot(
    collection(db, PL_ROLES_COLLECTION),
    (snap) =>
      onChange(
        snap.docs
          .map((d) => roleEntryOf(d.id, d.data()))
          .filter((e): e is LearningRoleEntry => e !== null)
          .sort((a, b) => a.email.localeCompare(b.email))
      ),
    (err) => {
      logError('watchLearningRoles', err);
      onError(err);
    }
  );
}

export async function setLearningRole(
  email: string,
  role: LearningRole,
  addedBy: string
): Promise<void> {
  await setDoc(doc(db, PL_ROLES_COLLECTION, email), {
    role,
    addedBy,
    addedAt: Date.now(),
  });
}

export async function removeLearningRole(email: string): Promise<void> {
  await deleteDoc(doc(db, PL_ROLES_COLLECTION, email));
}

export async function readOwnLearningRole(
  email: string
): Promise<LearningRole | null> {
  const snap = await getDoc(doc(db, PL_ROLES_COLLECTION, email));
  return snap.exists() ? (roleEntryOf(email, snap.data())?.role ?? null) : null;
}

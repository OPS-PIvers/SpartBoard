import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  PL_MODULES_COLLECTION,
  parseModule,
  type LearningModule,
} from '@/config/professionalLearningModules';

/** Every module for a Manager, or the author's own. */
export function watchModules(
  scope: { all: true } | { ownerEmail: string },
  onChange: (modules: LearningModule[]) => void,
  onError: (err: unknown) => void
): () => void {
  const ref = collection(db, PL_MODULES_COLLECTION);
  const q =
    'all' in scope ? ref : query(ref, where('ownerEmail', '==', scope.ownerEmail));
  return onSnapshot(
    q,
    (snap) =>
      onChange(
        snap.docs
          .map((d) => parseModule(d.id, d.data()))
          .sort((a, b) => b.updatedAt - a.updatedAt)
      ),
    onError
  );
}

/** Writes the whole module; its id is the doc id and isn't stored. */
export async function saveModule(module: LearningModule): Promise<void> {
  const { id, ...data } = module;
  // Drops undefined fields, which Firestore refuses.
  const clean = JSON.parse(JSON.stringify(data)) as typeof data;
  await setDoc(doc(db, PL_MODULES_COLLECTION, id), clean);
}

export async function deleteModule(id: string): Promise<void> {
  await deleteDoc(doc(db, PL_MODULES_COLLECTION, id));
}

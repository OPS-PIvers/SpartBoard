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
import {
  isPathDoc,
  parsePath,
  pathDoc,
  type LearningPath,
} from '@/config/professionalLearningPaths';

/** One snapshot of pl_modules, split into modules and paths (B17). */
export function splitDocs(
  docs: readonly { id: string; data: () => unknown }[]
): { modules: LearningModule[]; paths: LearningPath[] } {
  const modules: LearningModule[] = [];
  const paths: LearningPath[] = [];
  for (const d of docs) {
    const data = d.data();
    if (isPathDoc(data)) paths.push(parsePath(d.id, data));
    else modules.push(parseModule(d.id, data));
  }
  const newest = (a: { updatedAt: number }, b: { updatedAt: number }) =>
    b.updatedAt - a.updatedAt;
  return { modules: modules.sort(newest), paths: paths.sort(newest) };
}

/** Every module and path for a Manager, or the author's own. */
export function watchModules(
  scope: { all: true } | { ownerEmail: string },
  onChange: (list: {
    modules: LearningModule[];
    paths: LearningPath[];
  }) => void,
  onError: (err: unknown) => void
): () => void {
  const ref = collection(db, PL_MODULES_COLLECTION);
  const q =
    'all' in scope ? ref : query(ref, where('ownerEmail', '==', scope.ownerEmail));
  return onSnapshot(
    q,
    (snap) => onChange(splitDocs(snap.docs)),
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

/** Writes the whole path into pl_modules, with its module ids for the server. */
export async function savePath(path: LearningPath): Promise<void> {
  await setDoc(doc(db, PL_MODULES_COLLECTION, path.id), pathDoc(path));
}

export async function deleteModule(id: string): Promise<void> {
  await deleteDoc(doc(db, PL_MODULES_COLLECTION, id));
}

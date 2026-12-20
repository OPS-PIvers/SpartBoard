import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { logError } from '@/utils/logError';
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

export async function saveModule(module: LearningModule): Promise<void> {
  const { id, ...data } = module;
  const clean = JSON.parse(JSON.stringify(data)) as typeof data;
  await setDoc(doc(db, PL_MODULES_COLLECTION, id), clean);
}

export async function savePath(path: LearningPath): Promise<void> {
  const saved = pathDoc(path);
  await setDoc(doc(db, PL_MODULES_COLLECTION, path.id), saved);
  const curate = httpsCallable<
    { pathId: string; moduleIds: unknown },
    { curated: boolean }
  >(functions, 'plCuratePathV1');
  const request = { pathId: path.id, moduleIds: saved.moduleIds };
  try {
    await curate(request);
  } catch {
    try {
      await curate(request);
    } catch (err) {
      logError('ProfessionalLearning curate path', err, { pathId: path.id });
    }
  }
}

export async function deleteModule(id: string): Promise<void> {
  await deleteDoc(doc(db, PL_MODULES_COLLECTION, id));
}

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import {
  PL_MODULES_COLLECTION,
  parseModule,
  type LearningModule,
} from '@/config/professionalLearningModules';
import {
  PL_ASSIGNMENTS_COLLECTION,
  parseAssignment,
  parseProgress,
  plProgressPath,
  type LearningAssignment,
  type LearningProgress,
} from '@/config/professionalLearningDelivery';

type OnError = (err: unknown) => void;

/** Every published module, the pool for the Catalog and Required lists. */
export function watchPublishedModules(
  onChange: (modules: LearningModule[]) => void,
  onError: OnError
): () => void {
  return onSnapshot(
    query(
      collection(db, PL_MODULES_COLLECTION),
      where('status', '==', 'published')
    ),
    (snap) => onChange(snap.docs.map((d) => parseModule(d.id, d.data()))),
    onError
  );
}

/** Every assignment, or one module's. */
export function watchAssignments(
  scope: { all: true } | { moduleId: string },
  onChange: (assignments: LearningAssignment[]) => void,
  onError: OnError
): () => void {
  const ref = collection(db, PL_ASSIGNMENTS_COLLECTION);
  const q =
    'all' in scope ? ref : query(ref, where('moduleId', '==', scope.moduleId));
  return onSnapshot(
    q,
    (snap) =>
      onChange(
        snap.docs
          .map((d) => parseAssignment(d.id, d.data()))
          .filter((a): a is LearningAssignment => a !== null)
      ),
    onError
  );
}

export async function addAssignment(
  a: Omit<LearningAssignment, 'id'>
): Promise<void> {
  await addDoc(collection(db, PL_ASSIGNMENTS_COLLECTION), a);
}

export async function removeAssignment(id: string): Promise<void> {
  await deleteDoc(doc(db, PL_ASSIGNMENTS_COLLECTION, id));
}

export function watchMyProgress(
  email: string,
  onChange: (progress: Map<string, LearningProgress>) => void,
  onError: OnError
): () => void {
  return onSnapshot(
    collection(db, plProgressPath(email)),
    (snap) =>
      onChange(
        new Map(snap.docs.map((d) => [d.id, parseProgress(d.id, d.data())]))
      ),
    onError
  );
}

/** The signed-in person's position and buildings from their member record. */
export function watchMyMember(
  orgId: string,
  email: string,
  onChange: (m: { positionId: string; buildingIds: string[] }) => void,
  onError: OnError
): () => void {
  return onSnapshot(
    doc(db, 'organizations', orgId, 'members', email),
    (snap) => {
      const d: Record<string, unknown> = snap.data() ?? {};
      onChange({
        positionId: typeof d.positionId === 'string' ? d.positionId : '',
        buildingIds: Array.isArray(d.buildingIds)
          ? d.buildingIds.filter((b): b is string => typeof b === 'string')
          : [],
      });
    },
    onError
  );
}

/** Marks one Link or Reflection Part done; the server checks the order and the module. */
export async function completePart(
  moduleId: string,
  partId: string,
  text?: string
): Promise<'in-progress' | 'completed'> {
  const call = httpsCallable<
    { moduleId: string; partId: string; text?: string },
    { state: 'in-progress' | 'completed' }
  >(functions, 'plProgressV1');
  const res = await call(
    text === undefined ? { moduleId, partId } : { moduleId, partId, text }
  );
  return res.data.state;
}

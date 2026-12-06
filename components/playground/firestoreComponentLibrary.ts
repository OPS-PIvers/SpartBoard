// My components on the Playground page: the playground_components collection in Firestore.
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from 'firebase/firestore';
import { auth, db } from '@/config/firebase';
import { COMPONENTS_COLLECTION } from '@/types/sketch';
import { newSketchId, parseSavedComponent } from '@/utils/sketch';
import {
  COMPONENT_LIST_LIMIT,
  type ComponentLibrary,
} from './componentLibrary';
import { sketchPerson } from './sketchPerson';

/** Firestore refuses undefined fields; a JSON round trip drops them. */
const stored = (v: unknown) => JSON.parse(JSON.stringify(v)) as object;

export const firestoreComponentLibrary: ComponentLibrary = {
  subscribe: (next, fail) =>
    onSnapshot(
      query(
        collection(db, COMPONENTS_COLLECTION),
        orderBy('updatedAt', 'desc'),
        limit(COMPONENT_LIST_LIMIT)
      ),
      (snap) => next(snap.docs.map((d) => parseSavedComponent(d.id, d.data()))),
      fail
    ),
  save: async (draft) => {
    const user = auth.currentUser;
    if (!user) throw new Error('Not signed in');
    const now = Date.now();
    await setDoc(
      doc(db, COMPONENTS_COLLECTION, newSketchId()),
      stored({
        ...draft,
        createdBy: sketchPerson(user),
        createdAt: now,
        updatedAt: now,
      })
    );
  },
  remove: (id) => deleteDoc(doc(db, COMPONENTS_COLLECTION, id)),
};

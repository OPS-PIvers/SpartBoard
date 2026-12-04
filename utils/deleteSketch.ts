// Deletes a Playground Sketch and its picture (UI_PLAYGROUND.md D4).
import { deleteDoc, doc } from 'firebase/firestore';
import { deleteObject, ref } from 'firebase/storage';
import { db, storage } from '@/config/firebase';
import { SKETCHES_COLLECTION } from '@/types/sketch';
import { sketchPicturePath } from '@/utils/sketchPicture';

const isNotFound = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  'code' in err &&
  err.code === 'storage/object-not-found';

/** Picture first, so a failed doc delete never leaves a picture with no Sketch. */
export async function deleteSketch(sketchId: string): Promise<void> {
  try {
    await deleteObject(ref(storage, sketchPicturePath(sketchId)));
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }
  await deleteDoc(doc(db, SKETCHES_COLLECTION, sketchId));
}
